/**
 * Excel Parser
 * Parses .xlsx and .xls files into structured format
 */

const XLSX = require('xlsx');
const fs = require('fs');

class ExcelParser {
  async parse(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found: ${filePath}`);
    }

    try {
      const workbook = XLSX.readFile(filePath);
      const content = {
        title: '',
        author: '',
        text: '',
        tables: [],
        sheets: {}
      };

      // Parse each sheet
      workbook.SheetNames.forEach((sheetName, index) => {
        const sheet = workbook.Sheets[sheetName];
        const data = XLSX.utils.sheet_to_json(sheet);
        const rawData = XLSX.utils.sheet_to_csv(sheet);

        content.sheets[sheetName] = {
          name: sheetName,
          rows: data,
          csv: rawData
        };

        if (index === 0) {
          content.tables.push({
            name: sheetName,
            headers: Object.keys(data[0] || {}),
            rows: data
          });
          content.text += rawData + '\n';
        }
      });

      return content;
    } catch (error) {
      throw new Error(`Failed to parse Excel file: ${error.message}`);
    }
  }
}

module.exports = ExcelParser;
