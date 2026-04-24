/**
 * Document Parser Service
 * Unified interface for parsing Excel, Word, and PDF documents
 * Outputs structured JSON with requirements, test data, and business rules
 */

const ExcelParser = require('./excelParser');
const WordParser = require('./wordParser');
const PDFParser = require('./pdfParser');

class DocumentParserService {
  constructor() {
    this.parsers = {
      xlsx: new ExcelParser(),
      xls: new ExcelParser(),
      docx: new WordParser(),
      pdf: new PDFParser()
    };
  }

  /**
   * Parse document and return structured output
   * @param {string} filePath - Path to the document
   * @param {string} fileType - File type (xlsx, docx, pdf)
   * @returns {Promise<Object>} Structured document data
   */
  async parseDocument(filePath, fileType) {
    const parser = this.parsers[fileType.toLowerCase()];
    if (!parser) {
      throw new Error(`Unsupported file type: ${fileType}`);
    }

    try {
      const rawContent = await parser.parse(filePath);
      return this._structureOutput(rawContent, fileType);
    } catch (error) {
      throw new Error(`Failed to parse document: ${error.message}`);
    }
  }

  /**
   * Structure parsed content into standardized JSON format
   * @private
   */
  _structureOutput(content, fileType) {
    return {
      fileType,
      metadata: {
        parsedAt: new Date().toISOString(),
        title: content.title || 'Untitled',
        author: content.author || 'Unknown'
      },
      requirements: this._extractRequirements(content),
      testData: this._extractTestData(content),
      businessRules: this._extractBusinessRules(content),
      acceptanceCriteria: this._extractAcceptanceCriteria(content),
      scenarios: this._extractScenarios(content),
      raWContent: content // Keep raw for LLM processing
    };
  }

  /**
   * Extract requirements/features from content
   * @private
   */
  _extractRequirements(content) {
    const requirements = [];

    // Look for requirement patterns
    const reqPatterns = [
      /requirement[s]?:?\s*([^\n]+)/gi,
      /feature[s]?:?\s*([^\n]+)/gi,
      /functional requirement[s]?:?\s*([^\n]+)/gi
    ];

    reqPatterns.forEach(pattern => {
      const matches = content.text?.matchAll(pattern) || [];
      for (const match of matches) {
        requirements.push({
          id: `REQ-${requirements.length + 1}`,
          text: match[1].trim(),
          type: 'functional'
        });
      }
    });

    return requirements;
  }

  /**
   * Extract test data from content
   * @private
   */
  _extractTestData(content) {
    const testData = [];

    if (content.tables && content.tables.length > 0) {
      // First table might be test data
      const firstTable = content.tables[0];
      if (firstTable.rows.length > 1) {
        const headers = firstTable.rows[0];
        for (let i = 1; i < firstTable.rows.length; i++) {
          const row = firstTable.rows[i];
          const rowData = {};
          headers.forEach((header, idx) => {
            rowData[header] = row[idx];
          });
          testData.push(rowData);
        }
      }
    }

    return testData;
  }

  /**
   * Extract business rules from content
   * @private
   */
  _extractBusinessRules(content) {
    const rules = [];
    const rulePatterns = [
      /rule[s]?:?\s*([^\n]+)/gi,
      /business rule[s]?:?\s*([^\n]+)/gi,
      /constraint[s]?:?\s*([^\n]+)/gi
    ];

    rulePatterns.forEach(pattern => {
      const matches = content.text?.matchAll(pattern) || [];
      for (const match of matches) {
        rules.push({
          id: `BR-${rules.length + 1}`,
          description: match[1].trim()
        });
      }
    });

    return rules;
  }

  /**
   * Extract acceptance criteria
   * @private
   */
  _extractAcceptanceCriteria(content) {
    const criteria = [];
    const criPattern = /acceptance criteria:?\s*([\s\S]+?)(?=\n\n|$)/gi;
    const matches = content.text?.matchAll(criPattern) || [];

    for (const match of matches) {
      const lines = match[1].split('\n').filter(l => l.trim());
      lines.forEach((line, idx) => {
        criteria.push({
          id: `AC-${criteria.length + 1}`,
          criterion: line.trim(),
          priority: 'must-have'
        });
      });
    }

    return criteria;
  }

  /**
   * Extract test scenarios (Given-When-Then)
   * @private
   */
  _extractScenarios(content) {
    const scenarios = [];
    const scenarioPattern = /(?:scenario|given)\s*:?\s*([\s\S]+?)(?=(?:scenario|given)|$)/gi;
    const matches = content.text?.matchAll(scenarioPattern) || [];

    for (const match of matches) {
      const scenarioText = match[1];
      const given = this._extractBDD(scenarioText, 'given') || '';
      const when = this._extractBDD(scenarioText, 'when') || '';
      const then = this._extractBDD(scenarioText, 'then') || '';

      if (given || when || then) {
        scenarios.push({
          id: `SC-${scenarios.length + 1}`,
          given,
          when,
          then,
          type: 'bdd'
        });
      }
    }

    return scenarios;
  }

  /**
   * Extract BDD components
   * @private
   */
  _extractBDD(text, keyword) {
    const pattern = new RegExp(`${keyword}\\s*:?\\s*([^\\n]+)`, 'i');
    const match = text.match(pattern);
    return match ? match[1].trim() : '';
  }
}

module.exports = DocumentParserService;
