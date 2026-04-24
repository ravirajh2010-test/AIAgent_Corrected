/**
 * Self-Healing Routes
 */

const express = require('express');
const SelfHealController = require('../controllers/selfHealController');

const router = express.Router();
const selfHealController = new SelfHealController();

// Routes
router.post('/suggest-locators', (req, res, next) => {
  selfHealController.suggestLocators(req, res).catch(next);
});

router.post('/analyze-failure', (req, res, next) => {
  selfHealController.analyzeFailure(req, res).catch(next);
});

router.post('/apply-fix', (req, res, next) => {
  selfHealController.applyFix(req, res).catch(next);
});

module.exports = router;
