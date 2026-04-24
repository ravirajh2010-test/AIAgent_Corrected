/**
 * Requirements Routes
 */

const express = require('express');
const RequirementsController = require('../controllers/requirementsController');

const router = express.Router();
const controller = new RequirementsController();

router.post('/', (req, res, next) => {
  controller.saveRequirement(req, res).catch(next);
});

router.get('/', (req, res, next) => {
  controller.listRequirements(req, res).catch(next);
});

router.get('/:id', (req, res, next) => {
  controller.getRequirement(req, res).catch(next);
});

router.delete('/:id', (req, res, next) => {
  controller.deleteRequirement(req, res).catch(next);
});

router.post('/:id/link-script', (req, res, next) => {
  controller.linkScript(req, res).catch(next);
});

module.exports = router;
