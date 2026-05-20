/**
 * Resilient Executor Service
 * Executes Playwright scripts with automatic self-healing on locator failures.
 *
 * Loop:
 *   1. Run the script
 *   2. If it fails with a locator error → capture DOM snapshot + screenshot
 *   3. Send failed selector + DOM + screenshot to GPT-4o Vision
 *   4. GPT returns corrected selector
 *   5. Patch the script in memory (and optionally on disk)
 *   6. Re-run (up to maxHealAttempts)
 */

const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');

class ResilientExecutor extends EventEmitter {
  constructor(llmRouter) {
    super();
    this.llm = llmRouter;
    this.screenshotDir = path.join(__dirname, '../../../uploads/screenshots');
    this.maxHealAttempts = 3;
  }

  /**
   * Execute a Playwright script with self-healing
   * @param {string} scriptPath - Path to the .js test script
   * @param {object} config - Execution config
   * @returns {object} Execution results with healing history
   */
  async execute(scriptPath, config = {}) {
    const {
      headless = true,
      timeout = 30000,
      maxRetries = this.maxHealAttempts,
      persistFixes = true,
      viewport = { width: 1280, height: 720 }
    } = config;

    if (!fs.existsSync(scriptPath)) {
      throw new Error(`Script not found: ${scriptPath}`);
    }

    if (!fs.existsSync(this.screenshotDir)) {
      fs.mkdirSync(this.screenshotDir, { recursive: true });
    }

    let scriptContent = fs.readFileSync(scriptPath, 'utf-8');
    const healingHistory = [];
    let attempt = 0;
    let lastResult = null;

    this.emit('event', { type: 'phase', message: `Starting execution: ${path.basename(scriptPath)}`, timestamp: new Date().toISOString() });
    this.emit('event', { type: 'log', level: 'info', message: `Config: headless=${headless}, maxRetries=${maxRetries}, persistFixes=${persistFixes}`, timestamp: new Date().toISOString() });

    while (attempt <= maxRetries) {
      const isRetry = attempt > 0;
      this.emit('event', { type: 'phase', message: isRetry ? `Retry attempt ${attempt}/${maxRetries}...` : 'Running script...', timestamp: new Date().toISOString() });

      const runResult = await this._runScript(scriptContent, {
        headless, timeout, viewport, attempt
      });

      lastResult = runResult;

      // If passed or non-locator error, stop
      if (runResult.status === 'passed' || !this._isLocatorError(runResult)) {
        if (isRetry && runResult.status === 'passed') {
          lastResult.healedSuccessfully = true;
          this.emit('event', { type: 'heal', message: '✅ Self-healing succeeded! Test passed after fix.', timestamp: new Date().toISOString() });
          if (persistFixes) {
            fs.writeFileSync(scriptPath, scriptContent, 'utf-8');
            this.emit('event', { type: 'log', level: 'info', message: 'Fixed script persisted to disk.', timestamp: new Date().toISOString() });
          }
        } else if (runResult.status === 'passed') {
          this.emit('event', { type: 'phase', message: '✅ All tests passed!', timestamp: new Date().toISOString() });
        } else {
          this.emit('event', { type: 'error', message: `Non-healable failure: ${runResult.errors?.[0]?.message?.substring(0, 200) || 'unknown'}`, timestamp: new Date().toISOString() });
        }
        break;
      }

      // Extract the failed locator info from the error
      const failureInfo = this._parseLocatorFailure(runResult);

      if (!failureInfo) {
        this.emit('event', { type: 'error', message: 'Could not parse failed selector from error. Cannot heal.', timestamp: new Date().toISOString() });
        break;
      }

      this.emit('event', { type: 'heal', message: `Locator error detected: "${failureInfo.selector || 'unknown'}" (action: ${failureInfo.action})`, timestamp: new Date().toISOString() });

      attempt++;
      if (attempt > maxRetries) {
        this.emit('event', { type: 'error', message: `Max retries (${maxRetries}) reached. Stopping.`, timestamp: new Date().toISOString() });
        break;
      }

      // Heal: send DOM + screenshot + failed selector to AI
      this.emit('event', { type: 'phase', message: `Sending DOM + screenshot to GPT-4o Vision for healing...`, timestamp: new Date().toISOString() });
      try {
        const healResult = await this._healSelector(
          failureInfo,
          runResult.domSnapshot,
          runResult.screenshot,
          runResult.pageUrl
        );

        if (!healResult.newSelector) {
          this.emit('event', { type: 'error', message: 'AI could not determine a replacement selector.', timestamp: new Date().toISOString() });
          break;
        }

        this.emit('event', { type: 'heal', message: `AI suggested: ${healResult.newSelector} (${healResult.strategy}, ${((healResult.confidence || 0) * 100).toFixed(0)}% confidence)`, timestamp: new Date().toISOString() });

        // Patch the script
        const patchedScript = this._patchScript(
          scriptContent,
          failureInfo.selector,
          healResult.newSelector
        );

        if (patchedScript === scriptContent) {
          this.emit('event', { type: 'error', message: 'Could not patch script — selector not found in source.', timestamp: new Date().toISOString() });
          break;
        }

        this.emit('event', { type: 'log', level: 'info', message: `Script patched: "${failureInfo.selector}" → "${healResult.newSelector}"`, timestamp: new Date().toISOString() });

        healingHistory.push({
          attempt,
          failedSelector: failureInfo.selector,
          newSelector: healResult.newSelector,
          strategy: healResult.strategy,
          confidence: healResult.confidence,
          errorMessage: failureInfo.errorMessage,
          timestamp: new Date().toISOString()
        });

        scriptContent = patchedScript;
      } catch (healError) {
        this.emit('event', { type: 'error', message: `Healing failed: ${healError.message}`, timestamp: new Date().toISOString() });
        healingHistory.push({
          attempt,
          failedSelector: failureInfo.selector,
          error: healError.message,
          timestamp: new Date().toISOString()
        });
        break;
      }
    }

    this.emit('event', { type: 'complete', message: `Execution finished — ${lastResult?.status || 'unknown'}`, timestamp: new Date().toISOString() });

    return {
      ...lastResult,
      healingHistory,
      totalAttempts: attempt + 1,
      wasHealed: healingHistory.length > 0,
      finalScript: scriptContent
    };
  }

  /**
   * Run a Playwright script string and capture DOM/screenshot on failure
   * @private
   */
  async _runScript(scriptContent, config) {
    const { headless, timeout, viewport, attempt } = config;
    let browser = null;

    const result = {
      status: 'pending',
      passed: 0,
      failed: 0,
      errors: [],
      logs: [],
      screenshots: [],
      domSnapshot: null,
      screenshot: null,
      pageUrl: null,
      startTime: new Date()
    };

    try {
      this.emit('event', { type: 'log', level: 'info', message: 'Launching Chromium browser...', timestamp: new Date().toISOString() });
      browser = await chromium.launch({ headless });
      this.emit('event', { type: 'log', level: 'info', message: `Browser launched (headless=${headless}, pid=${browser.process()?.pid || 'N/A'})`, timestamp: new Date().toISOString() });

      const context = await browser.newContext({ viewport });
      this.emit('event', { type: 'log', level: 'info', message: `Browser context created (viewport: ${viewport.width}x${viewport.height})`, timestamp: new Date().toISOString() });

      const page = await context.newPage();
      page.setDefaultTimeout(timeout);
      this.emit('event', { type: 'log', level: 'info', message: `New page opened (timeout: ${timeout}ms)`, timestamp: new Date().toISOString() });

      // Capture console logs and emit live
      page.on('console', msg => {
        const logEntry = {
          level: msg.type(),
          text: msg.text(),
          timestamp: new Date().toISOString()
        };
        result.logs.push(logEntry);
        this.emit('event', { type: 'console', level: logEntry.level, message: logEntry.text, timestamp: logEntry.timestamp });
      });

      // Capture page navigation events
      page.on('framenavigated', frame => {
        if (frame === page.mainFrame()) {
          this.emit('event', { type: 'log', level: 'info', message: `Navigated to: ${frame.url()}`, timestamp: new Date().toISOString() });
        }
      });

      // Capture request/response for network visibility
      page.on('request', request => {
        if (['document', 'xhr', 'fetch'].includes(request.resourceType())) {
          this.emit('event', { type: 'log', level: 'info', message: `→ ${request.method()} ${request.url().substring(0, 120)}`, timestamp: new Date().toISOString() });
        }
      });

      page.on('response', response => {
        if (['document', 'xhr', 'fetch'].includes(response.request().resourceType())) {
          const status = response.status();
          const level = status >= 400 ? 'error' : 'info';
          this.emit('event', { type: 'log', level, message: `← ${status} ${response.url().substring(0, 120)}`, timestamp: new Date().toISOString() });
        }
      });

      // Capture page errors
      page.on('pageerror', error => {
        this.emit('event', { type: 'error', message: `Page error: ${error.message.substring(0, 200)}`, timestamp: new Date().toISOString() });
      });

      // Extract executable JS from script content (strip markdown if present)
      let executableScript = scriptContent;
      if (scriptContent.includes('```')) {
        this.emit('event', { type: 'log', level: 'info', message: 'Detected markdown in script — extracting code blocks...', timestamp: new Date().toISOString() });
        const codeBlocks = [];
        const codeBlockRegex = /```(?:javascript|js|typescript|ts)?\s*\n([\s\S]*?)```/g;
        let match;
        while ((match = codeBlockRegex.exec(scriptContent)) !== null) {
          codeBlocks.push(match[1].trim());
        }
        if (codeBlocks.length > 0) {
          executableScript = codeBlocks.join('\n\n');
          this.emit('event', { type: 'log', level: 'info', message: `Extracted ${codeBlocks.length} code block(s) from markdown`, timestamp: new Date().toISOString() });
        } else {
          this.emit('event', { type: 'error', message: 'No executable code blocks found in markdown content', timestamp: new Date().toISOString() });
        }
      }

      // Filter to only executable Playwright code (skip class definitions, require statements, test.describe blocks)
      // Look for inline-runnable code: goto, click, fill, waitFor, expect, etc.
      const lines = executableScript.split('\n');
      const filteredLines = lines.filter(line => {
        const trimmed = line.trim();
        // Skip require/import, module.exports, test.describe wrappers, test() wrappers
        if (trimmed.startsWith('const {') && trimmed.includes('require(')) return false;
        if (trimmed.startsWith('const ') && trimmed.includes(' = require(')) return false;
        if (trimmed.startsWith('import ')) return false;
        if (trimmed.startsWith('module.exports')) return false;
        if (trimmed.startsWith('test.describe(') || trimmed.startsWith('test(')) return false;
        if (trimmed === '});') return false;
        return true;
      });
      executableScript = filteredLines.join('\n');

      this.emit('event', { type: 'log', level: 'info', message: `Script size: ${executableScript.length} chars, ${filteredLines.length} lines`, timestamp: new Date().toISOString() });

      // Wrap the script to catch locator errors with page context
      let wrappedFn;
      try {
        wrappedFn = new Function('page', 'context', `
          return (async () => {
            ${executableScript}
          })();
        `);
      } catch (syntaxErr) {
        this.emit('event', { type: 'error', message: `Script syntax error: ${syntaxErr.message.substring(0, 200)}`, timestamp: new Date().toISOString() });
        throw syntaxErr;
      }

      this.emit('event', { type: 'phase', message: 'Executing Playwright script...', timestamp: new Date().toISOString() });
      const execStart = Date.now();
      await wrappedFn(page, context);
      const elapsed = Date.now() - execStart;

      result.status = 'passed';
      result.passed = 1;
      this.emit('event', { type: 'done', message: `Script passed (${elapsed}ms)`, timestamp: new Date().toISOString() });
    } catch (error) {
      result.status = 'failed';
      result.failed = 1;
      result.errors.push({
        message: error.message,
        stack: error.stack,
        name: error.name,
        timestamp: new Date().toISOString()
      });
      this.emit('event', { type: 'error', message: `Script failed: ${error.message.substring(0, 300)}`, timestamp: new Date().toISOString() });

      // On failure: capture the current page state for healing
      try {
        const pages = browser?.contexts()?.[0]?.pages() || [];
        const page = pages[pages.length - 1];

        if (page) {
          result.pageUrl = page.url();

          // Capture DOM snapshot — focused on interactive elements
          result.domSnapshot = await page.evaluate(() => {
            const elements = document.querySelectorAll(
              'a, button, input, select, textarea, [role], [data-testid], [aria-label], [onclick]'
            );
            const snapshot = Array.from(elements).map(el => {
              const rect = el.getBoundingClientRect();
              return {
                tag: el.tagName.toLowerCase(),
                id: el.id || null,
                name: el.name || null,
                type: el.type || null,
                className: (el.className || '').toString().substring(0, 100),
                text: (el.textContent || '').trim().substring(0, 80),
                placeholder: el.placeholder || null,
                ariaLabel: el.getAttribute('aria-label'),
                role: el.getAttribute('role'),
                dataTestId: el.getAttribute('data-testid'),
                href: el.href || null,
                visible: rect.width > 0 && rect.height > 0,
                outerHtml: el.outerHTML.substring(0, 250)
              };
            });
            return {
              title: document.title,
              url: window.location.href,
              bodyText: document.body?.innerText?.substring(0, 2000),
              elements: snapshot.filter(e => e.visible)
            };
          }).catch(() => null);

          // Capture screenshot
          const screenshotBuffer = await page.screenshot({ fullPage: true });
          const filename = `heal_attempt_${attempt}_${Date.now()}.png`;
          const filepath = path.join(this.screenshotDir, filename);
          fs.writeFileSync(filepath, screenshotBuffer);

          result.screenshot = {
            path: filepath,
            filename,
            base64: screenshotBuffer.toString('base64'),
            mimeType: 'image/png'
          };
        }
      } catch (captureError) {
        // Couldn't capture page state — healing won't work but execution result still valid
        result.logs.push({
          level: 'warning',
          text: `Could not capture page state for healing: ${captureError.message}`,
          timestamp: new Date().toISOString()
        });
      }
    } finally {
      try { await browser?.close(); } catch {}
    }

    result.endTime = new Date();
    result.duration = result.endTime - result.startTime;
    return result;
  }

  /**
   * Check if the failure is a locator/selector error (healable)
   * @private
   */
  _isLocatorError(result) {
    if (!result.errors?.length) return false;

    const locatorPatterns = [
      /waiting for locator/i,
      /locator\.click/i,
      /locator\.fill/i,
      /locator\.type/i,
      /locator\.check/i,
      /locator\.selectOption/i,
      /locator\.waitFor/i,
      /page\.click/i,
      /page\.fill/i,
      /page\.type/i,
      /page\.waitForSelector/i,
      /element not found/i,
      /no element matches/i,
      /timeout.*waiting/i,
      /strict mode violation/i,
      /resolved to \d+ elements/i,
      /Target closed/i,
      /selector.*did not match/i
    ];

    return result.errors.some(err =>
      locatorPatterns.some(pattern => pattern.test(err.message))
    );
  }

  /**
   * Parse the failed selector from the error message
   * @private
   */
  _parseLocatorFailure(result) {
    const error = result.errors[0];
    if (!error) return null;

    const msg = error.message || '';

    // Try to extract selector from common Playwright error formats
    const patterns = [
      // locator('selector') patterns
      /locator\(['"](.+?)['"]\)/,
      // page.click('selector')
      /page\.\w+\(['"](.+?)['"]\)/,
      // waiting for locator('selector')
      /waiting for locator\(['"](.+?)['"]\)/,
      // selector="value"
      /selector[=:]\s*['"](.+?)['"]/,
      // getByRole('role', { name: 'text' })
      /getByRole\(['"](\w+)['"],?\s*\{[^}]*name:\s*['"](.+?)['"]/,
      // getByText('text')
      /getByText\(['"](.+?)['"]\)/,
      // getByTestId('id')
      /getByTestId\(['"](.+?)['"]\)/,
      // getByLabel('label')
      /getByLabel\(['"](.+?)['"]\)/,
      // getByPlaceholder('text')
      /getByPlaceholder\(['"](.+?)['"]\)/
    ];

    for (const pattern of patterns) {
      const match = msg.match(pattern);
      if (match) {
        // For getByRole, reconstruct the full locator
        if (pattern.source.includes('getByRole') && match[2]) {
          return {
            selector: `getByRole('${match[1]}', { name: '${match[2]}' })`,
            selectorType: 'role',
            errorMessage: msg,
            action: this._extractAction(msg)
          };
        }
        return {
          selector: match[1],
          selectorType: this._guessSelectorType(match[1]),
          errorMessage: msg,
          action: this._extractAction(msg)
        };
      }
    }

    // Fallback: couldn't parse a specific selector
    return {
      selector: null,
      selectorType: 'unknown',
      errorMessage: msg,
      action: this._extractAction(msg)
    };
  }

  /**
   * Extract the action being performed (click, fill, etc.)
   * @private
   */
  _extractAction(errorMsg) {
    const actionMatch = errorMsg.match(/locator\.(click|fill|type|check|selectOption|waitFor|press|hover)/i)
      || errorMsg.match(/page\.(click|fill|type|check|selectOption|waitForSelector)/i);
    return actionMatch ? actionMatch[1] : 'interact';
  }

  _guessSelectorType(selector) {
    if (!selector) return 'unknown';
    if (selector.startsWith('//') || selector.startsWith('(')) return 'xpath';
    if (selector.startsWith('text=') || selector.startsWith('"')) return 'text';
    if (selector.includes('data-testid')) return 'testId';
    if (selector.includes('[role=')) return 'role';
    return 'css';
  }

  /**
   * Use Azure OpenAI to find the correct selector from DOM + screenshot
   * @private
   */
  async _healSelector(failureInfo, domSnapshot, screenshot, pageUrl) {
    // Heuristic fallback when no LLM configured
    if (!this.llm._hasOpenAI()) {
      return this._heuristicHealSelector(failureInfo, domSnapshot);
    }

    const domContext = domSnapshot
      ? JSON.stringify(domSnapshot.elements?.slice(0, 60), null, 2)
      : 'No DOM snapshot available';

    const prompt = `
A Playwright test script failed with this error:
"${failureInfo.errorMessage}"

The failed selector was: ${failureInfo.selector || 'Could not extract — see error above'}
The action attempted was: ${failureInfo.action}
Page URL: ${pageUrl || 'unknown'}

CURRENT PAGE DOM ELEMENTS:
${domContext}

INSTRUCTIONS:
Look at the screenshot and DOM to find the CORRECT Playwright locator for the element the test was trying to ${failureInfo.action}.

Consider these strategies in priority order:
1. page.getByTestId('...') — if data-testid exists
2. page.getByRole('...', { name: '...' }) — if the element has a clear role + accessible name  
3. page.getByLabel('...') — for form inputs with labels
4. page.getByPlaceholder('...') — for inputs with placeholder
5. page.getByText('...') — for buttons/links with visible text
6. page.locator('[data-testid="..."]') — CSS attribute selector
7. page.locator('css selector') — last resort CSS

RESPOND IN THIS EXACT JSON:
{
  "newSelector": "the full Playwright locator expression (e.g. page.getByRole('button', { name: 'Submit' }))",
  "strategy": "testId|role|label|placeholder|text|css|xpath",
  "confidence": 0.95,
  "reasoning": "why this selector was chosen",
  "alternativeSelectors": ["backup1", "backup2"]
}`;

    const messages = [
      {
        role: 'system',
        content: 'You are an expert Playwright test engineer who fixes broken selectors. You look at page screenshots and DOM to determine the correct locator. Return ONLY valid JSON.'
      },
      {
        role: 'user',
        content: screenshot?.base64
          ? [
              {
                type: 'image_url',
                image_url: {
                  url: require('../../utils/screenshotForVision').screenshotToDataUrl(screenshot) ||
                    `data:image/png;base64,${screenshot.base64}`,
                  detail: 'high'
                }
              },
              { type: 'text', text: prompt }
            ]
          : prompt
      }
    ];

    const response = await this.llm._callVision(
      this.llm.models.planning,
      'HEAL BROKEN SELECTOR',
      messages,
      2000
    );

    if (response.parsed) {
      return response.parsed;
    }

    // Try to extract from raw content
    try {
      const jsonMatch = response.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        return JSON.parse(jsonMatch[0]);
      }
    } catch {}

    throw new Error('AI could not determine a replacement selector');
  }

  /**
   * Heuristic selector healing from DOM snapshot (no AI needed)
   * @private
   */
  _heuristicHealSelector(failureInfo, domSnapshot) {
    const elements = domSnapshot?.elements || [];
    const failedSelector = failureInfo.selector || '';
    const action = failureInfo.action || '';

    // Try to find the target element in DOM by matching text, role, or attributes
    // Extract text/name clue from the failed selector
    const textMatch = failedSelector.match(/name:\s*['"](.+?)['"]/i) ||
                      failedSelector.match(/text=['"](.+?)['"]/i) ||
                      failedSelector.match(/getByText\(['"](.+?)['"]\)/i) ||
                      failedSelector.match(/getByLabel\(['"](.+?)['"]\)/i) ||
                      failedSelector.match(/getByPlaceholder\(['"](.+?)['"]\)/i);

    const searchText = textMatch ? textMatch[1].toLowerCase() : '';

    // Also extract role if present
    const roleMatch = failedSelector.match(/getByRole\(['"](\w+)['"]/);
    const searchRole = roleMatch ? roleMatch[1].toLowerCase() : '';

    // Score each DOM element for similarity
    const candidates = elements.map(el => {
      let score = 0;
      const elText = (el.text || '').toLowerCase();
      const elLabel = (el.ariaLabel || '').toLowerCase();
      const elPlaceholder = (el.placeholder || '').toLowerCase();
      const elRole = (el.role || '').toLowerCase();

      if (searchText) {
        if (elText.includes(searchText) || elLabel.includes(searchText)) score += 5;
        else if (elPlaceholder.includes(searchText)) score += 4;
        else if (elText && searchText.includes(elText)) score += 3;
      }
      if (searchRole && elRole === searchRole) score += 3;

      // Action-based scoring
      if (action === 'fill' && (el.tag === 'INPUT' || el.tag === 'TEXTAREA' || el.tag === 'SELECT')) score += 2;
      if (action === 'click' && (el.tag === 'BUTTON' || el.tag === 'A' || el.type === 'submit')) score += 2;

      // Visibility bonus
      if (el.visible) score += 1;

      return { el, score };
    }).filter(c => c.score > 0).sort((a, b) => b.score - a.score);

    if (candidates.length === 0) {
      throw new Error('Heuristic healing: no matching element found in DOM snapshot');
    }

    const best = candidates[0].el;
    let newSelector, strategy;

    if (best.dataTestId) { newSelector = `page.getByTestId('${best.dataTestId}')`; strategy = 'testId'; }
    else if (best.role && best.ariaLabel) { newSelector = `page.getByRole('${best.role}', { name: '${best.ariaLabel}' })`; strategy = 'role'; }
    else if (best.ariaLabel) { newSelector = `page.getByLabel('${best.ariaLabel}')`; strategy = 'label'; }
    else if (best.placeholder) { newSelector = `page.getByPlaceholder('${best.placeholder}')`; strategy = 'placeholder'; }
    else if (best.text && (best.tag === 'BUTTON' || best.tag === 'A')) { newSelector = `page.getByRole('${best.tag === 'A' ? 'link' : 'button'}', { name: '${best.text.slice(0, 40)}' })`; strategy = 'text'; }
    else if (best.id) { newSelector = `page.locator('#${best.id}')`; strategy = 'css'; }
    else if (best.name) { newSelector = `page.locator('[name="${best.name}"]')`; strategy = 'css'; }
    else { throw new Error('Heuristic healing: could not build a reliable selector'); }

    const alternatives = candidates.slice(1, 4).map(c => {
      if (c.el.dataTestId) return `page.getByTestId('${c.el.dataTestId}')`;
      if (c.el.id) return `page.locator('#${c.el.id}')`;
      if (c.el.text) return `page.getByText('${c.el.text.slice(0, 40)}')`;
      return null;
    }).filter(Boolean);

    return {
      newSelector,
      strategy,
      confidence: Math.min(candidates[0].score / 10, 0.85),
      reasoning: `Heuristic match on ${strategy} (no LLM). Matched element: ${best.text || best.ariaLabel || best.tag}`,
      alternativeSelectors: alternatives
    };
  }

  /**
   * Patch the script: replace the failed selector with the new one
   * @private
   */
  _patchScript(scriptContent, oldSelector, newSelector) {
    if (!oldSelector || !newSelector) return scriptContent;

    // Normalize: if AI returns "page.getByRole(...)", extract just the method call
    // The script might have: await page.getByRole(...).click()
    // The new selector might be: page.getByRole('button', { name: 'Login' })

    // Strategy 1: Direct string replace of the old selector
    if (scriptContent.includes(oldSelector)) {
      return scriptContent.replace(
        new RegExp(this._escapeRegex(oldSelector), 'g'),
        newSelector
      );
    }

    // Strategy 2: The old selector might be inside locator('...')
    // Replace locator('oldSelector') → newSelector (which might be getByRole etc.)
    const locatorPattern = new RegExp(
      `(page\\.)locator\\(['"]${this._escapeRegex(oldSelector)}['"]\\)`,
      'g'
    );
    if (locatorPattern.test(scriptContent)) {
      // If new selector is a page.getBy* style, strip the "page." prefix
      const replacement = newSelector.startsWith('page.')
        ? newSelector.replace('page.', '$1')
        : `$1locator('${newSelector}')`;
      return scriptContent.replace(locatorPattern, replacement);
    }

    // Strategy 3: Quoted string within any method call
    const quotedPattern = new RegExp(
      `(['"])${this._escapeRegex(oldSelector)}\\1`,
      'g'
    );
    if (quotedPattern.test(scriptContent)) {
      return scriptContent.replace(quotedPattern, `'${newSelector}'`);
    }

    return scriptContent; // No match found
  }

  _escapeRegex(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}

module.exports = ResilientExecutor;
