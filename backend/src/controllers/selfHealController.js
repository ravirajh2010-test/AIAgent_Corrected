/**
 * Self-Healing Controller
 */

const SelfHealingService = require('../services/healing/selectorHealer');
const { v4: uuidv4 } = require('uuid');

class SelfHealController {
  constructor() {
    this.healer = new SelfHealingService();
    this.healingJobs = new Map();
  }

  /**
   * Suggest alternative locators
   */
  async suggestLocators(req, res) {
    const { failedSelector, domSnapshot, elementDescription } = req.body;

    if (!failedSelector || !domSnapshot) {
      return res.status(400).json({
        success: false,
        error: 'failedSelector and domSnapshot are required'
      });
    }

    const jobId = uuidv4();

    try {
      const suggestions = await this.healer.suggestAlternativeLocators(
        failedSelector,
        domSnapshot,
        elementDescription || ''
      );

      this.healingJobs.set(jobId, {
        id: jobId,
        type: 'locator_suggestion',
        status: 'completed',
        result: suggestions,
        timestamp: new Date()
      });

      res.status(200).json({
        success: true,
        data: {
          jobId,
          ...suggestions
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
   * Analyze failure using self-healing service
   */
  async analyzeFailure(req, res) {
    const { failureLog, screenshot, domSnapshot } = req.body;

    if (!failureLog) {
      return res.status(400).json({
        success: false,
        error: 'failureLog is required'
      });
    }

    const jobId = uuidv4();

    try {
      // Extract selector from failure log
      const selectorMatch = failureLog.match(/selector[:\s]+["']?([^"'\n]+)/i);
      const failedSelector = selectorMatch ? selectorMatch[1].trim() : '';

      // Categorize the failure
      const failureType = this._categorizeFailure(failureLog);

      // If we have a selector and DOM, run self-healing
      let locatorSuggestions = [];
      if (failedSelector && domSnapshot) {
        const healResult = await this.healer.suggestAlternativeLocators(
          failedSelector, domSnapshot, failureLog
        );
        locatorSuggestions = healResult.alternatives || [];
      }

      const analysis = {
        failureType: failureType.type,
        severity: failureType.severity,
        rootCause: failureType.rootCause,
        failedSelector,
        locatorSuggestions,
        recommendations: [
          ...failureType.suggestions,
          ...(locatorSuggestions.length > 0
            ? [`Try alternative selector: ${locatorSuggestions[0]?.selector}`]
            : [])
        ]
      };

      this.healingJobs.set(jobId, {
        id: jobId,
        type: 'failure_analysis',
        status: 'completed',
        result: analysis,
        timestamp: new Date()
      });

      res.status(200).json({
        success: true,
        data: { jobId, analysis }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Apply selector fix to script file
   */
  async applyFix(req, res) {
    const { scriptPath, originalSelector, newSelector } = req.body;

    if (!scriptPath || !originalSelector || !newSelector) {
      return res.status(400).json({
        success: false,
        error: 'scriptPath, originalSelector, and newSelector are required'
      });
    }

    const jobId = uuidv4();
    const fs = require('fs');

    try {
      if (!fs.existsSync(scriptPath)) {
        return res.status(404).json({
          success: false,
          error: 'Script file not found'
        });
      }

      const content = fs.readFileSync(scriptPath, 'utf-8');
      const occurrences = (content.match(new RegExp(this._escapeRegExp(originalSelector), 'g')) || []).length;

      if (occurrences === 0) {
        return res.status(400).json({
          success: false,
          error: 'Original selector not found in script'
        });
      }

      const updatedContent = content.replaceAll(originalSelector, newSelector);
      fs.writeFileSync(scriptPath, updatedContent, 'utf-8');

      this.healingJobs.set(jobId, {
        id: jobId,
        type: 'apply_fix',
        status: 'completed',
        timestamp: new Date()
      });

      res.status(200).json({
        success: true,
        data: {
          jobId,
          applied: true,
          message: 'Selector updated in script file',
          changes: {
            from: originalSelector,
            to: newSelector,
            occurrences
          }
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
   * Categorize failure type from log
   * @private
   */
  _categorizeFailure(log) {
    if (log.match(/timeout|timed out/i)) {
      return { type: 'Timeout', severity: 'medium', rootCause: 'Element not available within timeout', suggestions: ['Increase timeout', 'Add explicit wait', 'Check if element is lazy-loaded'] };
    }
    if (log.match(/not found|no element|selector/i)) {
      return { type: 'Locator Not Found', severity: 'high', rootCause: 'Element selector changed due to DOM update', suggestions: ['Update selector to data-testid', 'Use ARIA role selector', 'Try parent element + traversal'] };
    }
    if (log.match(/assertion|expect|toBe|toEqual/i)) {
      return { type: 'Assertion Failure', severity: 'high', rootCause: 'Expected value does not match actual', suggestions: ['Verify test data', 'Check for async state changes', 'Review business logic'] };
    }
    if (log.match(/network|ECONNREFUSED|fetch/i)) {
      return { type: 'Network Error', severity: 'critical', rootCause: 'Backend service unreachable or errored', suggestions: ['Check backend health', 'Verify API endpoints', 'Check CORS configuration'] };
    }
    return { type: 'Unknown', severity: 'medium', rootCause: 'Unclassified failure', suggestions: ['Review full stack trace', 'Add more logging', 'Run in headed mode for debugging'] };
  }

  /**
   * Escape special regex characters
   * @private
   */
  _escapeRegExp(string) {
    return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
}

module.exports = SelfHealController;
