/**
 * PDF Parser
 * Parses .pdf files into structured format
 */

const fs = require('fs');

let pdfjsLib = null;
async function getPdfjs() {
  if (!pdfjsLib) {
    pdfjsLib = await import('pdfjs-dist');
  }
  return pdfjsLib;
}

class PDFParser {
  async parse(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    try {
      const data = fs.readFileSync(filePath);
      const pdfjs = await getPdfjs();
      const pdf = await pdfjs.getDocument({ data }).promise;

      let fullText = '';
      const pages = [];

      for (let i = 1; i <= pdf.numPages; i++) {
        const page = await pdf.getPage(i);
        const textContent = await page.getTextContent();
        const pageText = textContent.items.map(item => item.str).join('');
        fullText += pageText + '\n';
        pages.push({ page: i, text: pageText });
      }

      return {
        title: '',
        author: '',
        text: fullText,
        pages: pages,
        totalPages: pdf.numPages,
        tables: this._extractTables(fullText)
      };
    } catch (error) {
      throw new Error(`Failed to parse PDF: ${error.message}`);
    }
  }

  /**
   * Extract potential tables from text
   * @private
   */
  _extractTables(text) {
    // Simple heuristic: lines with multiple spaced elements
    const lines = text.split('\n');
    const tables = [];
    let currentTable = [];

    lines.forEach(line => {
      const cells = line.split(/\s{2,}/).filter(c => c.trim());
      if (cells.length > 1) {
        currentTable.push(cells);
      } else if (currentTable.length > 0) {
        tables.push({ rows: currentTable });
        currentTable = [];
      }
    });

    return tables;
  }
}

module.exports = PDFParser;
