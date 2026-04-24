/**
 * Crawl Routes
 * Page crawling and AI-powered selector/workflow detection
 */

const express = require('express');
const router = express.Router();
const CrawlController = require('../controllers/crawlController');

const controller = new CrawlController();

// Crawl a page and collect DOM/screenshots (no AI analysis)
router.post('/page', controller.crawlPage);

// Crawl + analyze with GPT-4o vision → selectors and page workflow
router.post('/analyze', controller.analyzePageSelectors);

// Crawl multi-page + detect end-to-end application workflows
router.post('/workflow', controller.detectWorkflow);

// Crawl + analyze + generate a POM page object class
router.post('/generate-page-object', controller.generatePageObject);

// List cached crawl results
router.get('/cache', controller.listCache);

// Get full cached crawl result (all pages) by cache key
router.get('/cache/:key', controller.getCacheEntry);

// Persist cached crawl to disk
router.post('/save', controller.saveCrawl);

// List saved crawl artifacts
router.get('/saved', controller.listSavedCrawls);

// RAG endpoints
router.post('/rag/index', controller.buildRagIndex);
router.post('/rag/query', controller.queryRag);
router.get('/rag/indexes', controller.listRagIndexes);
router.get('/rag/chunks', controller.getRagChunks);

// Clear crawl cache
router.delete('/cache', controller.clearCache);

module.exports = router;
