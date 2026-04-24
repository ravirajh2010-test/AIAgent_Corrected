/**
 * Framework Routes
 * Manages POM Playwright framework — discover, list pages/tests, save, run
 */

const express = require('express');
const router = express.Router();
const FrameworkController = require('../controllers/frameworkController');
const { getScheduler } = require('../services/scheduler/testScheduler');
const HealingHistory = require('../services/healing/healingHistory');

const controller = new FrameworkController();
const healingHistory = new HealingHistory();

// Discover frameworks
router.get('/list', (req, res, next) => {
  controller.listFrameworks(req, res).catch(next);
});

// Get framework structure (pages, tests, config, locators, fixtures)
router.get('/:name/structure', (req, res, next) => {
  controller.getFrameworkStructure(req, res).catch(next);
});

// Save a generated test into the framework's tests/ folder
router.post('/:name/save-test', (req, res, next) => {
  controller.saveTest(req, res).catch(next);
});

// Save a generated page object into the framework's pages/ folder
router.post('/:name/save-page', (req, res, next) => {
  controller.savePage(req, res).catch(next);
});

// Save locators into the framework's locators.ts
router.post('/:name/save-locators', (req, res, next) => {
  controller.saveLocators(req, res).catch(next);
});

// Run a test via npx playwright test (SSE stream)
router.post('/:name/run-test', (req, res, next) => {
  controller.runTest(req, res).catch(next);
});

// Read file content
router.get('/:name/file/:filename', (req, res, next) => {
  controller.getFileContent(req, res).catch(next);
});

// Get report metadata
router.get('/:name/report', (req, res, next) => {
  controller.getReport(req, res).catch(next);
});

// Serve report HTML
router.get('/:name/report/view', (req, res, next) => {
  controller.viewReport(req, res).catch(next);
});

// Cleanup generated/unwanted tests
router.post('/:name/generated-tests/cleanup', (req, res, next) => {
  controller.cleanupGeneratedTests(req, res).catch(next);
});

// ─── Healing History ──────────────────────────────────────────
router.get('/:name/healing-history', (req, res) => {
  try {
    const records = healingHistory.load(req.params.name);
    const stats = healingHistory.stats(req.params.name);
    res.json({ success: true, data: { records, stats } });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ─── Schedule Management ──────────────────────────────────────
router.get('/schedules/list', (req, res) => {
  try {
    const scheduler = getScheduler();
    res.json({ success: true, data: scheduler.list() });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/schedules/upsert', (req, res) => {
  try {
    const scheduler = getScheduler();
    const entry = scheduler.upsert(req.body);
    res.json({ success: true, data: entry });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.delete('/schedules/:id', (req, res) => {
  try {
    const scheduler = getScheduler();
    const remaining = scheduler.remove(req.params.id);
    res.json({ success: true, data: remaining });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

router.post('/schedules/:id/trigger', (req, res) => {
  try {
    const scheduler = getScheduler();
    const result = scheduler.triggerNow(req.params.id);
    res.json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

module.exports = router;
