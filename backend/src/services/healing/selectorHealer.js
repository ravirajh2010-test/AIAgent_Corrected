/**
 * Self-Healing Service
 * Detects failed selectors and suggests updated locators using DOM analysis
 */

class SelfHealingService {
  constructor() {
    this.selectorStrategies = [
      'css',
      'xpath',
      'text',
      'role',
      'testId'
    ];
  }

  /**
   * Analyze failed locator and suggest alternatives
   */
  async suggestAlternativeLocators(failedSelector, domSnapshot, elementDescription) {
    const alternatives = [];

    try {
      // Parse the failed selector type
      const selectorType = this._determineSelectorType(failedSelector);

      // Generate alternative strategies
      alternatives.push(
        ...this._generateCSSelectors(domSnapshot, elementDescription),
        ...this._generateXPathSelectors(domSnapshot, elementDescription),
        ...this._generateRoleSelectors(domSnapshot, elementDescription),
        ...this._generateTextSelectors(domSnapshot, elementDescription)
      );

      // Score and rank alternatives
      const ranked = this._rankSelectors(alternatives, domSnapshot, elementDescription);

      return {
        originalSelector: failedSelector,
        originalType: selectorType,
        alternatives: ranked.slice(0, 5), // Return top 5
        recommendations: this._generateRecommendations(failedSelector, ranked),
        timestamp: new Date().toISOString()
      };
    } catch (error) {
      throw new Error(`Self-healing failed: ${error.message}`);
    }
  }

  /**
   * Determine selector type
   * @private
   */
  _determineSelectorType(selector) {
    if (selector.startsWith('//') || selector.startsWith('(')) return 'xpath';
    if (selector.startsWith('[')) return 'attribute';
    if (selector.includes('>>>')) return 'pierce';
    return 'css';
  }

  /**
   * Generate CSS selectors
   * @private
   */
  _generateCSSelectors(dom, description) {
    const selectors = [];

    // Try various CSS patterns
    const patterns = [
      `[data-testid="${this._extractAttribute(description, 'testid')}"]`,
      `[aria-label="${this._extractAttribute(description, 'label')}"]`,
      `button:has-text("${this._extractAttribute(description, 'text')}")`,
      `.${this._extractAttribute(description, 'class')}`,
      `#${this._extractAttribute(description, 'id')}`
    ];

    patterns.forEach(pattern => {
      if (!pattern.includes('undefined')) {
        selectors.push({
          strategy: 'css',
          selector: pattern,
          confidence: 0.7,
          reason: 'Generated from element attributes'
        });
      }
    });

    return selectors;
  }

  /**
   * Generate XPath selectors
   * @private
   */
  _generateXPathSelectors(dom, description) {
    const selectors = [];

    const xpaths = [
      `//*[@data-testid="${this._extractAttribute(description, 'testid')}"]`,
      `//*[contains(@aria-label, "${this._extractAttribute(description, 'label')}")]`,
      `//*[contains(text(), "${this._extractAttribute(description, 'text')}")]`,
      `//button[contains(text(), "${this._extractAttribute(description, 'text')}")]`,
      `//input[@name="${this._extractAttribute(description, 'name')}"]`
    ];

    xpaths.forEach(xpath => {
      if (!xpath.includes('undefined')) {
        selectors.push({
          strategy: 'xpath',
          selector: xpath,
          confidence: 0.65,
          reason: 'Generated XPath pattern'
        });
      }
    });

    return selectors;
  }

  /**
   * Generate role-based selectors
   * @private
   */
  _generateRoleSelectors(dom, description) {
    const selectors = [];

    const rolePatterns = [
      { selector: `[role="button"]`, confidence: 0.6 },
      { selector: `[role="link"]`, confidence: 0.6 },
      { selector: `[role="textbox"]`, confidence: 0.6 },
      { selector: `[role="combobox"]`, confidence: 0.6 }
    ];

    rolePatterns.forEach(pattern => {
      selectors.push({
        strategy: 'role',
        ...pattern,
        reason: 'Generated from ARIA role'
      });
    });

    return selectors;
  }

  /**
   * Generate text-based selectors
   * @private
   */
  _generateTextSelectors(dom, description) {
    const selectors = [];
    const text = this._extractAttribute(description, 'text');

    if (text) {
      selectors.push({
        strategy: 'text',
        selector: text,
        confidence: 0.8,
        reason: 'Text content match'
      });
    }

    return selectors;
  }

  /**
   * Extract attribute from description
   * @private
   */
  _extractAttribute(description, attr) {
    const regex = new RegExp(`${attr}[=:]\\s*"?([^"\\s]+)"?`, 'i');
    const match = description.match(regex);
    return match ? match[1] : '';
  }

  /**
   * Rank selectors by confidence
   * @private
   */
  _rankSelectors(selectors, dom, description) {
    return selectors
      .sort((a, b) => b.confidence - a.confidence)
      .filter((s, i) => i < 10); // Keep top 10
  }

  /**
   * Generate recommendations
   * @private
   */
  _generateRecommendations(originalSelector, alternatives) {
    return [
      'Consider using data-testid attributes for stable selectors',
      'Avoid brittle XPath patterns with complex hierarchies',
      'Use ARIA roles when available for accessibility',
      'Leverage text content for button/link identification',
      `Recommended selector: ${alternatives[0]?.selector || 'N/A'}`
    ];
  }
}

module.exports = SelfHealingService;
