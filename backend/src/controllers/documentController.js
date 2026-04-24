/**
 * Document Controller
 */

const DocumentParserService = require('../services/document/documentParser');
const path = require('path');
const fs = require('fs');

class DocumentController {
  constructor() {
    this.parser = new DocumentParserService();
    this.uploadedDocuments = new Map(); // In-memory storage, replace with DB in production
  }

  /**
   * Upload document
   */
  async uploadDocument(req, res) {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'No file uploaded'
      });
    }

    const docId = `doc-${Date.now()}`;
    const fileExt = path.extname(req.file.originalname).toLowerCase().slice(1);

    this.uploadedDocuments.set(docId, {
      id: docId,
      originalName: req.file.originalname,
      filename: req.file.filename,
      path: req.file.path,
      fileType: fileExt,
      size: req.file.size,
      uploadedAt: new Date().toISOString(),
      status: 'uploaded'
    });

    res.status(200).json({
      success: true,
      data: {
        id: docId,
        filename: req.file.originalname,
        size: req.file.size
      }
    });
  }

  /**
   * Parse document
   */
  async parseDocument(req, res) {
    const { documentId } = req.body;

    if (!documentId) {
      return res.status(400).json({
        success: false,
        error: 'documentId is required'
      });
    }

    const doc = this.uploadedDocuments.get(documentId);
    if (!doc) {
      return res.status(404).json({
        success: false,
        error: 'Document not found'
      });
    }

    try {
      const parsed = await this.parser.parseDocument(doc.path, doc.fileType);

      doc.status = 'parsed';
      doc.parsedData = parsed;

      res.status(200).json({
        success: true,
        data: {
          documentId,
          parsed
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Preview document
   */
  async previewDocument(req, res) {
    const { documentId } = req.body;

    const doc = this.uploadedDocuments.get(documentId);
    if (!doc) {
      return res.status(404).json({
        success: false,
        error: 'Document not found'
      });
    }

    if (!doc.parsedData) {
      return res.status(400).json({
        success: false,
        error: 'Document not yet parsed'
      });
    }

    res.status(200).json({
      success: true,
      data: {
        documentId,
        preview: {
          title: doc.parsedData.metadata.title,
          requirements: doc.parsedData.requirements.slice(0, 5),
          testDataSample: doc.parsedData.testData.slice(0, 3),
          businessRules: doc.parsedData.businessRules.slice(0, 5)
        }
      }
    });
  }

  /**
   * Get document history
   */
  async getDocumentHistory(req, res) {
    const documents = Array.from(this.uploadedDocuments.values()).map(doc => ({
      id: doc.id,
      filename: doc.originalName,
      fileType: doc.fileType,
      size: doc.size,
      uploadedAt: doc.uploadedAt,
      status: doc.status
    }));

    res.status(200).json({
      success: true,
      data: documents
    });
  }
}

module.exports = DocumentController;
