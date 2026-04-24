/**
 * Word Document Parser
 * Parses .docx files into structured format
 */

const mammoth = require('mammoth');
const fs = require('fs');

class WordParser {
  async parse(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    try {
      const result = await mammoth.extractRawText({ path: filePath });
      const htmlResult = await mammoth.convertToHtml({ path: filePath });

      return {
        title: '',
        author: '',
        text: result.value,
        html: htmlResult.value,
        tables: this._extractTables(htmlResult.value),
        messages: result.messages
      };
    } catch (error) {
      throw new Error(`Failed to parse Word document: ${error.message}`);
    }
  }

  /**
   * Extract tables from HTML
   * @private
   */
  _extractTables(html) {
    const tables = [];
    const tableRegex = /<table[^>]*>([\s\S]*?)<\/table>/gi;
    let match;

    while ((match = tableRegex.exec(html)) !== null) {
      const tableHtml = match[1];
      const rows = [];
      const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
      let rowMatch;

      while ((rowMatch = rowRegex.exec(tableHtml)) !== null) {
        const cellRegex = /<t[dh][^>]*>([^<]*)<\/t[dh]>/gi;
        const cells = [];
        let cellMatch;

        while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
          cells.push(cellMatch[1].trim());
        }

        if (cells.length > 0) {
          rows.push(cells);
        }
      }

      if (rows.length > 0) {
        tables.push({ rows });
      }
    }

    return tables;
  }
}

module.exports = WordParser;
