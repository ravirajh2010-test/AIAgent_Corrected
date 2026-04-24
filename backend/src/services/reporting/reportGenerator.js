/**
 * Report Generator Service
 * Generates various report formats (HTML, JSON, PDF)
 */

const fs = require('fs');
const path = require('path');

class ReportGeneratorService {
  /**
   * Generate comprehensive test report
   */
  generateReport(executionResults, analysis, format = 'html') {
    const reportData = {
      metadata: {
        generatedAt: new Date().toISOString(),
        executedOn: executionResults.endTime,
        duration: executionResults.duration,
        environment: process.env.NODE_ENV
      },
      summary: analysis.executionSummary,
      results: analysis.passFailAnalysis,
      performance: analysis.performanceAnalysis,
      errors: analysis.errorAnalysis,
      recommendations: analysis.recommendations,
      riskAssessment: analysis.riskAssessment
    };

    switch (format.toLowerCase()) {
      case 'html':
        return this._generateHTMLReport(reportData);
      case 'json':
        return this._generateJSONReport(reportData);
      case 'markdown':
        return this._generateMarkdownReport(reportData);
      default:
        throw new Error(`Unsupported format: ${format}`);
    }
  }

  /**
   * Generate HTML report
   * @private
   */
  _generateHTMLReport(reportData) {
    const { summary, results, performance, errors, recommendations, riskAssessment } = reportData;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <title>QA Test Report</title>
  <style>
    body { font-family: Arial, sans-serif; margin: 20px; background: #f5f5f5; }
    .container { max-width: 1200px; margin: 0 auto; background: white; padding: 30px; border-radius: 8px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
    h1 { color: #333; border-bottom: 3px solid #0066cc; padding-bottom: 10px; }
    h2 { color: #0066cc; margin-top: 30px; }
    .summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 20px; margin: 20px 0; }
    .metric { background: #f9f9f9; padding: 20px; border-radius: 4px; border-left: 4px solid #0066cc; }
    .metric-value { font-size: 28px; font-weight: bold; color: #333; }
    .metric-label { font-size: 12px; color: #666; text-transform: uppercase; }
    .pass { border-left-color: #4caf50; }
    .fail { border-left-color: #f44336; }
    .time { border-left-color: #ff9800; }
    .status-${riskAssessment.level} { background-color: ${this._getRiskColor(riskAssessment.level)}; }
    table { width: 100%; border-collapse: collapse; margin: 20px 0; }
    th { background: #333; color: white; padding: 12px; text-align: left; }
    td { padding: 12px; border-bottom: 1px solid #ddd; }
    tr:hover { background: #f5f5f5; }
    .status-passed { color: #4caf50; font-weight: bold; }
    .status-failed { color: #f44336; font-weight: bold; }
    .recommendations { background: #fff3cd; border-left: 4px solid #ffc107; padding: 15px; margin: 20px 0; border-radius: 4px; }
    .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #ddd; text-align: center; color: #666; font-size: 12px; }
  </style>
</head>
<body>
  <div class="container">
    <h1>QA Test Execution Report</h1>
    
    <div class="summary">
      <div class="metric pass">
        <div class="metric-value">${summary.passed}</div>
        <div class="metric-label">Passed</div>
      </div>
      <div class="metric fail">
        <div class="metric-value">${summary.failed}</div>
        <div class="metric-label">Failed</div>
      </div>
      <div class="metric">
        <div class="metric-value">${summary.passRate}%</div>
        <div class="metric-label">Pass Rate</div>
      </div>
      <div class="metric time">
        <div class="metric-value">${(summary.duration / 1000).toFixed(2)}s</div>
        <div class="metric-label">Duration</div>
      </div>
    </div>

    <h2>Execution Details</h2>
    <table>
      <tr>
        <th>Metric</th>
        <th>Value</th>
      </tr>
      <tr>
        <td>Total Tests</td>
        <td>${summary.totalTests}</td>
      </tr>
      <tr>
        <td>Started At</td>
        <td>${summary.startTime}</td>
      </tr>
      <tr>
        <td>Completed At</td>
        <td>${summary.endTime}</td>
      </tr>
      <tr>
        <td>Status</td>
        <td class="status-${summary.status}">${summary.status.toUpperCase()}</td>
      </tr>
    </table>

    <h2>Performance Metrics</h2>
    <table>
      <tr>
        <th>Metric</th>
        <th>Value</th>
      </tr>
      <tr>
        <td>Average Response Time</td>
        <td>${performance.avgResponseTime}ms</td>
      </tr>
      <tr>
        <td>Median Response Time</td>
        <td>${performance.medianResponseTime}ms</td>
      </tr>
      <tr>
        <td>95th Percentile</td>
        <td>${performance.p95ResponseTime}ms</td>
      </tr>
      <tr>
        <td>Slowest Test</td>
        <td>${performance.maxResponseTime}ms</td>
      </tr>
    </table>

    ${recommendations.length > 0 ? `
      <div class="recommendations">
        <h3>Recommendations</h3>
        <ul>
          ${recommendations.map(r => `<li>${r}</li>`).join('')}
        </ul>
      </div>
    ` : ''}

    <div class="footer">
      <p>Generated on ${reportData.metadata.generatedAt}</p>
      <p>QA Automation Agent Report</p>
    </div>
  </div>
</body>
</html>
    `;

    return {
      format: 'html',
      content: html,
      filename: `report-${Date.now()}.html`
    };
  }

  /**
   * Generate JSON report
   * @private
   */
  _generateJSONReport(reportData) {
    return {
      format: 'json',
      content: JSON.stringify(reportData, null, 2),
      filename: `report-${Date.now()}.json`
    };
  }

  /**
   * Generate Markdown report
   * @private
   */
  _generateMarkdownReport(reportData) {
    const { summary, recommendations } = reportData;

    const markdown = `
# QA Test Execution Report

**Generated:** ${new Date().toISOString()}

## Summary

- **Total Tests:** ${summary.totalTests}
- **Passed:** ${summary.passed}
- **Failed:** ${summary.failed}
- **Pass Rate:** ${summary.passRate}%
- **Duration:** ${(summary.duration / 1000).toFixed(2)}s
- **Status:** ${summary.status.toUpperCase()}

## Recommendations

${recommendations.map(r => `- ${r}`).join('\n')}

---
Generated by QA Automation Agent
    `;

    return {
      format: 'markdown',
      content: markdown,
      filename: `report-${Date.now()}.md`
    };
  }

  /**
   * Get risk color
   * @private
   */
  _getRiskColor(level) {
    const colors = { low: '#d4edda', medium: '#fff3cd', high: '#f8d7da' };
    return colors[level] || '#f9f9f9';
  }
}

module.exports = ReportGeneratorService;
