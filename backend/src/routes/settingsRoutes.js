/**
 * Settings Routes
 */

const express = require('express');
const SettingsController = require('../controllers/settingsController');

const router = express.Router();
const settingsController = new SettingsController();

router.get('/', (req, res, next) => {
  settingsController.getSettings(req, res).catch(next);
});

router.put('/', (req, res, next) => {
  settingsController.updateSettings(req, res).catch(next);
});

router.post('/ado/test', (req, res, next) => {
  settingsController.testAdoConnection(req, res).catch(next);
});

router.delete('/ado', (req, res, next) => {
  settingsController.clearAdoSettings(req, res).catch(next);
});

// Available LLM models
router.get('/models', (req, res) => {
  const LLMRouter = require('../services/llm/llmRouter');
  res.json({ success: true, data: LLMRouter.getAvailableModels() });
});

// AI / RAG capability flags (env-based; no live probe)
router.get('/capabilities', (req, res) => {
  settingsController.getCapabilities(req, res);
});

module.exports = router;
