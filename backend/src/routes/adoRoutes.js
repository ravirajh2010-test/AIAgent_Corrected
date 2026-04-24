/**
 * ADO Routes
 */

const express = require('express');
const ADOController = require('../controllers/adoController');

const router = express.Router();
const adoController = new ADOController();

// Routes
router.get('/user-stories', (req, res, next) => {
  adoController.getUserStories(req, res).catch(next);
});

router.get('/user-stories/:id', (req, res, next) => {
  adoController.getUserStoryDetails(req, res).catch(next);
});

router.get('/user-stories/:id/attachments', (req, res, next) => {
  adoController.getAttachments(req, res).catch(next);
});

router.post('/connect', (req, res, next) => {
  adoController.testConnection(req, res).catch(next);
});

router.get('/status', (req, res, next) => {
  adoController.getStatus(req, res).catch(next);
});

module.exports = router;
