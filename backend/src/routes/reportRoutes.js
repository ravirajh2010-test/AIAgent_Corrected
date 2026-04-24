/**
 * Report Routes
 */

const express = require('express');
const ReportController = require('../controllers/reportController');

const router = express.Router();
const reportController = new ReportController();

// Routes
router.post('/generate', (req, res, next) => {
  reportController.generateReport(req, res).catch(next);
});

router.get('/:reportId', (req, res, next) => {
  reportController.getReport(req, res).catch(next);
});

router.get('/:reportId/download/:format', (req, res, next) => {
  reportController.downloadReport(req, res).catch(next);
});

router.get('/list', (req, res, next) => {
  reportController.listReports(req, res).catch(next);
});

module.exports = router;
