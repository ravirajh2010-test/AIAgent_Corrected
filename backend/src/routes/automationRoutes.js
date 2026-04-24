/**
 * Automation Routes
 */

const express = require('express');
const AutomationController = require('../controllers/automationController');

const router = express.Router();
const automationController = new AutomationController();

// Routes
router.post('/plan', (req, res, next) => {
  automationController.planAutomation(req, res).catch(next);
});

router.post('/generate-scripts', (req, res, next) => {
  automationController.generateScripts(req, res).catch(next);
});

router.post('/generate-script/:type', (req, res, next) => {
  automationController.generateScriptByType(req, res).catch(next);
});

router.get('/status/:jobId', (req, res, next) => {
  automationController.getJobStatus(req, res).catch(next);
});

router.post('/save-script', (req, res, next) => {
  automationController.saveScript(req, res).catch(next);
});

router.get('/scripts', (req, res, next) => {
  automationController.listScripts(req, res).catch(next);
});

router.post('/generate-page-from-plan', (req, res, next) => {
  automationController.generatePageFromPlan(req, res).catch(next);
});

module.exports = router;
