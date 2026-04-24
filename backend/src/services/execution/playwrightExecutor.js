/**
 * Playwright Executor Service
 * Executes Playwright test scripts
 */

const { chromium, firefox, webkit } = require('playwright');
const fs = require('fs');
const path = require('path');

class PlaywrightExecutor {
  constructor() {
    this.browser = null;
    this.context = null;
  }

  /**
   * Execute Playwright script
   */
  async executeScript(scriptPath, config = {}) {
    const {
      browserType = 'chromium',
      headless = true,
      screenshotOnFailure = true,
      timeout = 30000
    } = config;

    if (!fs.existsSync(scriptPath)) {
      throw new Error(`Script not found: ${scriptPath}`);
    }

    const results = {
      status: 'pending',
      passed: 0,
      failed: 0,
      skipped: 0,
      errors: [],
      screenshots: [],
      logs: [],
      startTime: new Date(),
      endTime: null,
      duration: 0
    };

    try {
      // Launch browser
      const launcher = this._getBrowserLauncher(browserType);
      this.browser = await launcher.launch({ headless });
      this.context = await this.browser.newContext({
        recordVideo: { dir: './recordings' }
      });

      // Create page
      const page = await this.context.newPage();
      page.setDefaultTimeout(timeout);

      // Inject test logger
      page.on('console', msg => {
        results.logs.push({
          level: msg.type(),
          text: msg.text(),
          timestamp: new Date().toISOString()
        });
      });

      // Execute script
      const script = fs.readFileSync(scriptPath, 'utf-8');
      const testRunner = new Function('page', 'results', script);
      await testRunner(page, results);

      results.status = results.failed > 0 ? 'failed' : 'passed';
      results.endTime = new Date();
      results.duration = results.endTime - results.startTime;

      return results;
    } catch (error) {
      results.status = 'error';
      results.errors.push({
        message: error.message,
        stack: error.stack,
        timestamp: new Date().toISOString()
      });

      if (screenshotOnFailure) {
        try {
          const screenshotPath = path.join('./screenshots', `failure-${Date.now()}.png`);
          await this.context?.pages()[0]?.screenshot({ path: screenshotPath });
          results.screenshots.push(screenshotPath);
        } catch (screenshotError) {
          console.error('Failed to take screenshot:', screenshotError.message);
        }
      }

      results.endTime = new Date();
      results.duration = results.endTime - results.startTime;

      return results;
    } finally {
      await this.cleanup();
    }
  }

  /**
   * Get browser launcher
   * @private
   */
  _getBrowserLauncher(type) {
    const launchers = {
      chromium,
      firefox,
      webkit
    };
    return launchers[type] || chromium;
  }

  /**
   * Cleanup resources
   */
  async cleanup() {
    try {
      await this.context?.close();
      await this.browser?.close();
    } catch (error) {
      console.error('Cleanup error:', error.message);
    }
  }
}

module.exports = PlaywrightExecutor;
