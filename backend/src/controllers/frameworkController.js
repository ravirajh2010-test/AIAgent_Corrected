/**
 * Framework Controller
 * Manages the POM Playwright framework — discovers structure, lists pages/tests,
 * saves generated tests and page objects into the correct framework folders.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { v4: uuidv4 } = require('uuid');
const { spawn } = require('child_process');

const FRAMEWORKS_DIR = path.join(__dirname, '../../frameworks');
const HealingHistory = require('../services/healing/healingHistory');
const { rewriteFrameworkImports, stripUnknownLocatorReferences } = require('../utils/testRewriter');
const healingHistory_ = new HealingHistory();

const MIN_CONFIDENCE = 0.6; // Minimum confidence threshold for auto-applying heals

// Lazy-load LLMRouter (reads env on first use)
let _llm = null;
function getLLM() {
  if (!_llm) {
    const LLMRouter = require('../services/llm/llmRouter');
    _llm = new LLMRouter();
  }
  return _llm;
}

class FrameworkController {
  /**
   * GET /api/framework/list
   * Discover all frameworks under backend/frameworks/
   */
  async listFrameworks(req, res) {
    try {
      if (!fs.existsSync(FRAMEWORKS_DIR)) {
        return res.json({ success: true, data: [] });
      }

      const entries = fs.readdirSync(FRAMEWORKS_DIR, { withFileTypes: true });
      const frameworks = [];

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const fwDir = path.join(FRAMEWORKS_DIR, entry.name);
        const hasPlaywrightConfig = fs.existsSync(path.join(fwDir, 'playwright.config.ts'))
          || fs.existsSync(path.join(fwDir, 'playwright.config.js'));
        const hasPackageJson = fs.existsSync(path.join(fwDir, 'package.json'));

        if (hasPlaywrightConfig || hasPackageJson) {
          frameworks.push({
            name: entry.name,
            path: fwDir,
            hasPlaywrightConfig,
            hasPackageJson
          });
        }
      }

      res.json({ success: true, data: frameworks });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * GET /api/framework/:name/structure
   * Return the full framework structure: pages, tests, utilities, config
   */
  async getFrameworkStructure(req, res) {
    try {
      const { name } = req.params;
      const fwDir = path.join(FRAMEWORKS_DIR, name);

      if (!fs.existsSync(fwDir)) {
        return res.status(404).json({ success: false, error: `Framework "${name}" not found` });
      }

      const pages = this._listFiles(path.join(fwDir, 'pages'), ['.ts', '.js']);
      const tests = this._listFiles(path.join(fwDir, 'tests'), ['.ts', '.js']);
      const utilities = this._listFiles(path.join(fwDir, 'utility'), ['.ts', '.js']);
      const data = this._listFiles(path.join(fwDir, 'Data'), ['.json', '.csv', '.env']);

      // Read existing locators
      let locators = {};
      const locatorsFile = path.join(fwDir, 'pages', 'locators.ts');
      if (fs.existsSync(locatorsFile)) {
        const content = fs.readFileSync(locatorsFile, 'utf-8');
        locators = { path: locatorsFile, content };
      }

      // Read playwright config
      let config = null;
      const configFile = path.join(fwDir, 'playwright.config.ts');
      if (fs.existsSync(configFile)) {
        config = fs.readFileSync(configFile, 'utf-8');
      }

      // Read custom fixtures
      let fixtures = null;
      const fixturesFile = path.join(fwDir, 'utility', 'customFixtures.ts');
      if (fs.existsSync(fixturesFile)) {
        fixtures = fs.readFileSync(fixturesFile, 'utf-8');
      }

      // Read wrapper
      let wrapper = null;
      const wrapperFile = path.join(fwDir, 'utility', 'playwrightWrapper.ts');
      if (fs.existsSync(wrapperFile)) {
        wrapper = fs.readFileSync(wrapperFile, 'utf-8');
      }

      // Read all existing page contents for AI context
      const pageContents = {};
      for (const p of pages) {
        const filePath = path.join(fwDir, 'pages', p.name);
        pageContents[p.name] = fs.readFileSync(filePath, 'utf-8');
      }

      res.json({
        success: true,
        data: {
          name,
          path: fwDir,
          pages,
          tests,
          utilities,
          data,
          locators,
          config,
          fixtures,
          wrapper,
          pageContents
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * POST /api/framework/:name/save-test
   * Save a generated test spec into the framework's tests/ folder
   */
  async saveTest(req, res) {
    try {
      const { name } = req.params;
      const { filename, content, requirementId } = req.body;

      if (!filename || !content) {
        return res.status(400).json({ success: false, error: 'filename and content are required' });
      }

      const fwDir = path.join(FRAMEWORKS_DIR, name);
      if (!fs.existsSync(fwDir)) {
        return res.status(404).json({ success: false, error: `Framework "${name}" not found` });
      }

      const testsDir = path.join(fwDir, 'tests');
      if (!fs.existsSync(testsDir)) {
        fs.mkdirSync(testsDir, { recursive: true });
      }

      // Ensure .spec.ts extension
      let safeFilename = filename.replace(/[^a-zA-Z0-9_\-.]/g, '_');
      if (!safeFilename.endsWith('.spec.ts')) {
        safeFilename = safeFilename.replace(/\.(ts|js|spec\.ts|spec\.js)$/, '') + '.spec.ts';
      }

      // Normalize imports and locator usage so the saved spec always fits the
      // POM_Nov25 framework conventions, regardless of which caller produced it.
      const frameworkContext = this._buildFrameworkContextForRewriter(fwDir);
      let rewritten = rewriteFrameworkImports(content, frameworkContext);
      if (Array.isArray(frameworkContext.availableLocatorKeys) && frameworkContext.availableLocatorKeys.length > 0) {
        rewritten = stripUnknownLocatorReferences(rewritten, frameworkContext.availableLocatorKeys);
      }

      const filepath = path.join(testsDir, safeFilename);
      fs.writeFileSync(filepath, rewritten, 'utf-8');

      // Also save metadata to scripts.json for the execution tab
      const scriptId = uuidv4();
      const dataDir = path.join(__dirname, '../../data');
      if (!fs.existsSync(dataDir)) {
        fs.mkdirSync(dataDir, { recursive: true });
      }
      const scriptsMetaFile = path.join(dataDir, 'scripts.json');
      let scriptsMeta = [];
      if (fs.existsSync(scriptsMetaFile)) {
        scriptsMeta = JSON.parse(fs.readFileSync(scriptsMetaFile, 'utf-8'));
      }

      const scriptMeta = {
        id: scriptId,
        scriptType: 'playwright',
        filename: safeFilename,
        scriptPath: filepath,
        framework: name,
        requirementId: requirementId || null,
        createdAt: new Date().toISOString()
      };
      scriptsMeta.push(scriptMeta);
      fs.writeFileSync(scriptsMetaFile, JSON.stringify(scriptsMeta, null, 2), 'utf-8');

      // Link to requirement if provided
      if (requirementId) {
        const reqFile = path.join(dataDir, 'requirements.json');
        if (fs.existsSync(reqFile)) {
          const reqs = JSON.parse(fs.readFileSync(reqFile, 'utf-8'));
          const reqIdx = reqs.findIndex(r => r.id === requirementId);
          if (reqIdx !== -1) {
            if (!reqs[reqIdx].scripts) reqs[reqIdx].scripts = [];
            reqs[reqIdx].scripts.push(scriptId);
            fs.writeFileSync(reqFile, JSON.stringify(reqs, null, 2), 'utf-8');
          }
        }
      }

      res.json({
        success: true,
        data: {
          id: scriptId,
          filename: safeFilename,
          scriptPath: filepath,
          framework: name,
          requirementId: requirementId || null
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * POST /api/framework/:name/save-locators
   * Save crawled/analyzed locators into the framework's locators.ts
   * Accepts { pageName, locators: { key: selector } }
   */
  async saveLocators(req, res) {
    try {
      const { name } = req.params;
      const { pageName, locators } = req.body;

      if (!locators || typeof locators !== 'object' || Object.keys(locators).length === 0) {
        return res.status(400).json({ success: false, error: 'locators object is required and must not be empty' });
      }

      const fwDir = path.join(FRAMEWORKS_DIR, name);
      if (!fs.existsSync(fwDir)) {
        return res.status(404).json({ success: false, error: `Framework "${name}" not found` });
      }

      const locatorsPath = path.join(fwDir, 'pages', 'locators.ts');
      this._updateLocators(locatorsPath, locators);

      // Read the updated file to return
      const updatedContent = fs.readFileSync(locatorsPath, 'utf-8');

      res.json({
        success: true,
        data: {
          locatorsAdded: Object.keys(locators).length,
          pageName: pageName || null,
          locatorsPath,
          updatedContent
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Turn a user label like "landing page" into LandingPage (POM class name).
   * @static
   */
  static pageNameToClassName(pageName) {
    const words = String(pageName || '')
      .trim()
      .replace(/[^a-zA-Z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter(Boolean);
    if (!words.length) return 'GeneratedPage';
    const base = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join('');
    return /Page$/i.test(base) ? base : `${base}Page`;
  }

  /** File stem for pages/NN-landingPage.ts style names. */
  static pageNameToFileStem(pageName) {
    const cls = FrameworkController.pageNameToClassName(pageName);
    return cls.charAt(0).toLowerCase() + cls.slice(1);
  }

  /**
   * Normalize LLM output (parsed JSON, raw string, or nested pageContent).
   * @static
   */
  static normalizeGeneratedPageObject(pageObject) {
    let po = pageObject?.parsed ?? null;
    if (!po && typeof pageObject?.content === 'string') {
      try {
        const jsonMatch = pageObject.content.match(/\{[\s\S]*\}/);
        if (jsonMatch) po = JSON.parse(jsonMatch[0]);
      } catch {
        po = null;
      }
    }
    if (typeof po === 'string') {
      try {
        po = JSON.parse(po);
      } catch {
        po = null;
      }
    }
    let pageContent = (po?.pageContent && String(po.pageContent).trim()) || '';
    if (!pageContent && po?.content && String(po.content).includes('export ')) {
      pageContent = String(po.content).trim();
    }
    if (!pageContent && typeof pageObject?.content === 'string' && pageObject.content.includes('export class')) {
      pageContent = pageObject.content.trim();
    }
    return {
      className: po?.className || null,
      parentClass: po?.parentClass || null,
      locators: po?.locators && typeof po.locators === 'object' ? po.locators : {},
      pageContent,
      domMismatch: Boolean(po?.domMismatch),
      domMismatchReason: po?.domMismatchReason || ''
    };
  }

  /**
   * Write a page object file under backend/frameworks/<name>/pages/.
   * @returns {{ filename, filepath, className, locatorsAdded }}
   */
  writePageToFramework(frameworkName, { pageName, className, content, locators, parentClass }) {
    if (!pageName || !content) {
      throw new Error('pageName and content are required');
    }

    const trimmed = String(content).trim();
    if (
      trimmed === '// Full TypeScript page class file content' ||
      trimmed.startsWith('<REPLACE THIS') ||
      (!trimmed.includes('class ') && !trimmed.includes('export '))
    ) {
      throw new Error(
        'AI returned placeholder content instead of actual code. Please try generating the page object again.'
      );
    }

    const fwDir = path.join(FRAMEWORKS_DIR, frameworkName);
    if (!fs.existsSync(fwDir)) {
      throw new Error(`Framework "${frameworkName}" not found`);
    }

    const pagesDir = path.join(fwDir, 'pages');
    if (!fs.existsSync(pagesDir)) {
      fs.mkdirSync(pagesDir, { recursive: true });
    }

    const existingPages = fs.readdirSync(pagesDir).filter((f) => /^\d{2}-/.test(f));
    const maxNum = existingPages.reduce((max, f) => {
      const num = parseInt(f.split('-')[0], 10);
      return num > max ? num : max;
    }, 0);
    const nextNum = String(maxNum + 1).padStart(2, '0');

    const resolvedClassName = className || FrameworkController.pageNameToClassName(pageName);
    const fileStem = FrameworkController.pageNameToFileStem(pageName);
    const filename = `${nextNum}-${fileStem}.ts`;
    const filepath = path.join(pagesDir, filename);

    let finalContent = content;
    const wrapperPath = path.join(fwDir, 'utility', 'playwrightWrapper.ts');
    if (fs.existsSync(wrapperPath)) {
      if (/extends\s+PWWrapper/.test(finalContent) && !/import\s*\{[^}]*PWWrapper[^}]*\}/.test(finalContent)) {
        finalContent = `import { PWWrapper } from "../utility/playwrightWrapper";\n${finalContent}`;
      }
    }
    if (/locators\.\w+/.test(finalContent) && !/import\s*\{[^}]*locators[^}]*\}/.test(finalContent)) {
      finalContent = `import { locators } from './locators.js';\n${finalContent}`;
    }
    if (/:\s*Page\b/.test(finalContent) && !/import\s*\{[^}]*Page[^}]*\}/.test(finalContent)) {
      finalContent = `import { Page } from '@playwright/test';\n${finalContent}`;
    }
    finalContent = this._normalizeLocatorsImport(finalContent);

    fs.writeFileSync(filepath, finalContent, 'utf-8');

    if (locators && Object.keys(locators).length > 0) {
      this._updateLocators(path.join(pagesDir, 'locators.ts'), locators);
    }

    if (resolvedClassName) {
      this._updateFixtures(
        path.join(fwDir, 'utility', 'customFixtures.ts'),
        resolvedClassName,
        filename,
        parentClass
      );
    }

    return {
      filename,
      filepath,
      className: resolvedClassName,
      locatorsAdded: locators ? Object.keys(locators).length : 0
    };
  }

  /**
   * POST /api/framework/:name/save-page
   * Save a generated page object into the framework's pages/ folder
   * and update locators.ts + customFixtures.ts
   */
  async savePage(req, res) {
    try {
      const { name } = req.params;
      const { pageName, className, content, locators, parentClass } = req.body;

      const data = this.writePageToFramework(name, {
        pageName,
        className,
        content,
        locators,
        parentClass
      });

      res.json({ success: true, data });
    } catch (error) {
      const status = /not found/i.test(error.message) ? 404 : /placeholder|required/i.test(error.message) ? 400 : 500;
      res.status(status).json({ success: false, error: error.message });
    }
  }

  /**
   * POST /api/framework/:name/run-test
   * Execute a test using npx playwright test with live SSE streaming
   */
  async runTest(req, res) {
    try {
      const { name } = req.params;
      const { testFile, headed, grep, project, selfHeal, maxRetries = 3 } = req.body;

      const fwDir = path.join(FRAMEWORKS_DIR, name);
      if (!fs.existsSync(fwDir)) {
        return res.status(404).json({ success: false, error: `Framework "${name}" not found` });
      }

      // Set up SSE
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no'
      });

      const send = (data) => {
        if (!clientDisconnected) {
          res.write(`data: ${JSON.stringify(data)}\n\n`);
        }
      };

      let clientDisconnected = false;
      let activeChild = null;
      res.on('close', () => {
        clientDisconnected = true;
        if (activeChild) {
          try { activeChild.kill('SIGTERM'); } catch {}
        }
      });

      send({ type: 'init', message: 'Starting Playwright Test Runner...', timestamp: new Date().toISOString() });

      // Build npx playwright test command args
      const args = ['playwright', 'test'];

      if (testFile) {
        const absTestFile = path.isAbsolute(testFile)
          ? testFile
          : fs.existsSync(path.join(fwDir, 'tests', testFile))
            ? path.join(fwDir, 'tests', testFile)
            : path.join(fwDir, testFile);
        const relTestFile = path.relative(fwDir, absTestFile).replace(/\\/g, '/');
        args.push(relTestFile);
      }

      if (headed) {
        args.push('--headed');
      } else {
        const overrideConfig = path.join(fwDir, '.playwright.headless.config.ts');
        fs.writeFileSync(overrideConfig, `
import baseConfig from './playwright.config';
import { defineConfig } from '@playwright/test';
export default defineConfig({
  ...baseConfig,
  use: { ...baseConfig.use, headless: true, screenshot: 'only-on-failure' },
});
`);
        args.push('--config', '.playwright.headless.config.ts');
      }

      args.push('--reporter=list');

      if (grep) {
        args.push('--grep', grep);
      }

      if (project) {
        args.push('--project', project);
      }

      const spawnEnv = { ...process.env, FORCE_COLOR: '0', PLAYWRIGHT_HTML_OPEN: 'never' };
      if (!headed) {
        spawnEnv.PLAYWRIGHT_CHROMIUM_USE_HEADLESS_NEW = '1';
        spawnEnv.HEADED = '0';
      }

      const overallStart = Date.now();
      const healingHistory = [];
      let attempt = 0;
      const maxHealAttempts = selfHeal ? maxRetries : 0;
      const originalFiles = new Map(); // Track original file contents for revert

      // ─── Clean test-results before run (avoid stale error-context.md) ────
      const testResultsDir = path.join(fwDir, 'test-results');
      if (fs.existsSync(testResultsDir)) {
        try {
          fs.rmSync(testResultsDir, { recursive: true, force: true });
          send({ type: 'log', level: 'info', message: 'Cleaned test-results/ from previous run', timestamp: new Date().toISOString() });
        } catch { /* non-critical */ }
      }

      // ─── Execution loop (run → heal → retry) ──────────────────
      const successfulFixes = []; // Track per-fix results for selective revert (Gap 1)
      const frameworkName = name; // For healing history

      while (attempt <= maxHealAttempts) {
        if (clientDisconnected) break;

        const isRetry = attempt > 0;
        if (isRetry) {
          send({ type: 'heal', message: `🔄 Retry attempt ${attempt}/${maxHealAttempts}...`, timestamp: new Date().toISOString() });
        }

        send({ type: 'phase', message: `Running: npx ${args.join(' ')}`, timestamp: new Date().toISOString() });
        send({ type: 'log', level: 'info', message: `Working directory: ${fwDir}`, timestamp: new Date().toISOString() });

        // Spawn and wait for result
        const runResult = await this._spawnTest(args, fwDir, spawnEnv, send, (child) => { activeChild = child; });

        if (clientDisconnected) break;

        // Test passed — done
        if (runResult.code === 0) {
          if (isRetry) {
            send({ type: 'heal', message: '✅ Self-healing succeeded! Test passed after fix.', timestamp: new Date().toISOString() });
            // Record all applied heals as successful in history (Gap 6)
            for (const fix of successfulFixes) {
              healingHistory_.record(frameworkName, { ...fix, success: true });
            }
          }

          // ─── Validate-all: run full suite to check regressions (Gap 4) ──
          if (isRetry && testFile) {
            send({ type: 'phase', message: 'Running full test suite to validate no regressions...', timestamp: new Date().toISOString() });
            const fullArgs = args.filter(a => a !== path.relative(fwDir, path.isAbsolute(testFile) ? testFile : path.join(fwDir, 'tests', testFile)).replace(/\\/g, '/'));
            // Remove the specific test file arg to run all tests
            const validateArgs = ['playwright', 'test', ...fullArgs.filter(a => !a.includes('.spec.') && !a.includes('.test.'))];
            validateArgs.push('--reporter=list');
            const validateResult = await this._spawnTest(validateArgs, fwDir, spawnEnv, send, (child) => { activeChild = child; });
            if (validateResult.code !== 0) {
              send({ type: 'heal', message: '⚠️ Full suite regression detected — some other tests broke. Reverting heals.', timestamp: new Date().toISOString() });
              // Revert and report as failed
              for (const [fp, content] of originalFiles) {
                try { fs.writeFileSync(fp, content, 'utf-8'); } catch { /* best-effort */ }
              }
              for (const fix of successfulFixes) {
                healingHistory_.record(frameworkName, { ...fix, success: false, reason: 'Regression detected in full suite' });
              }
              const elapsed = Date.now() - overallStart;
              send({ type: 'done', results: { status: 'failed', exitCode: 1, duration: elapsed, stdout: '', stderr: '' }, healing: { wasHealed: true, healedSuccessfully: false, regression: true, history: healingHistory }, timestamp: new Date().toISOString() });
              send({ type: 'complete', message: `Test run REVERTED — full suite regression (${elapsed}ms)`, timestamp: new Date().toISOString() });
              res.end();
              return;
            }
            send({ type: 'heal', message: '✅ Full suite passed — heals are safe.', timestamp: new Date().toISOString() });
          }

          const elapsed = Date.now() - overallStart;
          send({
            type: 'done',
            results: {
              status: 'passed',
              exitCode: 0,
              duration: elapsed,
              stdout: runResult.stdout,
              stderr: runResult.stderr
            },
            healing: healingHistory.length > 0 ? { wasHealed: true, healedSuccessfully: true, history: healingHistory } : undefined,
            timestamp: new Date().toISOString()
          });
          send({ type: 'complete', message: `Test run PASSED (exit code 0, ${elapsed}ms)`, timestamp: new Date().toISOString() });
          res.end();
          return;
        }

        // Test failed — attempt healing if enabled
        if (!selfHeal || attempt >= maxHealAttempts) break;

        const errorInfo = this._parseTestFailure(runResult.stdout, runResult.stderr, fwDir);

        if (!errorInfo.selector) {
          send({ type: 'error', message: 'Could not extract failing selector from output. Cannot self-heal.', timestamp: new Date().toISOString() });
          break;
        }

        send({ type: 'heal', message: `Locator error detected: "${errorInfo.selector}" in ${errorInfo.file || 'unknown file'}:${errorInfo.line || '?'}`, timestamp: new Date().toISOString() });

        // ─── Historical lookup (Gap 6) ──────────────────────────
        const knownFix = healingHistory_.lookupFix(frameworkName, errorInfo.selector);
        if (knownFix) {
          send({ type: 'heal', message: `📚 Found historical fix: "${knownFix.newSelector}" (from ${knownFix.originalTimestamp})`, timestamp: new Date().toISOString() });
        }

        // Read Playwright's error-context.md (contains page snapshot / ARIA tree)
        const errorContext = this._readErrorContext(fwDir);
        if (errorContext) {
          send({ type: 'log', level: 'info', message: `Found Playwright error context (${errorContext.length} chars) with page snapshot`, timestamp: new Date().toISOString() });
        }

        // Read failure screenshot if available
        const screenshotBase64 = this._readFailureScreenshot(fwDir);
        if (screenshotBase64) {
          send({ type: 'log', level: 'info', message: 'Found failure screenshot for Vision analysis', timestamp: new Date().toISOString() });
        }

        // Crawl the actual page DOM for real HTML tags
        let domSnapshot = null;
        const testSourceForUrl = errorInfo.file ? fs.readFileSync(path.resolve(fwDir, errorInfo.file), 'utf-8') : null;
        const pageUrl = testSourceForUrl ? this._extractTestUrl(testSourceForUrl) : null;
        if (pageUrl) {
          send({ type: 'log', level: 'info', message: `Crawling ${pageUrl} for real DOM...`, timestamp: new Date().toISOString() });
          domSnapshot = await this._crawlPageDOM(fwDir, pageUrl);
          if (domSnapshot) {
            send({ type: 'log', level: 'info', message: `Captured real DOM (${domSnapshot.length} chars)`, timestamp: new Date().toISOString() });
          } else {
            send({ type: 'log', level: 'warn', message: 'DOM crawl failed — will heal without real HTML', timestamp: new Date().toISOString() });
          }
        }

        // POM-aware: trace selector to its source (locators.ts / page object)
        const pomTrace = this._traceSelector(fwDir, errorInfo);
        let targetFile, targetSelector, targetLine;

        if (pomTrace) {
          send({ type: 'heal', message: `POM trace: selector "${errorInfo.selector}" defined as "${pomTrace.locatorKey}" in ${pomTrace.file} (line ${pomTrace.line})`, timestamp: new Date().toISOString() });
          targetFile = pomTrace.fullPath;
          targetSelector = pomTrace.selectorValue;
          targetLine = pomTrace.line;
        } else {
          // Direct selector in test file
          const sourceFile = errorInfo.file ? path.resolve(fwDir, errorInfo.file) : null;
          if (!sourceFile || !fs.existsSync(sourceFile)) {
            send({ type: 'error', message: `Source file not found: ${errorInfo.file}. Cannot self-heal.`, timestamp: new Date().toISOString() });
            break;
          }
          targetFile = sourceFile;
          targetSelector = errorInfo.selector;
          targetLine = errorInfo.line;
        }

        // Save original content for revert
        if (!originalFiles.has(targetFile)) {
          originalFiles.set(targetFile, fs.readFileSync(targetFile, 'utf-8'));
        }
        const originalContent = fs.readFileSync(targetFile, 'utf-8');

        let healResult;

        // ─── Use historical fix or call AI ──────────────────────
        if (knownFix) {
          healResult = knownFix;
          send({ type: 'heal', message: `Using historical fix (confidence: ${knownFix.confidence})`, timestamp: new Date().toISOString() });
        } else {
          send({ type: 'phase', message: `Sending error${domSnapshot ? ' + real DOM' : ' + page snapshot'}${screenshotBase64 ? ' + screenshot' : ''} to AI for healing...`, timestamp: new Date().toISOString() });

          try {
            healResult = await this._healWithLLM(
              { ...errorInfo, selector: targetSelector, line: targetLine },
              originalContent,
              targetFile,
              errorContext,
              screenshotBase64,
              domSnapshot ? this._extractRelevantDOM(domSnapshot, targetSelector) : null
            );
          } catch (healErr) {
            send({ type: 'error', message: `Healing failed: ${healErr.message}`, timestamp: new Date().toISOString() });
            healingHistory_.record(frameworkName, { oldSelector: targetSelector, newSelector: null, success: false, reason: healErr.message });
            break;
          }
        }

        if (!healResult || !healResult.newSelector) {
          send({ type: 'error', message: 'AI could not determine a replacement selector.', timestamp: new Date().toISOString() });
          healingHistory_.record(frameworkName, { oldSelector: targetSelector, newSelector: null, success: false, reason: 'No suggestion' });
          break;
        }

        // ─── Confidence threshold gate (Gap 7) ─────────────────
        const confidence = healResult.confidence || 0.5;
        send({ type: 'heal', message: `AI suggested: "${healResult.newSelector}" (confidence: ${confidence.toFixed(2)}, reason: ${healResult.reason || 'N/A'})`, timestamp: new Date().toISOString() });

        if (confidence < MIN_CONFIDENCE) {
          send({ type: 'heal', message: `⚠️ Confidence ${confidence.toFixed(2)} below threshold ${MIN_CONFIDENCE} — skipping auto-apply. Manual review recommended.`, timestamp: new Date().toISOString() });
          healingHistory_.record(frameworkName, { oldSelector: targetSelector, newSelector: healResult.newSelector, success: false, reason: `Low confidence: ${confidence}`, confidence });
          break;
        }

        // Patch using line-based replacement (most reliable — we know the exact line)
        let patched = null;
        if (targetLine) {
          const lines = originalContent.split('\n');
          const lineIdx = targetLine - 1;
          if (lineIdx >= 0 && lineIdx < lines.length) {
            const originalLine = lines[lineIdx];
            const patchedLine = originalLine.replace(targetSelector, healResult.newSelector);
            if (patchedLine !== originalLine) {
              lines[lineIdx] = patchedLine;
              patched = lines.join('\n');
            }
          }
        }

        // Fallback: global string replace
        if (!patched) {
          const attempt1 = originalContent.replace(targetSelector, healResult.newSelector);
          if (attempt1 !== originalContent) patched = attempt1;
        }

        if (!patched) {
          send({ type: 'error', message: `Could not patch source — selector "${targetSelector}" not found on line ${targetLine}.`, timestamp: new Date().toISOString() });
          healingHistory_.record(frameworkName, { oldSelector: targetSelector, newSelector: healResult.newSelector, success: false, reason: 'Patch failed' });
          break;
        }

        fs.writeFileSync(targetFile, patched, 'utf-8');
        send({ type: 'log', level: 'info', message: `Patched "${targetSelector}" → "${healResult.newSelector}" in ${path.basename(targetFile)}${pomTrace ? ` (locators key: ${pomTrace.locatorKey})` : ''}`, timestamp: new Date().toISOString() });

        const fixEntry = {
          attempt: attempt + 1,
          file: path.relative(fwDir, targetFile),
          line: targetLine,
          oldSelector: targetSelector,
          newSelector: healResult.newSelector,
          reason: healResult.reason,
          confidence,
          fromHistory: !!knownFix,
          pomTrace: pomTrace ? { locatorKey: pomTrace.locatorKey, file: pomTrace.file } : null,
          timestamp: new Date().toISOString()
        };

        healingHistory.push(fixEntry);
        successfulFixes.push(fixEntry); // Track for per-fix persistence (Gap 1)

        attempt++;
      }

      // ─── Final failure result ──────────────────────────────────
      if (!clientDisconnected) {
        // Gap 1: Selective revert — only revert the LAST failed fix, keep earlier successful ones
        if (originalFiles.size > 0 && successfulFixes.length > 0) {
          // The last fix caused the failure (or we ran out of retries). Revert only the last fix.
          const lastFix = successfulFixes[successfulFixes.length - 1];
          const lastFixPath = path.resolve(fwDir, lastFix.file);

          if (successfulFixes.length === 1) {
            // Only one fix was attempted and it failed — revert all
            for (const [fp, content] of originalFiles) {
              try { fs.writeFileSync(fp, content, 'utf-8'); } catch { /* best-effort */ }
            }
            send({ type: 'log', level: 'info', message: `Reverted ${originalFiles.size} file(s) to original state after failed healing`, timestamp: new Date().toISOString() });
            healingHistory_.record(frameworkName, { oldSelector: lastFix.oldSelector, newSelector: lastFix.newSelector, success: false, reason: 'Test still failed after fix', confidence: lastFix.confidence });
          } else {
            // Multiple fixes were applied — keep earlier ones that moved us forward, revert only the last
            // Re-apply all fixes except the last one on top of original content
            for (const [fp, origContent] of originalFiles) {
              let content = origContent;
              for (let i = 0; i < successfulFixes.length - 1; i++) {
                const fix = successfulFixes[i];
                const fixPath = path.resolve(fwDir, fix.file);
                if (fixPath === fp) {
                  content = content.replace(fix.oldSelector, fix.newSelector);
                }
              }
              try { fs.writeFileSync(fp, content, 'utf-8'); } catch { /* best-effort */ }
            }
            send({ type: 'log', level: 'info', message: `Kept ${successfulFixes.length - 1} earlier fix(es), reverted last failed fix`, timestamp: new Date().toISOString() });
            // Record earlier fixes as partial successes, last as failure
            for (let i = 0; i < successfulFixes.length - 1; i++) {
              healingHistory_.record(frameworkName, { ...successfulFixes[i], success: true, reason: 'Progressed past this selector' });
            }
            healingHistory_.record(frameworkName, { oldSelector: lastFix.oldSelector, newSelector: lastFix.newSelector, success: false, reason: 'Final retry still failed', confidence: lastFix.confidence });
          }
        } else if (originalFiles.size > 0) {
          // No fixes were applied (couldn't even start healing) — revert everything
          for (const [fp, content] of originalFiles) {
            try { fs.writeFileSync(fp, content, 'utf-8'); } catch { /* best-effort */ }
          }
          send({ type: 'log', level: 'info', message: `Reverted ${originalFiles.size} file(s) to original state`, timestamp: new Date().toISOString() });
        }

        const elapsed = Date.now() - overallStart;
        send({
          type: 'done',
          results: {
            status: 'failed',
            exitCode: 1,
            duration: elapsed,
            stdout: '',
            stderr: ''
          },
          healing: healingHistory.length > 0 ? { wasHealed: true, healedSuccessfully: false, history: healingHistory } : undefined,
          timestamp: new Date().toISOString()
        });
        send({ type: 'complete', message: `Test run FAILED (exit code 1, ${elapsed}ms)`, timestamp: new Date().toISOString() });
        res.end();
      }
    } catch (error) {
      if (!res.headersSent) {
        res.status(500).json({ success: false, error: error.message });
      } else {
        res.write(`data: ${JSON.stringify({ type: 'fatal', message: error.message, timestamp: new Date().toISOString() })}\n\n`);
        res.end();
      }
    }
  }

  /**
   * Spawn npx playwright test and return {code, stdout, stderr}
   * @private
   */
  _spawnTest(args, cwd, env, send, onChild) {
    return new Promise((resolve) => {
      const child = spawn('npx', args, { cwd, shell: true, env });
      if (onChild) onChild(child);

      let stdout = '';
      let stderr = '';

      child.stdout.on('data', (data) => {
        const text = data.toString();
        stdout += text;
        const lines = text.split('\n').filter(l => l.trim());
        for (const line of lines) {
          const trimmed = line.trim();
          let type = 'log';
          let level = 'info';

          if (trimmed.includes('✓')) {
            type = 'log';
            level = 'pass';
          } else if (trimmed.match(/^\d+ passed/)) {
            type = 'phase';
          } else if (trimmed.includes('✘') || trimmed.includes('failed') || trimmed.includes('Error')) {
            type = 'error';
            level = 'error';
          } else if (trimmed.startsWith('Running') || trimmed.startsWith('  ')) {
            type = 'phase';
          }

          send({ type, level, message: trimmed, timestamp: new Date().toISOString() });
        }
      });

      child.stderr.on('data', (data) => {
        const text = data.toString();
        stderr += text;
        const lines = text.split('\n').filter(l => l.trim());
        for (const line of lines) {
          send({ type: 'log', level: 'warn', message: line.trim(), timestamp: new Date().toISOString() });
        }
      });

      child.on('close', (code) => resolve({ code, stdout, stderr }));
      child.on('error', (err) => resolve({ code: 1, stdout, stderr, error: err.message }));
    });
  }

  /**
   * Parse Playwright test failure output to extract selector, file, line
   * @private
   */
  _parseTestFailure(stdout, stderr, fwDir) {
    const combined = stdout + '\n' + stderr;

    // Extract file and line FIRST — we need these to read the actual source
    let file = null;
    let line = null;

    const filePatterns = [
      new RegExp(`at\\s+${fwDir.replace(/\\/g, '\\\\').replace(/[.*+?^${}()|[\]]/g, '\\$&')}[\\\\/](.+?):(\\d+):\\d+`),
      /(?:tests|pages)[\\/]([^\s:]+\.ts):(\d+):\d+/,
      /([^\s:]+\.ts):(\d+):\d+/
    ];
    for (const pat of filePatterns) {
      const m = combined.match(pat);
      if (m) {
        file = m[1];
        line = parseInt(m[2]);
        break;
      }
    }

    // Extract selector from the ACTUAL source file line (not from stderr which mangles quotes)
    let selector = null;
    if (file && line) {
      const sourceFilePath = path.isAbsolute(file) ? file : path.resolve(fwDir, file);
      if (fs.existsSync(sourceFilePath)) {
        const sourceLines = fs.readFileSync(sourceFilePath, 'utf-8').split('\n');
        const failingLine = sourceLines[line - 1];
        if (failingLine) {
          // Try each quote type separately to avoid cross-matching
          const m = failingLine.match(/locator\(`([^`]*)`\)/) ||
                    failingLine.match(/locator\('([^']*)'\)/) ||
                    failingLine.match(/locator\("([^"]*)"\)/) ||
                    failingLine.match(/getByRole\(`([^`]*)`/) ||
                    failingLine.match(/getByRole\('([^']*)'/) ||
                    failingLine.match(/getByText\(`([^`]*)`/) ||
                    failingLine.match(/getByText\('([^']*)'/) ||
                    failingLine.match(/getByTestId\(`([^`]*)`/) ||
                    failingLine.match(/getByTestId\('([^']*)'/);
          if (m) selector = m[1];
        }
      }
    }

    // Fallback: try extracting from error output (may be mangled)
    if (!selector) {
      const locatorPatterns = [
        /locator\(`([^`]*)`\)/,
        /locator\('([^']*)'\)/,
        /locator\("([^"]*)"\)/,
        /waiting for locator\('([^']*)'\)/
      ];
      for (const pat of locatorPatterns) {
        const m = combined.match(pat);
        if (m) {
          selector = m[1].replace(/\\'/g, "'").replace(/\\"/g, '"');
          break;
        }
      }
    }

    const actionMatch = combined.match(/locator\([^)]+\)\.(click|fill|type|check|selectOption|waitFor|hover|press)/);
    const action = actionMatch ? actionMatch[1] : null;

    return { selector, file, line, action, fullError: combined.substring(0, 2000) };
  }

  /**
   * Use LLM to suggest a fixed selector based on error context
   * @private
   */
  async _healWithLLM(errorInfo, sourceCode, sourceFile, errorContext = null, screenshotBase64 = null, domSnippet = null) {
    const llm = getLLM();

    if (!llm._hasOpenAI()) {
      throw new Error('No LLM configured — AI self-healing unavailable. Set AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_CHAT_DEPLOYMENT.');
    }

    // Build the user prompt with all available context
    let userContent = `Test failed with this error:
${errorInfo.fullError.substring(0, 1500)}

Failing selector: ${errorInfo.selector}
Action: ${errorInfo.action || 'unknown'}
File: ${path.basename(sourceFile)} (line ${errorInfo.line})

Source code context (around the failing line):
${this._getSourceContext(sourceCode, errorInfo.line, 5)}`;

    // Append real DOM HTML if available (this has actual HTML tags)
    if (domSnippet) {
      userContent += `\n\n--- Real Page DOM HTML (SOURCE OF TRUTH — actual HTML tags and attributes) ---\n${domSnippet.substring(0, 4000)}`;
    }

    // Only include ARIA tree if we DON'T have real DOM (ARIA roles are misleading for tag names)
    if (!domSnippet && errorContext) {
      userContent += `\n\n--- Playwright Error Context (ARIA tree — WARNING: roles here are NOT HTML tags) ---\n${errorContext.substring(0, 3000)}`;
    }

    userContent += '\n\nSuggest a fixed selector.';

    const systemPrompt = `You are a Playwright test self-healing assistant. A test failed because a locator could not find an element on the page. Your job is to suggest the correct selector based on the REAL page HTML.

Rules:
- Return ONLY a JSON object: {"newSelector": "...", "reason": "...", "confidence": 0.0}
- confidence must be a number between 0.0 and 1.0 indicating how sure you are about the fix
- The newSelector must be a valid Playwright locator string (XPath or CSS)
${domSnippet ? `- You have been given the REAL PAGE DOM HTML. This is the absolute source of truth.
- Read the actual HTML tags and attributes carefully. Use ONLY what you see in the real DOM.
- If the DOM shows <input type="submit" value="Login">, the correct XPath is //input[@value='Login'] — NOT //button[text()='Login']. The element is an <input>, not a <button>.
- Match the EXACT tag name from the DOM: <input>, <button>, <a>, <div>, etc.
- Match attributes exactly as they appear: type, value, class, id, name, etc.
- NEVER guess or infer a tag name. ONLY use what the real DOM HTML shows.
` : `- CRITICAL: If ARIA tree data is provided, ARIA roles are NOT HTML tags. "button" role can be <input type="submit">, <button>, or any element with role="button". Do NOT assume HTML tag from ARIA role.
`}- Do NOT wrap in markdown code blocks`;

    try {
      const content = await llm.completeChat({
        system: systemPrompt,
        user: userContent,
        maxTokens: 300,
        temperature: 0.2
      });
      if (!content) throw new Error('Empty LLM response');

      try {
        return JSON.parse(content);
      } catch {
        // Try to extract JSON from the response
        const jsonMatch = content.match(/\{[\s\S]*"newSelector"[\s\S]*\}/);
        if (jsonMatch) return JSON.parse(jsonMatch[0]);
        throw new Error(`Could not parse LLM response: ${content.substring(0, 200)}`);
      }
    } catch (error) {
      throw new Error(`Self-healing LLM call failed: ${error.message}`);
    }
  }

  /**
   * Get source code lines around a specific line number
   * @private
   */
  _getSourceContext(source, lineNum, contextLines) {
    if (!lineNum) return source.substring(0, 500);
    const lines = source.split('\n');
    const start = Math.max(0, lineNum - contextLines - 1);
    const end = Math.min(lines.length, lineNum + contextLines);
    return lines.slice(start, end)
      .map((l, i) => `${start + i + 1}${start + i + 1 === lineNum ? ' >' : '  '} | ${l}`)
      .join('\n');
  }

  /**
   * Read the most recent error-context.md from test-results/
   * Playwright generates this on failure with page snapshot (ARIA tree), error details, and source.
   * @private
   */
  _readErrorContext(fwDir) {
    const testResultsDir = path.join(fwDir, 'test-results');
    if (!fs.existsSync(testResultsDir)) return null;

    try {
      // Find all error-context.md files
      const dirs = fs.readdirSync(testResultsDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && !d.name.startsWith('.'));

      let latestContext = null;
      let latestMtime = 0;

      for (const dir of dirs) {
        const contextFile = path.join(testResultsDir, dir.name, 'error-context.md');
        if (fs.existsSync(contextFile)) {
          const stat = fs.statSync(contextFile);
          if (stat.mtimeMs > latestMtime) {
            latestMtime = stat.mtimeMs;
            latestContext = fs.readFileSync(contextFile, 'utf-8');
          }
        }
      }

      return latestContext;
    } catch {
      return null;
    }
  }

  /**
   * Read the most recent failure screenshot from test-results/
   * Returns base64-encoded PNG or null.
   * @private
   */
  _readFailureScreenshot(fwDir) {
    const testResultsDir = path.join(fwDir, 'test-results');
    if (!fs.existsSync(testResultsDir)) return null;

    try {
      const dirs = fs.readdirSync(testResultsDir, { withFileTypes: true })
        .filter(d => d.isDirectory() && !d.name.startsWith('.'));

      let latestScreenshot = null;
      let latestMtime = 0;

      for (const dir of dirs) {
        const dirPath = path.join(testResultsDir, dir.name);
        const files = fs.readdirSync(dirPath);
        for (const f of files) {
          if (/\.(png|jpg|jpeg)$/i.test(f)) {
            const filePath = path.join(dirPath, f);
            const stat = fs.statSync(filePath);
            if (stat.mtimeMs > latestMtime) {
              latestMtime = stat.mtimeMs;
              latestScreenshot = filePath;
            }
          }
        }
      }

      if (latestScreenshot) {
        return fs.readFileSync(latestScreenshot).toString('base64');
      }
      return null;
    } catch {
      return null;
    }
  }

  /**
   * POM-aware selector tracing.
   * Given a selector from a test file, trace it through the page object chain
   * to find where the actual locator value is defined (e.g., in locators.ts).
   *
   * Trace chain: test line uses `locators.KEY` → locators.ts has `"KEY": "actual_selector"`
   * Or: test line calls `pageObj.method()` → page file has `locator(locators.KEY)` → locators.ts
   * @private
   */
  _traceSelector(fwDir, errorInfo) {
    try {
      const locatorsPath = path.join(fwDir, 'pages', 'locators.ts');
      if (!fs.existsSync(locatorsPath)) return null;

      const locatorsContent = fs.readFileSync(locatorsPath, 'utf-8');

      // Strategy 1: The error selector is a direct locator value in locators.ts
      // e.g., locators.ts has `"login_logout": ".decorativeSubmit"` and the error selector is `.decorativeSubmit`
      const locatorEntries = this._parseLocatorsFile(locatorsContent);
      for (const [key, value] of Object.entries(locatorEntries)) {
        if (value === errorInfo.selector) {
          const line = this._findLineNumber(locatorsContent, value);
          return {
            file: 'pages/locators.ts',
            fullPath: locatorsPath,
            locatorKey: key,
            selectorValue: value,
            line
          };
        }
      }

      // Strategy 2: The error points to a test line that calls a page object method.
      // Read the test line, find the method call, trace it through page files to the locator.
      if (errorInfo.file && errorInfo.line) {
        const testFilePath = path.resolve(fwDir, errorInfo.file);
        if (fs.existsSync(testFilePath)) {
          const testContent = fs.readFileSync(testFilePath, 'utf-8');
          const testLines = testContent.split('\n');
          const failingLine = testLines[errorInfo.line - 1] || '';

          // Check if failing line references locators.KEY directly
          const locRefMatch = failingLine.match(/locators\.(\w+)/);
          if (locRefMatch && locatorEntries[locRefMatch[1]]) {
            const key = locRefMatch[1];
            const value = locatorEntries[key];
            const line = this._findLineNumber(locatorsContent, value);
            return {
              file: 'pages/locators.ts',
              fullPath: locatorsPath,
              locatorKey: key,
              selectorValue: value,
              line
            };
          }
        }
      }

      // Strategy 3: Search all page files for the selector
      const pagesDir = path.join(fwDir, 'pages');
      if (fs.existsSync(pagesDir)) {
        const pageFiles = fs.readdirSync(pagesDir).filter(f => f.endsWith('.ts') && f !== 'locators.ts');
        for (const pageFile of pageFiles) {
          const pageContent = fs.readFileSync(path.join(pagesDir, pageFile), 'utf-8');
          // Check if any page method uses a locator key that maps to our failing selector
          for (const [key, value] of Object.entries(locatorEntries)) {
            if (value === errorInfo.selector && pageContent.includes(`locators.${key}`)) {
              const line = this._findLineNumber(locatorsContent, value);
              return {
                file: 'pages/locators.ts',
                fullPath: locatorsPath,
                locatorKey: key,
                selectorValue: value,
                line
              };
            }
          }
        }
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Parse locators.ts to extract key-value pairs
   * @private
   */
  _parseLocatorsFile(content) {
    const entries = {};
    // Match patterns like "key": "value" or 'key': 'value'
    const regex = /["'](\w+)["']\s*:\s*["'`]([^"'`]+)["'`]/g;
    let m;
    while ((m = regex.exec(content)) !== null) {
      entries[m[1]] = m[2];
    }
    return entries;
  }

  /**
   * Find the line number of a value in file content
   * @private
   */
  _findLineNumber(content, searchStr) {
    const lines = content.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes(searchStr)) return i + 1;
    }
    return null;
  }

  /**
   * Extract the first page.goto URL from test source code.
   * @private
   */
  _extractTestUrl(sourceCode) {
    // Match page.goto(`...`), page.goto('...'), page.goto("...")
    const m = sourceCode.match(/page\.goto\s*\(\s*[`'"](https?:\/\/[^`'"]+)[`'"]\s*\)/);
    return m ? m[1] : null;
  }

  /**
   * Crawl a URL using Playwright and capture the real DOM HTML.
   * Spawns a lightweight Playwright script to navigate and dump page.content().
   * Returns the HTML string or null on failure.
   * @private
   */
  async _crawlPageDOM(fwDir, url) {
    // Simple HTTP fetch — works for server-rendered pages (no JS execution needed)
    // This gets the actual HTML with real tags (e.g., <input type="submit">)
    const http = url.startsWith('https') ? require('https') : require('http');

    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 15000);

      const req = http.get(url, { timeout: 10000 }, (res) => {
        // Follow redirects (up to 3)
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          clearTimeout(timer);
          res.resume();
          return this._crawlPageDOM(fwDir, res.headers.location).then(resolve);
        }

        if (res.statusCode !== 200) {
          clearTimeout(timer);
          res.resume();
          return resolve(null);
        }

        let html = '';
        res.setEncoding('utf-8');
        res.on('data', (chunk) => {
          html += chunk;
          // Cap at 500KB to avoid memory issues
          if (html.length > 500000) { res.destroy(); }
        });
        res.on('end', () => { clearTimeout(timer); resolve(html || null); });
        res.on('error', () => { clearTimeout(timer); resolve(null); });
      });

      req.on('error', () => { clearTimeout(timer); resolve(null); });
      req.on('timeout', () => { req.destroy(); clearTimeout(timer); resolve(null); });
    });
  }

  /**
   * Trim DOM HTML to relevant section around the failing element.
   * Extracts a focused snippet containing likely matches for the selector.
   * @private
   */
  _extractRelevantDOM(fullHTML, selector, maxChars = 3000) {
    if (!fullHTML || fullHTML.length <= maxChars) return fullHTML;

    // Try to find a section of DOM containing the element
    // Extract tag/attribute hints from the selector
    const hints = [];

    // XPath: //tag[@attr='val'] or //tag[text()='val'] or //tag[contains(text(),'val')]
    const tagMatch = selector.match(/\/\/(\w+)/);
    if (tagMatch) hints.push(tagMatch[1]);

    const attrMatch = selector.match(/@(\w+)\s*=\s*['"]([^'"]+)['"]/);
    if (attrMatch) hints.push(attrMatch[2]);

    const textMatch = selector.match(/text\(\)\s*[,=]\s*['"]([^'"]+)['"]/);
    if (textMatch) hints.push(textMatch[1]);

    const containsMatch = selector.match(/contains\s*\(\s*text\(\)\s*,\s*['"]([^'"]+)['"]\s*\)/);
    if (containsMatch) hints.push(containsMatch[1]);

    // CSS: .class, #id, [attr='val'], tag
    const cssIdMatch = selector.match(/#([\w-]+)/);
    if (cssIdMatch) hints.push(cssIdMatch[1]);

    const cssClassMatch = selector.match(/\.([\w-]+)/);
    if (cssClassMatch) hints.push(cssClassMatch[1]);

    // Search for best match in HTML
    for (const hint of hints) {
      const idx = fullHTML.indexOf(hint);
      if (idx !== -1) {
        const start = Math.max(0, idx - Math.floor(maxChars / 2));
        const end = Math.min(fullHTML.length, idx + Math.floor(maxChars / 2));
        return `...${fullHTML.substring(start, end)}...`;
      }
    }

    // Fallback: look for <form>, <body> sections
    const formMatch = fullHTML.match(/<form[\s\S]{0,3000}<\/form>/i);
    if (formMatch) return formMatch[0];

    // Last resort: return head-trimmed
    return fullHTML.substring(0, maxChars) + '\n... (truncated)';
  }

  /**
   * GET /api/framework/:name/test-content/:filename
   * Read a test or page file content
   */
  async getFileContent(req, res) {
    try {
      const { name, filename } = req.params;
      const { folder } = req.query; // 'tests' or 'pages'

      const fwDir = path.join(FRAMEWORKS_DIR, name);
      const targetDir = folder === 'pages' ? 'pages' : 'tests';
      const filepath = path.join(fwDir, targetDir, filename);

      // Prevent path traversal
      if (!filepath.startsWith(fwDir)) {
        return res.status(400).json({ success: false, error: 'Invalid path' });
      }

      if (!fs.existsSync(filepath)) {
        return res.status(404).json({ success: false, error: 'File not found' });
      }

      const content = fs.readFileSync(filepath, 'utf-8');
      res.json({ success: true, data: { filename, folder: targetDir, content } });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  // ─── Private helpers ────────────────────────────────────────

  _listFiles(dir, extensions) {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir)
      .filter(f => {
        const ext = path.extname(f).toLowerCase();
        return extensions.includes(ext) && !f.startsWith('.');
      })
      .map(f => ({
        name: f,
        path: path.join(dir, f),
        size: fs.statSync(path.join(dir, f)).size
      }));
  }

  /**
   * Parse the "key": "value" pairs from the current locators.ts file in a way
   * that tolerates previously-written entries containing unescaped double quotes
   * (e.g. `"nameInput": "input[name="name"][type="text"]"`). We find every
   * `"key":` and then capture everything up to the next `",\n  "` or the
   * closing brace.
   */
  _parseExistingLocators(content) {
    const out = {};
    const bodyMatch = content.match(/export const locators\s*=\s*\{([\s\S]*?)\}\s*;?\s*$/m);
    if (!bodyMatch) return out;
    const body = bodyMatch[1];

    const keyRegex = /"([^"\\]+)"\s*:\s*"/g;
    let match;
    const hits = [];
    while ((match = keyRegex.exec(body)) !== null) {
      hits.push({ key: match[1], start: match.index + match[0].length });
    }
    for (let i = 0; i < hits.length; i++) {
      const current = hits[i];
      const nextStart = i + 1 < hits.length ? hits[i + 1].start : body.length;
      const slice = body.slice(current.start, nextStart);
      // Find the closing quote of the value: the last `"` before an optional comma/newline.
      // We walk backwards from nextStart.
      const closeIdx = slice.lastIndexOf('"');
      if (closeIdx === -1) continue;
      const raw = slice.slice(0, closeIdx);
      // Normalize any accidentally escaped backslashes produced by earlier runs.
      out[current.key] = raw.replace(/\\"/g, '"');
    }
    return out;
  }

  /**
   * Build a minimal framework context (page files + existing locator keys) so
   * the rewriter can know which ../pages/<x> imports need a .js suffix and
   * which locator keys already exist in locators.ts.
   */
  _buildFrameworkContextForRewriter(fwDir) {
    const existingPages = {};
    const pagesDir = path.join(fwDir, 'pages');
    if (fs.existsSync(pagesDir)) {
      for (const name of fs.readdirSync(pagesDir)) {
        if (name.endsWith('.ts')) existingPages[name] = '';
      }
    }
    let availableLocatorKeys = [];
    const locatorsPath = path.join(fwDir, 'pages', 'locators.ts');
    if (fs.existsSync(locatorsPath)) {
      const raw = fs.readFileSync(locatorsPath, 'utf-8');
      const parsed = this._parseExistingLocators(raw);
      availableLocatorKeys = Object.keys(parsed);
    }
    return { existingPages, availableLocatorKeys };
  }

  _updateLocators(locatorsPath, newLocators) {
    let content = '';
    if (fs.existsSync(locatorsPath)) {
      content = fs.readFileSync(locatorsPath, 'utf-8');
    }

    const existing = this._parseExistingLocators(content);
    const merged = { ...existing, ...newLocators };

    const serialize = (value) => JSON.stringify(String(value));
    // Normalize keys: ensure they can be used with dot access (`locators.x`).
    // Keys starting with a digit get prefixed so generated code can reference them.
    const normalizeKey = (rawKey) => {
      const k = String(rawKey || '').trim();
      if (!k) return null;
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) return k;
      if (/^\d/.test(k)) return `n${k}`.replace(/[^A-Za-z0-9_]/g, '_');
      return k.replace(/[^A-Za-z0-9_]/g, '_');
    };
    const seen = new Set();
    const lines = Object.entries(merged)
      .map(([key, value]) => [normalizeKey(key), value])
      .filter(([key]) => key && !seen.has(key) && seen.add(key))
      .map(([key, value]) => `  ${JSON.stringify(key)}: ${serialize(value)}`)
      .join(',\n');

    const updatedContent = `\nexport const locators = {\n\n${lines}\n\n};\n`;
    fs.writeFileSync(locatorsPath, updatedContent, 'utf-8');
  }

  _updateFixtures(fixturesPath, className, pageFileName, parentClass) {
    if (!fs.existsSync(fixturesPath)) return;

    let content = fs.readFileSync(fixturesPath, 'utf-8');

    // Build import path (without .ts extension)
    const importPath = `../pages/${pageFileName.replace(/\.ts$/, '')}`;
    const importLine = `import { ${className} } from "${importPath}";`;

    // Check if already imported
    if (content.includes(className)) return;

    // Add import after last import line
    const importLines = content.split('\n');
    let lastImportIdx = -1;
    for (let i = 0; i < importLines.length; i++) {
      if (importLines[i].trim().startsWith('import ')) {
        lastImportIdx = i;
      }
    }
    if (lastImportIdx >= 0) {
      importLines.splice(lastImportIdx + 1, 0, importLine);
    }
    content = importLines.join('\n');

    // Add to type definition
    const fixtureKey = className.charAt(0).toLowerCase() + className.slice(1).replace(/Page$/, 'p');
    const typeMatch = content.match(/type\s+myFixtures\s*=\s*\{/);
    if (typeMatch) {
      const insertPos = content.indexOf(typeMatch[0]) + typeMatch[0].length;
      content = content.slice(0, insertPos) + `\n    ${fixtureKey}:${className},` + content.slice(insertPos);
    }

    // Add fixture implementation before closing })
    const fixtureImpl = `\n    ${fixtureKey} : async({page},use)=>{\n        const ${fixtureKey} = new ${className}(page)\n        await use(${fixtureKey})\n    },\n`;

    // Find the last fixture definition (before the closing })
    const lastFixtureMatch = content.lastIndexOf('await use(');
    if (lastFixtureMatch !== -1) {
      // Find the closing of that fixture block
      const afterUse = content.indexOf('},', lastFixtureMatch);
      if (afterUse !== -1) {
        content = content.slice(0, afterUse + 2) + fixtureImpl + content.slice(afterUse + 2);
      }
    }

    fs.writeFileSync(fixturesPath, content, 'utf-8');
  }

  _normalizeLocatorsImport(content) {
    const lines = content.split('\n');
    const kept = [];
    let hasLocatorsImport = false;
    for (const line of lines) {
      if (/^\s*import\s*\{\s*locators\s*\}\s*from\s*['"]\.\/locators(\.js)?['"]\s*;?\s*$/.test(line)) {
        if (!hasLocatorsImport) {
          kept.push("import { locators } from './locators.js';");
          hasLocatorsImport = true;
        }
        continue;
      }
      kept.push(line);
    }
    return kept.join('\n');
  }

  /**
   * GET /api/framework/:name/report
   * Check if a playwright-report exists and return its metadata
   */
  async getReport(req, res) {
    try {
      const { name } = req.params;
      const fwDir = path.join(FRAMEWORKS_DIR, name);
      const reportDir = path.join(fwDir, 'playwright-report');
      const reportFile = path.join(reportDir, 'index.html');

      if (!fs.existsSync(reportFile)) {
        return res.json({ success: true, data: null });
      }

      const stat = fs.statSync(reportFile);
      return res.json({
        success: true,
        data: {
          framework: name,
          lastModified: stat.mtime.toISOString(),
          size: stat.size
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * GET /api/framework/:name/report/view
   * Serve the playwright-report/index.html content
   */
  async viewReport(req, res) {
    try {
      const { name } = req.params;
      const fwDir = path.join(FRAMEWORKS_DIR, name);
      const reportFile = path.join(fwDir, 'playwright-report', 'index.html');

      if (!fs.existsSync(reportFile)) {
        return res.status(404).json({ success: false, error: 'No report found. Run tests first.' });
      }

      const content = fs.readFileSync(reportFile, 'utf-8');
      res.setHeader('Content-Type', 'text/html');
      res.send(content);
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * POST /api/framework/:name/generated-tests/cleanup
   * Delete generated tests older than N days from tests/generated
   */
  async cleanupGeneratedTests(req, res) {
    try {
      const { name } = req.params;
      const days = Number(req.body?.days ?? 7);
      const fwDir = path.join(FRAMEWORKS_DIR, name);
      const generatedDir = path.join(fwDir, 'tests', 'generated');

      if (!fs.existsSync(fwDir)) {
        return res.status(404).json({ success: false, error: `Framework "${name}" not found` });
      }

      if (!fs.existsSync(generatedDir)) {
        return res.json({ success: true, data: { deleted: 0, kept: 0, files: [] } });
      }

      const cutoff = Date.now() - (Math.max(days, 0) * 24 * 60 * 60 * 1000);
      const files = fs.readdirSync(generatedDir).filter((f) => f.endsWith('.spec.ts'));
      let deleted = 0;
      let kept = 0;
      const deletedFiles = [];

      for (const file of files) {
        const filePath = path.join(generatedDir, file);
        const stat = fs.statSync(filePath);
        if (stat.mtimeMs < cutoff) {
          fs.unlinkSync(filePath);
          deleted++;
          deletedFiles.push(file);
        } else {
          kept++;
        }
      }

      return res.json({
        success: true,
        data: { deleted, kept, files: deletedFiles, days }
      });
    } catch (error) {
      return res.status(500).json({ success: false, error: error.message });
    }
  }
}

module.exports = FrameworkController;
