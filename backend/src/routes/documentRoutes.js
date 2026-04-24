/**
 * Document Routes
 */

const express = require('express');
const multer = require('multer');
const DocumentController = require('../controllers/documentController');

const router = express.Router();

// Configure multer for file uploads
const upload = multer({
  dest: process.env.UPLOAD_DIR || './uploads',
  limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 52428800 },
  fileFilter: (req, file, cb) => {
    const allowed = ['application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                     'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                     'application/pdf', 'application/msword'];
    
    if (allowed.includes(file.mimetype) || file.originalname.match(/\.(xlsx|xls|docx|pdf)$/)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type'));
    }
  }
});

const docController = new DocumentController();

// Routes
router.post('/upload', upload.single('document'), (req, res, next) => {
  docController.uploadDocument(req, res).catch(next);
});

router.post('/parse', (req, res, next) => {
  docController.parseDocument(req, res).catch(next);
});

router.post('/preview', (req, res, next) => {
  docController.previewDocument(req, res).catch(next);
});

router.get('/history', (req, res, next) => {
  docController.getDocumentHistory(req, res).catch(next);
});

module.exports = router;
