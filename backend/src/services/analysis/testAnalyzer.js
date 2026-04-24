/**
 * Test Analysis Service
 * Analyzes test results and generates insights
 */

class TestAnalyzerService {
  /**
   * Analyze comprehensive test results
   */
  analyzeResults(executionResults, baselineMetrics = {}) {
    const analysis = {
      executionSummary: this._summarizeExecution(executionResults),
      passFailAnalysis: this._analyzePassFail(executionResults),
      performanceAnalysis: this._analyzePerformance(executionResults),
      errorAnalysis: this._analyzeErrors(executionResults),
      trendAnalysis: this._analyzeTrends(executionResults, baselineMetrics),
      recommendations: this._generateRecommendations(executionResults),
      riskAssessment: this._assessRisk(executionResults),
      timestamp: new Date().toISOString()
    };

    return analysis;
  }

  /**
   * Summarize execution metrics
   * @private
   */
  _summarizeExecution(results) {
    const totalTests = results.testCases?.length || 0;
    const passed = results.testCases?.filter(t => t.status === 'passed').length || 0;
    const failed = totalTests - passed;

    return {
      totalTests,
      passed,
      failed,
      passRate: totalTests > 0 ? ((passed / totalTests) * 100).toFixed(2) : 0,
      duration: results.duration || 0,
      startTime: results.startTime,
      endTime: results.endTime,
      status: results.status
    };
  }

  /**
   * Analyze pass/fail distribution
   * @private
   */
  _analyzePassFail(results) {
    const byType = {};
    const byModule = {};

    results.testCases?.forEach(test => {
      const type = test.type || 'unknown';
      const module = test.module || 'unknown';

      byType[type] = byType[type] || { passed: 0, failed: 0 };
      byModule[module] = byModule[module] || { passed: 0, failed: 0 };

      if (test.status === 'passed') {
        byType[type].passed++;
        byModule[module].passed++;
      } else {
        byType[type].failed++;
        byModule[module].failed++;
      }
    });

    return { byType, byModule };
  }

  /**
   * Analyze performance metrics
   * @private
   */
  _analyzePerformance(results) {
    const responseTimes = results.testCases
      ?.map(t => t.responseTime || t.duration || 0)
      .filter(t => t > 0) || [];

    if (responseTimes.length === 0) {
      return { avgResponseTime: 0, minResponseTime: 0, maxResponseTime: 0 };
    }

    const sorted = responseTimes.sort((a, b) => a - b);
    const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
    const median = sorted[Math.floor(sorted.length / 2)];
    const p95 = sorted[Math.floor(sorted.length * 0.95)];

    return {
      avgResponseTime: avg.toFixed(2),
      minResponseTime: sorted[0],
      maxResponseTime: sorted[sorted.length - 1],
      medianResponseTime: median,
      p95ResponseTime: p95,
      slowerThanBaseline: this._countSlowerTests(sorted, 1000)
    };
  }

  /**
   * Analyze errors and failures
   * @private
   */
  _analyzeErrors(results) {
    const errors = [];
    const errorPatterns = {};

    results.errors?.forEach(error => {
      errors.push({
        message: error.message,
        stack: error.stack?.split('\n')[0],
        timestamp: error.timestamp
      });

      const pattern = this._categorizeError(error.message);
      errorPatterns[pattern] = (errorPatterns[pattern] || 0) + 1;
    });

    results.testCases
      ?.filter(t => t.status === 'failed')
      .forEach(test => {
        const pattern = this._categorizeError(test.error || test.failureReason || '');
        errorPatterns[pattern] = (errorPatterns[pattern] || 0) + 1;
      });

    return {
      totalErrors: errors.length,
      errors,
      patterns: errorPatterns,
      topFailures: Object.entries(errorPatterns)
        .sort(([, a], [, b]) => b - a)
        .slice(0, 5)
        .map(([pattern, count]) => ({ pattern, count }))
    };
  }

  /**
   * Categorize error type
   * @private
   */
  _categorizeError(message) {
    if (message.match(/timeout|stuck|hang/i)) return 'Timeout';
    if (message.match(/not found|not visible|selector/i)) return 'Locator Issue';
    if (message.match(/assertion|expect/i)) return 'Assertion Failure';
    if (message.match(/network|connection|fetch/i)) return 'Network Error';
    if (message.match(/permission|auth|denied/i)) return 'Authorization';
    return 'Other';
  }

  /**
   * Analyze trends vs baseline
   * @private
   */
  _analyzeTrends(results, baseline) {
    return {
      passRateTrend: this._calculateTrend(results, baseline, 'passRate'),
      performanceTrend: this._calculateTrend(results, baseline, 'avgResponseTime'),
      stabilityTrend: this._calculateTrend(results, baseline, 'flakiness'),
      summary: 'Comparing against baseline metrics...'
    };
  }

  /**
   * Calculate trend direction
   * @private
   */
  _calculateTrend(current, baseline, metric) {
    if (!baseline[metric]) return 'neutral';
    const improvement = current[metric] > baseline[metric] ? 'up' : 'down';
    const percentChange = Math.abs((current[metric] - baseline[metric]) / baseline[metric] * 100);
    return {
      direction: improvement,
      percentChange: percentChange.toFixed(2),
      status: percentChange > 5 ? 'significant' : 'minor'
    };
  }

  /**
   * Generate recommendations
   * @private
   */
  _generateRecommendations(results) {
    const recommendations = [];
    const summary = this._summarizeExecution(results);

    if (summary.passRate < 95) {
      recommendations.push('Investigate failing tests - pass rate below 95%');
    }
    if (results.errorAnalysis?.topFailures.length > 0) {
      recommendations.push(`Focus on ${results.errorAnalysis.topFailures[0].pattern} errors`);
    }
    if (summary.duration > 300000) {
      recommendations.push('Test suite is slow - consider parallelization');
    }

    return recommendations;
  }

  /**
   * Assess risk level
   * @private
   */
  _assessRisk(results) {
    const summary = this._summarizeExecution(results);
    const passRate = parseFloat(summary.passRate);

    if (passRate >= 95) return { level: 'low', color: 'green' };
    if (passRate >= 80) return { level: 'medium', color: 'yellow' };
    return { level: 'high', color: 'red' };
  }

  /**
   * Count tests slower than threshold
   * @private
   */
  _countSlowerTests(times, threshold) {
    return times.filter(t => t > threshold).length;
  }
}

module.exports = TestAnalyzerService;
