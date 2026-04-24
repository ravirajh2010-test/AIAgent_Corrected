const express = require('express');
const OrchestrationController = require('../controllers/orchestrationController');

const router = express.Router();
const controller = new OrchestrationController();

router.post('/run', (req, res, next) => {
  controller.run(req, res).catch(next);
});

module.exports = router;
