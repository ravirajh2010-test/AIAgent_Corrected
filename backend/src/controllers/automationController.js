/**
 * Automation Controller
 */

const LLMRouter = require('../services/llm/llmRouter');
const HealingHistory = require('../services/healing/healingHistory');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

const FRAMEWORKS_DIR = path.join(__dirname, '../../frameworks');
const healingHistory = new HealingHistory();

class AutomationController {
  constructor() {
    this.llmRouter = new LLMRouter();
    this.jobs = new Map(); // In-memory job tracking
  }

  _loadFrameworkContext(frameworkName) {
    const fwDir = path.join(FRAMEWORKS_DIR, frameworkName);
    if (!fs.existsSync(fwDir)) return null;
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
    const healingLessons = healingHistory.buildPromptContext(frameworkName);
    if (healingLessons) ctx.healingLessons = healingLessons;
    return ctx;
  }

  _stringifyRequirements(requirements, testData, context) {
    const lines = [];
    if (Array.isArray(requirements)) {
      for (const req of requirements) {
        if (typeof req === 'string') lines.push(`- ${req}`);
        else if (req?.text) lines.push(`- ${req.text}`);
      }
    } else if (typeof requirements === 'string') {
      lines.push(requirements);
    }
    if (Array.isArray(testData) && testData.length > 0) {
      lines.push('\nTEST DATA:');
      lines.push(JSON.stringify(testData, null, 2));
    }
    if (context) {
      lines.push('\nCONTEXT:');
      lines.push(String(context));
    }
    return lines.join('\n');
  }

  _extractTestContent(generated) {
    if (typeof generated === 'string') {
      const parsed = this._tryParseJson(generated);
      if (parsed?.testContent) return parsed.testContent;
      return generated.replace(/^```[a-zA-Z]*\s*/m, '').replace(/```\s*$/m, '').trim();
    }
    if (generated?.testContent) return generated.testContent;
    if (generated?.content) return generated.content;
    return '';
  }

  _tryParseJson(value) {
    if (!value || typeof value !== 'string') return null;
    try { return JSON.parse(value); }
    catch {
      const m = value.match(/\{[\s\S]*\}/);
      if (!m) return null;
      try { return JSON.parse(m[0]); } catch { return null; }
    }
  }

  /**
   * Plan automation strategy
   */
  async planAutomation(req, res) {
    const { requirements, testData, businessRules } = req.body;

    if (!requirements || !Array.isArray(requirements)) {
      return res.status(400).json({
        success: false,
        error: 'requirements array is required'
      });
    }

    const jobId = uuidv4();

    try {
      // Store job
      this.jobs.set(jobId, {
        id: jobId,
        type: 'automation_plan',
        status: 'processing',
        startTime: new Date(),
        progress: 0
      });

      const [plan, pagesResult] = await Promise.all([
        this.llmRouter.planAutomation(requirements, testData || [], businessRules || []),
        this.llmRouter.identifyPages(requirements)
      ]);

      // Extract structured pages from LLM response
      const pages = pagesResult.parsed || null;

      this.jobs.set(jobId, {
        ...this.jobs.get(jobId),
        status: 'completed',
        endTime: new Date(),
        progress: 100,
        result: plan
      });

      res.status(200).json({
        success: true,
        data: {
          jobId,
          plan: plan.content,
          pages
        }
      });
    } catch (error) {
      this.jobs.set(jobId, {
        ...this.jobs.get(jobId),
        status: 'failed',
        error: error.message
      });

      res.status(500).json({
        success: false,
        error: error.message,
        jobId
      });
    }
  }

  /**
   * Generate test scripts
   */
  async generateScripts(req, res) {
    const { scriptTypes, requirements, testData, context, model, frameworkName } = req.body;

    if (!scriptTypes || !Array.isArray(scriptTypes)) {
      return res.status(400).json({
        success: false,
        error: 'scriptTypes array is required'
      });
    }

    const jobId = uuidv4();
    const scripts = {};

    try {
      this.jobs.set(jobId, {
        id: jobId,
        type: 'script_generation',
        status: 'processing',
        startTime: new Date(),
        progress: 0
      });

      // When the caller targets the Playwright POM framework, route through the
      // framework-aware generator so imports and fixtures match the actual
      // codebase rather than a generic Playwright template.
      const frameworkContext = frameworkName
        ? this._loadFrameworkContext(frameworkName)
        : null;

      for (const scriptType of scriptTypes) {
        if (scriptType === 'playwright' && frameworkContext) {
          const requirementsText = this._stringifyRequirements(requirements, testData, context);
          const generated = await this.llmRouter.generateFrameworkTest(
            requirementsText,
            frameworkContext,
            'Generated Test'
          );
          scripts[scriptType] = {
            content: this._extractTestContent(generated),
            frameworkAware: true
          };
        } else {
          const script = await this.llmRouter.generateScript(
            scriptType,
            requirements,
            testData || [],
            context || '',
            model || null
          );
          scripts[scriptType] = script;
        }
      }

      this.jobs.set(jobId, {
        ...this.jobs.get(jobId),
        status: 'completed',
        endTime: new Date(),
        progress: 100
      });

      res.status(200).json({
        success: true,
        data: {
          jobId,
          scripts
        }
      });
    } catch (error) {
      this.jobs.set(jobId, {
        ...this.jobs.get(jobId),
        status: 'failed',
        error: error.message
      });

      res.status(500).json({
        success: false,
        error: error.message,
        jobId
      });
    }
  }

  /**
   * Generate script by type
   */
  async generateScriptByType(req, res) {
    const { type } = req.params;
    const { requirements, testData, context } = req.body;

    const jobId = uuidv4();

    try {
      this.jobs.set(jobId, {
        id: jobId,
        type: 'script_generation',
        scriptType: type,
        status: 'processing',
        startTime: new Date()
      });

      const script = await this.llmRouter.generateScript(type, requirements, testData || [], context || '');

      this.jobs.set(jobId, {
        ...this.jobs.get(jobId),
        status: 'completed',
        endTime: new Date()
      });

      res.status(200).json({
        success: true,
        data: {
          jobId,
          scriptType: type,
          script: script.content
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Get job status
   */
  async getJobStatus(req, res) {
    const { jobId } = req.params;

    const job = this.jobs.get(jobId);
    if (!job) {
      return res.status(404).json({
        success: false,
        error: 'Job not found'
      });
    }

    res.status(200).json({
      success: true,
      data: job
    });
  }

  /**
   * Save a generated script to disk
   */
  async saveScript(req, res) {
    const { scriptType, scriptContent, requirementId } = req.body;

    if (!scriptType || !scriptContent) {
      return res.status(400).json({
        success: false,
        error: 'scriptType and scriptContent are required'
      });
    }

    try {
      const fs = require('fs');
      const path = require('path');

      // Create scripts directory if it doesn't exist
      const scriptsDir = path.join(__dirname, '../../uploads/scripts');
      if (!fs.existsSync(scriptsDir)) {
        fs.mkdirSync(scriptsDir, { recursive: true });
      }

      // Generate unique filename
      const scriptId = uuidv4();
      const timestamp = new Date().getTime();
      const filename = `${scriptType}_${timestamp}_${scriptId.slice(0, 8)}.js`;
      const filepath = path.join(scriptsDir, filename);

      // Write script to file
      fs.writeFileSync(filepath, scriptContent, 'utf-8');

      // Save script metadata to scripts.json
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
        scriptType,
        filename,
        scriptPath: filepath,
        requirementId: requirementId || null,
        createdAt: new Date().toISOString()
      };
      scriptsMeta.push(scriptMeta);
      fs.writeFileSync(scriptsMetaFile, JSON.stringify(scriptsMeta, null, 2), 'utf-8');

      // If requirementId provided, link script to requirement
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

      res.status(200).json({
        success: true,
        data: {
          id: scriptId,
          scriptPath: filepath,
          filename,
          scriptType,
          requirementId: requirementId || null
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Generate a page object from an identified page definition and save to framework.
   * Does NOT require a crawl — uses the page info from identifyPages.
   */
  async generatePageFromPlan(req, res) {
    const { page, frameworkName } = req.body;

    if (!page || !page.name) {
      return res.status(400).json({ success: false, error: 'page object with name is required' });
    }

    const fwName = frameworkName || 'POM_Nov25';
    const fwDir = path.join(FRAMEWORKS_DIR, fwName);
    if (!fs.existsSync(fwDir)) {
      return res.status(404).json({ success: false, error: `Framework "${fwName}" not found` });
    }

    try {
      // Read framework context for pattern matching
      const frameworkContext = this._getFrameworkContext(fwDir);

      // Use LLM to generate the page object
      const result = await this.llmRouter.generatePageFromDefinition(page, frameworkContext);

      let parsed = result.parsed;
      if (!parsed && result.content) {
        try {
          const jsonMatch = result.content.match(/\{[\s\S]*\}/);
          if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
        } catch { /* use raw content */ }
      }

      if (!parsed || !parsed.pageContent) {
        return res.status(200).json({
          success: true,
          data: {
            generated: false,
            reason: 'AI could not generate structured page object',
            rawContent: result.content
          }
        });
      }

      // Save the page file to the framework
      const pagesDir = path.join(fwDir, 'pages');
      if (!fs.existsSync(pagesDir)) {
        fs.mkdirSync(pagesDir, { recursive: true });
      }

      // Determine next page number
      const existingPages = fs.readdirSync(pagesDir).filter(f => /^\d{2}-/.test(f));
      const maxNum = existingPages.reduce((max, f) => {
        const num = parseInt(f.split('-')[0], 10);
        return num > max ? num : max;
      }, 0);
      const nextNum = String(maxNum + 1).padStart(2, '0');

      // Build filename: 05-loginPage.ts
      let safePageName = (page.name || 'Page').replace(/[^a-zA-Z0-9_]/g, '');
      // Convert PascalCase to camelCase for filename
      safePageName = safePageName.charAt(0).toLowerCase() + safePageName.slice(1);
      if (!safePageName.endsWith('.ts')) safePageName += '.ts';
      const filename = `${nextNum}-${safePageName}`;
      const filepath = path.join(pagesDir, filename);

      // Write the page file
      let finalContent = parsed.pageContent;
      // Ensure locators import
      if (!finalContent.includes("from './locators'") && !finalContent.includes('from "./locators"')) {
        finalContent = `import { locators } from './locators';\n${finalContent}`;
      }
      fs.writeFileSync(filepath, finalContent, 'utf-8');

      // Update locators.ts if provided
      if (parsed.locators && Object.keys(parsed.locators).length > 0) {
        this._updateLocators(path.join(pagesDir, 'locators.ts'), parsed.locators);
      }

      res.status(200).json({
        success: true,
        data: {
          generated: true,
          filename,
          filepath,
          className: parsed.className || page.name,
          methods: parsed.methods || [],
          locatorsAdded: parsed.locators ? Object.keys(parsed.locators).length : 0
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Read framework context for AI prompt (locators, wrapper, pages, fixtures)
   */
  _getFrameworkContext(fwDir) {
    const context = {};

    const locatorsFile = path.join(fwDir, 'pages', 'locators.ts');
    if (fs.existsSync(locatorsFile)) {
      context.locators = fs.readFileSync(locatorsFile, 'utf-8');
    }

    const wrapperFile = path.join(fwDir, 'utility', 'playwrightWrapper.ts');
    if (fs.existsSync(wrapperFile)) {
      context.wrapper = fs.readFileSync(wrapperFile, 'utf-8');
    }

    const fixturesFile = path.join(fwDir, 'utility', 'customFixtures.ts');
    if (fs.existsSync(fixturesFile)) {
      context.fixtures = fs.readFileSync(fixturesFile, 'utf-8');
    }

    // Read existing page files
    const pagesDir = path.join(fwDir, 'pages');
    context.existingPages = {};
    if (fs.existsSync(pagesDir)) {
      const pageFiles = fs.readdirSync(pagesDir).filter(f => f.endsWith('.ts') && f !== 'locators.ts');
      for (const pf of pageFiles) {
        context.existingPages[pf] = fs.readFileSync(path.join(pagesDir, pf), 'utf-8');
      }
    }

    // Read existing test files
    const testsDir = path.join(fwDir, 'tests');
    context.existingTests = {};
    if (fs.existsSync(testsDir)) {
      const testFiles = fs.readdirSync(testsDir).filter(f => f.endsWith('.ts'));
      for (const tf of testFiles.slice(0, 3)) {
        context.existingTests[tf] = fs.readFileSync(path.join(testsDir, tf), 'utf-8');
      }
    }

    return context;
  }

  /**
   * Update locators.ts with new locators
   */
  _updateLocators(locatorsFilePath, newLocators) {
    let content = '';
    if (fs.existsSync(locatorsFilePath)) {
      content = fs.readFileSync(locatorsFilePath, 'utf-8');
    }

    // Find existing locators object or create one
    const match = content.match(/export\s+const\s+locators\s*=\s*\{([\s\S]*?)\}/);
    if (match) {
      const existingBlock = match[1];
      // Add new locators that don't already exist
      const newEntries = [];
      for (const [key, value] of Object.entries(newLocators)) {
        if (!existingBlock.includes(`"${key}"`)) {
          newEntries.push(`  "${key}": "${value}"`);
        }
      }
      if (newEntries.length > 0) {
        const updatedBlock = existingBlock.trimEnd().replace(/,?\s*$/, ',\n') + newEntries.join(',\n') + '\n';
        content = content.replace(match[0], `export const locators = {${updatedBlock}}`);
      }
    } else {
      // Create new locators file
      const entries = Object.entries(newLocators).map(([k, v]) => `  "${k}": "${v}"`).join(',\n');
      content = `\nexport const locators = {\n${entries}\n}\n`;
    }

    fs.writeFileSync(locatorsFilePath, content, 'utf-8');
  }

  /**
   * List all saved scripts
   */
  async listScripts(req, res) {
    try {
      const fs = require('fs');
      const path = require('path');
      const scriptsMetaFile = path.join(__dirname, '../../data/scripts.json');

      if (!fs.existsSync(scriptsMetaFile)) {
        return res.status(200).json({ success: true, data: [] });
      }

      const scriptsMeta = JSON.parse(fs.readFileSync(scriptsMetaFile, 'utf-8'));
      res.status(200).json({ success: true, data: scriptsMeta });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }
}

module.exports = AutomationController;
