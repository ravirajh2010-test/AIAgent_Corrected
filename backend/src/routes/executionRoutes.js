/**
 * Execution Routes
 */

const express = require('express');
const ExecutionController = require('../controllers/executionController');

const router = express.Router();
const executionController = new ExecutionController();

// Routes
router.post('/playwright', (req, res, next) => {
  executionController.executePlaywrightTests(req, res).catch(next);
});

router.post('/api', (req, res, next) => {
  executionController.executeAPITests(req, res).catch(next);
});

router.post('/performance', (req, res, next) => {
  executionController.executePerformanceTests(req, res).catch(next);
});

router.get('/:executionId/results', (req, res, next) => {
  executionController.getExecutionResults(req, res).catch(next);
});

router.get('/:executionId/logs', (req, res, next) => {
  executionController.getExecutionLogs(req, res).catch(next);
});

router.post('/:executionId/cancel', (req, res, next) => {
  executionController.cancelExecution(req, res).catch(next);
});

// Self-healing execution: auto-fixes broken locators and retries
router.post('/playwright/resilient', (req, res, next) => {
  executionController.executeWithHealing(req, res).catch(next);
});

// Self-healing with SSE live terminal streaming
router.post('/playwright/resilient/stream', (req, res, next) => {
  executionController.executeWithHealingStream(req, res).catch(next);
});

module.exports = router;
