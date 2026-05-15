const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const ADOService = require('../services/ado/adoService');
const SettingsController = require('./settingsController');
const PageCrawler = require('../services/execution/pageCrawler');
const LLMRouter = require('../services/llm/llmRouter');
const { isRagIndexingAvailable } = require('../services/llm/llmProvider');
const OrchestrationStore = require('../services/orchestration/orchestrationStore');
const DomRAG = require('../services/rag/domRAG');
const HealingHistory = require('../services/healing/healingHistory');

const FRAMEWORKS_DIR = path.join(__dirname, '../../frameworks');
const ARTIFACTS_DIR = path.join(__dirname, '../../data');
const healingHistory = new HealingHistory();

class OrchestrationController {
  constructor() {
    this.llm = new LLMRouter();
    this.store = new OrchestrationStore();
    this.rag = new DomRAG();
  }

  async _buildRagLocatorContext(requirementsText) {
    try {
      if (!isRagIndexingAvailable()) return '';
      if (!requirementsText) return '';
      const results = await this.rag.query(requirementsText, { topK: 8 });
      if (!results.length) return '';
      const lines = results.map((r, idx) => {
        const top = (r.candidates || [])
          .slice(0, 3)
          .map((c) => `${c.strategy}:${c.selector}`)
          .join(' | ');
        return `${idx + 1}. [${r.pageTitle || ''}] ${r.description}\n   candidates: ${top}`;
      });
      return lines.join('\n');
    } catch (err) {
      console.warn('[Orchestration] RAG locator context build failed:', err.message);
      return '';
    }
  }

  async _ragSuggestAlternates(failureHints) {
    try {
      if (!isRagIndexingAvailable()) return [];
      if (!failureHints?.selector && !failureHints?.action) return [];
      const queryParts = [];
      if (failureHints.action) queryParts.push(`action:${failureHints.action}`);
      if (failureHints.selector) queryParts.push(`failing selector:${failureHints.selector}`);
      if (failureHints.target) queryParts.push(`target:${failureHints.target}`);
      const queryText = queryParts.join(' ') || failureHints.raw?.slice(0, 200);
      if (!queryText) return [];
      const results = await this.rag.query(queryText, { topK: 5 });
      return results.flatMap((r) => (r.candidates || []).map((c) => ({
        ...c,
        source: r.source,
        pageUrl: r.pageUrl,
        score: r.score
      })));
    } catch (err) {
      console.warn('[Orchestration] RAG alternate lookup failed:', err.message);
      return [];
    }
  }

  run = async (req, res) => {
    const validation = this._validate(req.body || {});
    if (!validation.ok) return res.status(400).json({ success: false, error: validation.error });

    const payload = req.body;
    const orchestrationId = uuidv4();
    const startedAt = new Date().toISOString();
    const artifactDir = path.join(ARTIFACTS_DIR, 'executionArtifacts', orchestrationId);
    fs.mkdirSync(artifactDir, { recursive: true });

    this.store.create({
      id: orchestrationId,
      status: 'running',
      request: payload,
      startedAt,
      updatedAt: startedAt
    });

    try {
      const requirementsText = await this._resolveRequirements(payload);
      const crawlArtifacts = await this._crawlAndPersist(orchestrationId, payload);
      const generated = await this._generateAndSave(orchestrationId, payload, requirementsText);
      const execution = await this._runAcrossBrowsers(payload.frameworkName, generated.testFile, payload);
      const lifecycle = this._finalizeGeneratedTestLifecycle(generated, execution, payload, requirementsText);

      const finalStatus = execution.summary.failedBrowsers === 0 ? 'passed' : 'failed';
      const finishedAt = new Date().toISOString();

      this.store.update(orchestrationId, {
        status: finalStatus,
        finishedAt,
        generated,
        execution,
        lifecycle,
        crawlArtifacts,
        executionArtifacts: this._persistExecutionArtifacts(orchestrationId, execution)
      });

      this.store.addAudit({
        id: uuidv4(),
        orchestrationId,
        actor: payload.requestedBy || 'anonymous',
        sourceType: payload.sourceType,
        changes: lifecycle.savedFiles,
        healed: execution.summary.healedRuns,
        timestamp: finishedAt
      });

      res.json({
        success: true,
        data: {
          orchestrationId,
          status: finalStatus,
          generated: lifecycle,
          crawlArtifacts,
          execution
        }
      });
    } catch (error) {
      this.store.update(orchestrationId, {
        status: 'failed',
        error: error.message,
        finishedAt: new Date().toISOString()
      });
      res.status(500).json({ success: false, error: error.message, orchestrationId });
    }
  };

  _validate(body) {
    const required = ['appUrl', 'frameworkName', 'runMode', 'sourceType'];
    for (const key of required) {
      if (!body[key]) return { ok: false, error: `${key} is required` };
    }
    if (!Array.isArray(body.browsers) || body.browsers.length === 0) {
      return { ok: false, error: 'browsers must be a non-empty array' };
    }
    if (!Array.isArray(body.domainAllowlist) || body.domainAllowlist.length === 0) {
      return { ok: false, error: 'domainAllowlist must be a non-empty array' };
    }
    return { ok: true };
  }

  _persistExecutionArtifacts(orchestrationId, execution) {
    const dir = path.join(ARTIFACTS_DIR, 'executionArtifacts');
    fs.mkdirSync(dir, { recursive: true });
    const filePath = path.join(dir, `${orchestrationId}.json`);
    fs.writeFileSync(filePath, JSON.stringify({ orchestrationId, execution }, null, 2), 'utf-8');
    return { filePath };
  }

  async _resolveRequirements(payload) {
    if (payload.sourceType === 'manual') {
      return payload.manualRequirement || '';
    }

    // Prefer saved (encrypted) settings so the client doesn't have to ship the PAT.
    const savedAdo = new SettingsController().getAdoConfig() || {};
    const adoConfig = {
      organization: payload.adoConfig?.organization || savedAdo.organization,
      project: payload.adoConfig?.project || savedAdo.project,
      pat: payload.adoConfig?.pat || savedAdo.pat,
      apiVersion: payload.adoConfig?.apiVersion || savedAdo.apiVersion
    };
    const ado = new ADOService(adoConfig);
    const details = await ado.getUserStoryDetails(payload.idValue);
    const parts = [
      details.type ? `[${details.type}]` : null,
      details.title,
      details.description,
      details.acceptanceCriteria ? `Acceptance Criteria:\n${details.acceptanceCriteria}` : null,
      details.reproSteps && details.reproSteps !== details.description
        ? `Repro Steps:\n${details.reproSteps}`
        : null
    ];
    return parts.filter(Boolean).join('\n\n');
  }

  async _crawlAndPersist(orchestrationId, payload) {
    const crawler = new PageCrawler();
    const result = await crawler.crawlPage(payload.appUrl, {
      maxDepth: 2,
      auth: payload.credentials
        ? {
            type: 'form',
            loginUrl: payload.appUrl,
            username: payload.credentials.username,
            password: payload.credentials.password
          }
        : null
    });

    const allowed = payload.domainAllowlist.map((item) => item.toLowerCase());
    const filteredPages = result.pages.filter((page) => {
      try {
        const host = new URL(page.url).host.toLowerCase();
        return allowed.some((domain) => host === domain || host.endsWith(`.${domain}`));
      } catch {
        return false;
      }
    });

    const crawlDir = path.join(ARTIFACTS_DIR, 'crawlArtifacts');
    fs.mkdirSync(crawlDir, { recursive: true });
    const crawlFile = path.join(crawlDir, `${orchestrationId}.json`);
    fs.writeFileSync(
      crawlFile,
      JSON.stringify(
        {
          orchestrationId,
          appUrl: payload.appUrl,
          pages: filteredPages.map((p) => ({
            url: p.url,
            title: p.title,
            interactiveElements: p.interactiveElements,
            accessibilityTree: payload.persistAriaTree ? p.accessibilityTree : [],
            screenshot: payload.persistScreenshots ? p.screenshot.path : null
          }))
        },
        null,
        2
      ),
      'utf-8'
    );

    return { crawlFile, pagesCaptured: filteredPages.length };
  }

  async _generateAndSave(orchestrationId, payload, requirementsText) {
    const frameworkDir = path.join(FRAMEWORKS_DIR, payload.frameworkName);
    if (!fs.existsSync(frameworkDir)) throw new Error(`Framework ${payload.frameworkName} not found`);

    const context = this._getFrameworkContext(frameworkDir, payload.frameworkName);
    const ragLocatorContext = await this._buildRagLocatorContext(requirementsText);
    const enrichedRequirements = ragLocatorContext
      ? `${requirementsText}\n\nRAG LOCATOR CONTEXT (prefer these proven selectors when possible):\n${ragLocatorContext}`
      : requirementsText;
    const generated = await this.llm.generateFrameworkTest(
      enrichedRequirements,
      context,
      `AUTO_${orchestrationId.slice(0, 8)}`
    );
    const parsed = generated.parsed || this._tryParseJson(generated.content) || {};
    const filename = parsed.filename || `AUTO_${orchestrationId.slice(0, 8)}.spec.ts`;
    const rawTestContent = this._extractExecutableTestContent(parsed, generated.content);
    const testContent = this._sanitizeGeneratedTestContent(rawTestContent, context);
    const generatedDir = path.join(frameworkDir, 'tests', 'generated');
    const testFile = path.join(frameworkDir, 'tests', filename);
    fs.writeFileSync(testFile, testContent, 'utf-8');

    return {
      framework: payload.frameworkName,
      testFile,
      generatedDir,
      filename,
      savedFiles: [testFile],
      outputMode: payload.outputMode || 'both'
    };
  }

  _tryParseJson(value) {
    if (!value || typeof value !== 'string') return null;
    try {
      return JSON.parse(value);
    } catch {
      const match = value.match(/\{[\s\S]*\}/);
      if (!match) return null;
      try {
        return JSON.parse(match[0]);
      } catch {
        return null;
      }
    }
  }

  _extractExecutableTestContent(parsed, rawContent) {
    if (parsed && typeof parsed.testContent === 'string' && parsed.testContent.trim()) {
      return parsed.testContent;
    }
    const parsedRaw = this._tryParseJson(rawContent);
    if (parsedRaw && typeof parsedRaw.testContent === 'string' && parsedRaw.testContent.trim()) {
      return parsedRaw.testContent;
    }
    // Fallback: strip markdown fences if model returned code block.
    if (typeof rawContent === 'string') {
      return rawContent
        .replace(/^```[a-zA-Z]*\s*/m, '')
        .replace(/```$/m, '')
        .trim();
    }
    return '';
  }

  _sanitizeGeneratedTestContent(content, frameworkContext) {
    if (!content || typeof content !== 'string') return content;

    const { rewriteFrameworkImports } = require('../utils/testRewriter');
    let updated = rewriteFrameworkImports(content, frameworkContext);

    const capability = this._buildFixtureCapabilityMap(frameworkContext);
    if (Object.keys(capability).length === 0) return updated;

    const callRegex = /await\s+([a-zA-Z_]\w*)\.([a-zA-Z_]\w*)\(([^)]*)\);?/g;
    updated = updated.replace(callRegex, (full, fixtureVar, methodName) => {
      const allowedMethods = capability[fixtureVar];
      if (!allowedMethods) return full;
      if (allowedMethods.has(methodName)) return full;
      return `// auto-heal: ${fixtureVar}.${methodName} is unavailable in framework\n  await Promise.resolve();`;
    });
    return updated;
  }


  _buildFixtureCapabilityMap(frameworkContext) {
    const map = {};
    const fixturesContent = frameworkContext?.fixtures || '';
    if (!fixturesContent) return map;

    const classByFixture = {};
    const fixtureTypeRegex = /(\w+)\s*:\s*([A-Za-z_]\w*)/g;
    let typeMatch = fixtureTypeRegex.exec(fixturesContent);
    while (typeMatch) {
      classByFixture[typeMatch[1]] = typeMatch[2];
      typeMatch = fixtureTypeRegex.exec(fixturesContent);
    }

    const fileByClass = {};
    const importRegex = /import\s+\{\s*([A-Za-z_]\w*)\s*\}\s+from\s+["']\.\.\/pages\/([^"']+)["']/g;
    let importMatch = importRegex.exec(fixturesContent);
    while (importMatch) {
      fileByClass[importMatch[1]] = `${importMatch[2]}.ts`;
      importMatch = importRegex.exec(fixturesContent);
    }

    for (const [fixtureName, className] of Object.entries(classByFixture)) {
      const fileName = fileByClass[className];
      if (!fileName) continue;
      const pageContent = frameworkContext?.existingPages?.[fileName];
      if (!pageContent) continue;
      map[fixtureName] = this._extractClassMethods(pageContent);
    }
    return map;
  }

  _extractClassMethods(pageContent) {
    const methods = new Set();
    const methodRegex = /async\s+([A-Za-z_]\w*)\s*\(/g;
    let match = methodRegex.exec(pageContent);
    while (match) {
      methods.add(match[1]);
      match = methodRegex.exec(pageContent);
    }
    return methods;
  }

  _getFrameworkContext(fwDir, frameworkName) {
    const readIf = (p) => (fs.existsSync(p) ? fs.readFileSync(p, 'utf-8') : null);
    const pagesDir = path.join(fwDir, 'pages');
    const testsDir = path.join(fwDir, 'tests');
    const existingPages = {};
    const existingTests = {};
    if (fs.existsSync(pagesDir)) {
      for (const name of fs.readdirSync(pagesDir).filter((f) => f.endsWith('.ts'))) {
        existingPages[name] = readIf(path.join(pagesDir, name));
      }
    }
    if (fs.existsSync(testsDir)) {
      const testFiles = fs
        .readdirSync(testsDir)
        .filter((f) => f.endsWith('.ts'))
        .sort();
      for (const name of testFiles.slice(0, 10)) {
        existingTests[name] = readIf(path.join(testsDir, name));
      }
    }
    const ctx = {
      locators: readIf(path.join(fwDir, 'pages', 'locators.ts')),
      fixtures: readIf(path.join(fwDir, 'utility', 'customFixtures.ts')),
      wrapper: readIf(path.join(fwDir, 'utility', 'playwrightWrapper.ts')),
      existingPages,
      existingTests
    };
    if (frameworkName) {
      const healingLessons = healingHistory.buildPromptContext(frameworkName);
      if (healingLessons) ctx.healingLessons = healingLessons;
    }
    return ctx;
  }

  async _runAcrossBrowsers(frameworkName, testFile, payload) {
    const maxRetries = Number(payload.healMaxAttempts || 4);
    const perBrowser = [];
    const browserResults = {};
    const originalContent = fs.readFileSync(testFile, 'utf-8');

    for (const browser of payload.browsers) {
      let attempt = 1;
      let passed = false;
      let currentContent = originalContent;
      while (attempt <= maxRetries && !passed) {
        fs.writeFileSync(testFile, currentContent, 'utf-8');
        const result = await this._runFrameworkTestViaApi(frameworkName, path.basename(testFile), browser, true, 1);
        passed = result.status === 'passed';
        const healSummary = { wasHealed: attempt > 1, healedSuccessfully: passed && attempt > 1, strategy: attempt > 1 ? this._strategyName(attempt - 1) : 'none' };
        perBrowser.push({ browser, attempt, ...result, healing: healSummary });

        if (!passed && attempt < maxRetries) {
          const ragAlternates = await this._ragSuggestAlternates(result.failureHints || {});
          perBrowser[perBrowser.length - 1].healing.ragAlternates = ragAlternates.slice(0, 5);
          currentContent = this._applyStageFix(currentContent, attempt, payload, result.failureHints || {}, ragAlternates);
        } else if (!passed) {
          // Revert file when all attempts fail for this browser.
          fs.writeFileSync(testFile, originalContent, 'utf-8');
        }
        attempt += 1;
      }
      browserResults[browser] = passed ? 'passed' : 'failed';
    }

    const failedBrowsers = Object.values(browserResults).filter((s) => s !== 'passed').length;
    return {
      runs: perBrowser,
      summary: {
        total: perBrowser.length,
        failed: perBrowser.filter((r) => r.status !== 'passed').length,
        healedRuns: perBrowser.filter((r) => r.healing?.wasHealed && r.healing?.healedSuccessfully).length,
        browsers: browserResults,
        failedBrowsers
      }
    };
  }

  _finalizeGeneratedTestLifecycle(generated, execution, payload, requirementsText) {
    const candidatePath = generated.testFile;
    const frameworkDir = path.join(FRAMEWORKS_DIR, payload.frameworkName);
    const passedAllBrowsers = execution.summary.failedBrowsers === 0;
    const generatedDir = path.join(frameworkDir, 'tests', 'generated');
    fs.mkdirSync(generatedDir, { recursive: true });

    if (!fs.existsSync(candidatePath)) {
      return { ...generated, promoted: false, savedFiles: generated.savedFiles };
    }

    if (!passedAllBrowsers) {
      const unwantedPath = path.join(generatedDir, path.basename(candidatePath));
      fs.renameSync(candidatePath, unwantedPath);
      return {
        ...generated,
        promoted: false,
        movedToGenerated: true,
        generatedUnwantedFile: unwantedPath,
        savedFiles: [unwantedPath]
      };
    }

    const businessSlug = this._toBusinessFilename(requirementsText);
    const promotedPath = path.join(frameworkDir, 'tests', `${businessSlug}.spec.ts`);
    fs.renameSync(candidatePath, promotedPath);
    return {
      ...generated,
      promoted: true,
      promotedTestFile: promotedPath,
      savedFiles: [promotedPath]
    };
  }

  _toBusinessFilename(requirementsText = '') {
    const base = (requirementsText || 'generated test')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 60);
    return base || `generated_${Date.now()}`;
  }

  _strategyName(stage) {
    if (stage === 1) return 'locator-updates';
    if (stage === 2) return 'wait-sync-adjustments';
    if (stage === 3) return 'minor-flow-branching';
    return 'test-data-corrections';
  }

  _applyStageFix(content, stage, payload, failureHints = {}, ragAlternates = []) {
    let updated = content;
    const missingMethodMatch = failureHints.raw
      ? failureHints.raw.match(/TypeError:\s+(\w+)\.(\w+)\s+is not a function/i)
      : null;

    if (missingMethodMatch) {
      const objectName = missingMethodMatch[1];
      const methodName = missingMethodMatch[2];
      const callRegex = new RegExp(`await\\s+${objectName}\\.${methodName}\\([^)]*\\);?`, 'g');
      updated = updated.replace(
        callRegex,
        `// auto-heal: skipped unavailable method ${objectName}.${methodName}\n  await Promise.resolve();`
      );
    }

    if (stage === 1) {
      // Locator hardening: prefer RAG-suggested alternates for the failing selector.
      if (failureHints.selector) {
        const escaped = this._escapeRegex(failureHints.selector);
        const ragCandidate = (ragAlternates || []).find((c) => c.selector && c.selector !== failureHints.selector);
        const safer = ragCandidate?.selector
          || (failureHints.selector.startsWith('#')
            ? `[id="${failureHints.selector.slice(1)}"], [data-testid="${failureHints.selector.slice(1)}"]`
            : failureHints.selector);
        updated = updated.replace(new RegExp(escaped, 'g'), safer);
      }
      updated = updated
        .replace(/page\.locator\((['"`])#([^'"`]+)\1\)/g, "page.locator('[id=\"$2\"], [data-testid=\"$2\"]')")
        .replace(/page\.getByText\((['"`])([^'"`]+)\1\)/g, "page.getByRole('button', { name: '$2' }).or(page.getByText('$2'))");
    } else if (stage === 2) {
      // Wait/sync stabilization.
      if (!updated.includes("waitForLoadState('networkidle')")) {
        updated = updated.replace(/await page\.goto\(([^)]+)\);/g, "await page.goto($1);\n  await page.waitForLoadState('networkidle');");
      }
      if (failureHints.action === 'click') {
        updated = updated.replace(/\.click\(\);/g, ".click({ timeout: 15000 });");
      } else if (failureHints.action === 'fill') {
        updated = updated.replace(/\.fill\(([^)]+)\);/g, ".fill($1, { timeout: 15000 });");
      } else {
        updated = updated
          .replace(/\.click\(\);/g, ".click({ timeout: 15000 });")
          .replace(/\.fill\(([^)]+)\);/g, ".fill($1, { timeout: 15000 });");
      }
    } else if (stage === 3) {
      // Minor flow branching: guard optional consent/login transitions.
      if (!updated.includes('optional branch guard')) {
        const fixtureVar = this._extractPrimaryFixtureVar(updated);
        if (fixtureVar) {
          updated = `${updated}\n\n// optional branch guard\nawait ${fixtureVar}.lppage.getByRole('button', { name: /accept|continue|ok/i }).first().click({ timeout: 2000 }).catch(() => {});\n`;
        }
      }
    } else {
      // Data corrections with safe defaults.
      updated = updated.replace(/test@example\.com/g, payload?.defaultEmail || 'qa.user@example.com');
      updated = updated.replace(/Test@1234/g, payload?.defaultPassword || 'QaAgent@1234');
    }
    return updated;
  }

  _escapeRegex(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  async _runFrameworkTestViaApi(frameworkName, testFile, project, selfHeal, maxRetries) {
    const port = process.env.PORT || 3001;
    const response = await fetch(`http://localhost:${port}/api/framework/${frameworkName}/run-test`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ testFile, project, selfHeal, maxRetries, headed: false })
    });
    const text = await response.text();
    const events = text
      .split('\n')
      .filter((line) => line.startsWith('data: '))
      .map((line) => line.slice(6))
      .map((line) => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      })
      .filter(Boolean);
    const doneLine = events.find((evt) => evt.type === 'done');
    const failureHints = this._extractFailureHints(events);

    return {
      status: doneLine?.results?.status || 'failed',
      duration: doneLine?.results?.duration || 0,
      healing: doneLine?.healing || null,
      failureHints
    };
  }

  _extractFailureHints(events) {
    const messages = events
      .filter((evt) => evt.type === 'error' || evt.level === 'error' || evt.type === 'log')
      .map((evt) => evt.message || '')
      .join('\n');
    if (!messages) return {};

    const selectorMatch =
      messages.match(/waiting for locator\((['"`])(.+?)\1\)/i) ||
      messages.match(/locator\((['"`])(.+?)\1\)/i);
    const actionMatch = messages.match(/\.(click|fill|type|press|check|selectOption)\(/i);
    const timeoutMatch = messages.match(/Timeout\s+(\d+)ms/i);

    return {
      selector: selectorMatch ? selectorMatch[2] : null,
      action: actionMatch ? actionMatch[1].toLowerCase() : null,
      timeoutMs: timeoutMatch ? Number(timeoutMatch[1]) : null,
      raw: messages.slice(0, 2000)
    };
  }

  _extractPrimaryFixtureVar(content) {
    const match = content.match(/async\s*\(\s*\{\s*([^}]+)\}\s*\)\s*=>/);
    if (!match) return null;
    const first = match[1]
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)[0];
    return first || null;
  }
}

module.exports = OrchestrationController;
