/**
 * Report Controller
 */

const ReportGeneratorService = require('../services/reporting/reportGenerator');
const TestAnalyzerService = require('../services/analysis/testAnalyzer');
const { v4: uuidv4 } = require('uuid');

class ReportController {
  constructor() {
    this.reportGenerator = new ReportGeneratorService();
    this.analyzer = new TestAnalyzerService();
    this.reports = new Map();
  }

  /**
   * Generate report
   */
  async generateReport(req, res) {
    const { executionResults, format = 'html' } = req.body;

    if (!executionResults) {
      return res.status(400).json({
        success: false,
        error: 'executionResults is required'
      });
    }

    const reportId = uuidv4();

    try {
      const analysis = this.analyzer.analyzeResults(executionResults);
      const report = this.reportGenerator.generateReport(executionResults, analysis, format);

      this.reports.set(reportId, {
        id: reportId,
        format,
        status: 'completed',
        createdAt: new Date(),
        ...report
      });

      res.status(200).json({
        success: true,
        data: {
          reportId,
          format,
          filename: report.filename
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
   * Get report
   */
  async getReport(req, res) {
    const { reportId } = req.params;

    const report = this.reports.get(reportId);
    if (!report) {
      return res.status(404).json({
        success: false,
        error: 'Report not found'
      });
    }

    res.status(200).json({
      success: true,
      data: report
    });
  }

  /**
   * Download report
   */
  async downloadReport(req, res) {
    const { reportId, format } = req.params;

    const report = this.reports.get(reportId);
    if (!report) {
      return res.status(404).json({
        success: false,
        error: 'Report not found'
      });
    }

    res.setHeader('Content-Type', this._getMimeType(format));
    res.setHeader('Content-Disposition', `attachment; filename=${report.filename}`);
    res.send(report.content);
  }

  /**
   * List reports
   */
  async listReports(req, res) {
    const { limit = 10, offset = 0 } = req.query;

    const reports = Array.from(this.reports.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(parseInt(offset), parseInt(offset) + parseInt(limit))
      .map(r => ({
        id: r.id,
        format: r.format,
        createdAt: r.createdAt,
        filename: r.filename
      }));

    res.status(200).json({
      success: true,
      data: {
        reports,
        total: this.reports.size,
        limit: parseInt(limit),
        offset: parseInt(offset)
      }
    });
  }

  /**
   * Get MIME type for format
   * @private
   */
  _getMimeType(format) {
    const types = {
      html: 'text/html',
      json: 'application/json',
      markdown: 'text/markdown',
      pdf: 'application/pdf'
    };
    return types[format.toLowerCase()] || 'application/octet-stream';
  }
}

module.exports = ReportController;
