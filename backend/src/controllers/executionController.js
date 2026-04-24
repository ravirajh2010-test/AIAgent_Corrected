/**
 * Execution Controller
 */

const PlaywrightExecutor = require('../services/execution/playwrightExecutor');
const NewmanExecutor = require('../services/execution/newmanExecutor');
const ResilientExecutor = require('../services/execution/resilientExecutor');
const LLMRouter = require('../services/llm/llmRouter');
const TestAnalyzerService = require('../services/analysis/testAnalyzer');
const { v4: uuidv4 } = require('uuid');

class ExecutionController {
  constructor() {
    this.playwrightExecutor = new PlaywrightExecutor();
    this.newmanExecutor = new NewmanExecutor();
    this.llm = new LLMRouter();
    this.resilientExecutor = new ResilientExecutor(this.llm);
    this.analyzer = new TestAnalyzerService();
    this.executions = new Map();
  }

  /**
   * Execute Playwright tests
   */
  async executePlaywrightTests(req, res) {
    const { scriptPath, config } = req.body;

    if (!scriptPath) {
      return res.status(400).json({
        success: false,
        error: 'scriptPath is required'
      });
    }

    const executionId = uuidv4();

    try {
      this.executions.set(executionId, {
        id: executionId,
        type: 'playwright',
        status: 'running',
        startTime: new Date()
      });

      const results = await this.playwrightExecutor.executeScript(scriptPath, config);
      const analysis = this.analyzer.analyzeResults(results);

      this.executions.set(executionId, {
        ...this.executions.get(executionId),
        status: 'completed',
        endTime: new Date(),
        results,
        analysis
      });

      res.status(200).json({
        success: true,
        data: {
          executionId,
          results,
          analysis
        }
      });
    } catch (error) {
      this.executions.set(executionId, {
        ...this.executions.get(executionId),
        status: 'failed',
        error: error.message
      });

      res.status(500).json({
        success: false,
        error: error.message,
        executionId
      });
    }
  }

  /**
   * Execute API tests
   */
  async executeAPITests(req, res) {
    const { collectionPath, environment } = req.body;

    if (!collectionPath) {
      return res.status(400).json({
        success: false,
        error: 'collectionPath is required'
      });
    }

    const executionId = uuidv4();

    try {
      this.executions.set(executionId, {
        id: executionId,
        type: 'api',
        status: 'running',
        startTime: new Date()
      });

      const results = await this.newmanExecutor.executeCollection(collectionPath, environment);
      const analysis = this.analyzer.analyzeResults(results);

      this.executions.set(executionId, {
        ...this.executions.get(executionId),
        status: 'completed',
        endTime: new Date(),
        results,
        analysis
      });

      res.status(200).json({
        success: true,
        data: {
          executionId,
          results,
          analysis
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
   * Execute performance tests via k6
   */
  async executePerformanceTests(req, res) {
    const { k6ScriptPath, options = {} } = req.body;

    if (!k6ScriptPath) {
      return res.status(400).json({
        success: false,
        error: 'k6ScriptPath is required'
      });
    }

    const fs = require('fs');
    if (!fs.existsSync(k6ScriptPath)) {
      return res.status(404).json({
        success: false,
        error: 'k6 script not found'
      });
    }

    const executionId = uuidv4();

    this.executions.set(executionId, {
      id: executionId,
      type: 'performance',
      status: 'running',
      startTime: new Date()
    });

    // Run k6 as child process
    const { spawn } = require('child_process');
    const args = ['run', '--out', 'json=results.json'];
    if (options.vus) args.push('--vus', String(options.vus));
    if (options.duration) args.push('--duration', options.duration);
    args.push(k6ScriptPath);

    const k6Process = spawn('k6', args);
    let stdout = '';
    let stderr = '';

    k6Process.stdout.on('data', (data) => { stdout += data.toString(); });
    k6Process.stderr.on('data', (data) => { stderr += data.toString(); });

    k6Process.on('close', (code) => {
      const execution = this.executions.get(executionId);
      execution.status = code === 0 ? 'completed' : 'failed';
      execution.endTime = new Date();
      execution.results = { stdout, stderr, exitCode: code };
    });

    res.status(200).json({
      success: true,
      message: 'k6 performance tests initiated',
      executionId
    });
  }

  /**
   * Get execution results
   */
  async getExecutionResults(req, res) {
    const { executionId } = req.params;

    const execution = this.executions.get(executionId);
    if (!execution) {
      return res.status(404).json({
        success: false,
        error: 'Execution not found'
      });
    }

    res.status(200).json({
      success: true,
      data: execution
    });
  }

  /**
   * Get execution logs
   */
  async getExecutionLogs(req, res) {
    const { executionId } = req.params;

    const execution = this.executions.get(executionId);
    if (!execution) {
      return res.status(404).json({
        success: false,
        error: 'Execution not found'
      });
    }

    res.status(200).json({
      success: true,
      data: {
        executionId,
        logs: execution.results?.logs || []
      }
    });
  }

  /**
   * Cancel execution
   */
  async cancelExecution(req, res) {
    const { executionId } = req.params;

    const execution = this.executions.get(executionId);
    if (!execution) {
      return res.status(404).json({
        success: false,
        error: 'Execution not found'
      });
    }

    execution.status = 'cancelled';
    execution.endTime = new Date();

    res.status(200).json({
      success: true,
      data: { executionId, status: 'cancelled' }
    });
  }

  /**
   * Execute Playwright tests with self-healing
   * If a locator fails, captures DOM + screenshot,
   * sends to GPT-4o Vision, gets corrected selector,
   * patches script, and re-runs (up to 3 retries)
   */
  async executeWithHealing(req, res) {
    const { scriptPath, config = {} } = req.body;

    if (!scriptPath) {
      return res.status(400).json({
        success: false,
        error: 'scriptPath is required'
      });
    }

    const executionId = uuidv4();

    this.executions.set(executionId, {
      id: executionId,
      type: 'playwright-resilient',
      status: 'running',
      startTime: new Date()
    });

    try {
      const results = await this.resilientExecutor.execute(scriptPath, config);
      const analysis = this.analyzer.analyzeResults(results);

      this.executions.set(executionId, {
        ...this.executions.get(executionId),
        status: 'completed',
        endTime: new Date(),
        results,
        analysis
      });

      res.status(200).json({
        success: true,
        data: {
          executionId,
          results: {
            status: results.status,
            passed: results.passed,
            failed: results.failed,
            duration: results.duration,
            errors: results.errors,
            logs: results.logs
          },
          healing: {
            wasHealed: results.wasHealed,
            healedSuccessfully: results.healedSuccessfully || false,
            totalAttempts: results.totalAttempts,
            history: results.healingHistory
          },
          // Include DOM/screenshot for downstream self-heal if execution still failed
          domSnapshot: results.domSnapshot || null,
          screenshotPath: results.screenshot?.path || null,
          scriptPath,
          analysis
        }
      });
    } catch (error) {
      this.executions.set(executionId, {
        ...this.executions.get(executionId),
        status: 'failed',
        error: error.message
      });

      res.status(500).json({
        success: false,
        error: error.message,
        executionId
      });
    }
  }

  /**
   * Execute Playwright with self-healing and SSE live-streaming.
   * Sends real-time events (log, phase, heal, error, console, complete)
   * to the client via Server-Sent Events.
   */
  async executeWithHealingStream(req, res) {
    const { scriptPath, config = {} } = req.body;

    if (!scriptPath) {
      return res.status(400).json({
        success: false,
        error: 'scriptPath is required'
      });
    }

    // Set up SSE headers
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    const sendEvent = (data) => {
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    };

    const executionId = uuidv4();
    sendEvent({ type: 'init', executionId, timestamp: new Date().toISOString() });

    // Create a fresh ResilientExecutor so event listeners are isolated
    const executor = new ResilientExecutor(this.llm);

    // Pipe all executor events to the SSE stream
    executor.on('event', (evt) => {
      sendEvent(evt);
    });

    // Handle client disconnect
    let clientDisconnected = false;
    req.on('close', () => {
      clientDisconnected = true;
      executor.removeAllListeners('event');
    });

    try {
      const results = await executor.execute(scriptPath, config);
      const analysis = this.analyzer.analyzeResults(results);

      this.executions.set(executionId, {
        id: executionId,
        type: 'playwright-resilient-stream',
        status: 'completed',
        endTime: new Date(),
        results,
        analysis
      });

      if (!clientDisconnected) {
        // Send final result as a 'done' event
        sendEvent({
          type: 'done',
          executionId,
          results: {
            status: results.status,
            passed: results.passed,
            failed: results.failed,
            duration: results.duration,
            errors: results.errors,
            logs: results.logs
          },
          healing: {
            wasHealed: results.wasHealed,
            healedSuccessfully: results.healedSuccessfully || false,
            totalAttempts: results.totalAttempts,
            history: results.healingHistory
          },
          domSnapshot: results.domSnapshot || null,
          screenshotPath: results.screenshot?.path || null,
          scriptPath,
          analysis,
          timestamp: new Date().toISOString()
        });
        res.end();
      }
    } catch (error) {
      if (!clientDisconnected) {
        sendEvent({ type: 'fatal', message: error.message, timestamp: new Date().toISOString() });
        res.end();
      }
    }
  }
}

module.exports = ExecutionController;
