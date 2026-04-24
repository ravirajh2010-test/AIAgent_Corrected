/**
 * Newman Executor Service
 * Executes Postman collections via Newman
 */

const newman = require('newman');
const path = require('path');
const fs = require('fs');

class NewmanExecutor {
  /**
   * Execute Postman collection
   */
  async executeCollection(collectionPath, environment = {}, options = {}) {
    const {
      reporters = ['cli', 'json'],
      timeout = 30000,
      retryOnFailure = 1
    } = options;

    if (!fs.existsSync(collectionPath)) {
      throw new Error(`Collection not found: ${collectionPath}`);
    }

    return new Promise((resolve, reject) => {
      const newmanOptions = {
        collection: collectionPath,
        environment: environment,
        reporters: reporters,
        bail: false,
        timeout: timeout,
        timeoutRequest: timeout,
        requester: {
          keepalive: true
        }
      };

      const results = {
        status: 'pending',
        requestsPassed: 0,
        requestsFailed: 0,
        details: [],
        startTime: new Date(),
        endTime: null,
        duration: 0,
        testCases: []
      };

      newman.run(newmanOptions, (err, summary) => {
        try {
          if (err) {
            results.status = 'error';
            results.error = err.message;
            results.endTime = new Date();
            results.duration = results.endTime - results.startTime;
            return resolve(results);
          }

          results.requestsPassed = summary.run.stats.requests.total - 
                                   (summary.run.failures ? summary.run.failures.length : 0);
          results.requestsFailed = summary.run.failures ? summary.run.failures.length : 0;
          results.status = results.requestsFailed > 0 ? 'failed' : 'passed';

          // Extract test details
          summary.run.executions.forEach((execution, idx) => {
            results.testCases.push({
              id: idx + 1,
              name: execution.item.name,
              status: execution.result.responseCode?.code ? 'passed' : 'failed',
              responseTime: execution.result.responseTime,
              request: {
                method: execution.request.method,
                url: execution.request.url
              },
              response: {
                code: execution.result.responseCode?.code,
                reason: execution.result.responseCode?.reason,
                size: execution.result.responseTime
              }
            });
          });

          results.endTime = new Date();
          results.duration = results.endTime - results.startTime;

          resolve(results);
        } catch (parseError) {
          reject(parseError);
        }
      });
    });
  }
}

module.exports = NewmanExecutor;
