/**
 * Crawl Controller
 * Handles page crawling and AI-powered selector/workflow detection
 */

const PageCrawler = require('../services/execution/pageCrawler');
const LLMRouter = require('../services/llm/llmRouter');
const { isRagIndexingAvailable } = require('../services/llm/llmProvider');
const DomRAG = require('../services/rag/domRAG');
const FrameworkController = require('./frameworkController');
const { ensureScreenshotForVision } = require('../utils/screenshotForVision');
const fs = require('fs');
const path = require('path');

const crypto = require('crypto');

const MAX_CACHE_SIZE = 5;

class CrawlController {
  constructor() {
    this.crawler = new PageCrawler();
    this.llm = new LLMRouter();
    this.rag = new DomRAG();
    // Cache: array of { key, url, title, timestamp, options, crawlResult }
    this.crawlCache = [];
    this._rehydrateFromSavedCrawls();
  }

  /**
   * Rehydrate the in-memory LRU cache from persisted savedCrawls on disk so that
   * the "Recent Crawls" list survives backend restarts. Keeps the newest MAX_CACHE_SIZE
   * files ordered by modification time.
   * @private
   */
  _rehydrateFromSavedCrawls() {
    try {
      const saveDir = path.join(__dirname, '../../data/savedCrawls');
      if (!fs.existsSync(saveDir)) return;
      const files = fs.readdirSync(saveDir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => {
          const fp = path.join(saveDir, f);
          return { file: f, path: fp, mtime: fs.statSync(fp).mtimeMs };
        })
        .sort((a, b) => b.mtime - a.mtime)
        .slice(0, MAX_CACHE_SIZE);

      for (const { path: fp } of files) {
        try {
          const content = JSON.parse(fs.readFileSync(fp, 'utf-8'));
          if (!content?.key || !Array.isArray(content?.pages)) continue;
          const crawlResult = { pages: content.pages, totalPages: content.pages.length };
          const firstPage = content.pages[0] || {};
          const totalElementCount = content.pages.reduce((s, p) => s + (p.interactiveElements?.length || 0), 0);
          const totalFormCount = content.pages.reduce((s, p) => s + (p.forms?.length || 0), 0);
          this.crawlCache.push({
            key: content.key,
            url: content.url,
            title: content.title || firstPage.title || content.url,
            elementCount: totalElementCount,
            firstPageElementCount: firstPage.interactiveElements?.length || 0,
            formCount: totalFormCount,
            totalPages: content.pages.length,
            timestamp: content.savedAt || new Date().toISOString(),
            clickBeforeCapture: content.clickBeforeCapture || null,
            crawlResult,
            restoredFrom: path.basename(fp)
          });
        } catch (err) {
          console.warn(`[CrawlController] Failed to rehydrate ${fp}: ${err.message}`);
        }
      }
      if (this.crawlCache.length > 0) {
        console.log(`[CrawlController] Rehydrated ${this.crawlCache.length} crawl(s) from savedCrawls/`);
      }
    } catch (err) {
      console.warn('[CrawlController] Rehydration skipped:', err.message);
    }
  }

  /**
   * Build a cache key from URL + relevant options
   * @private
   */
  _cacheKey(url, options = {}) {
    const parts = [url, options.clickBeforeCapture || '', options.auth?.loginUrl || ''];
    return crypto.createHash('md5').update(parts.join('|')).digest('hex');
  }

  /**
   * Store crawl result in cache (LRU, max 5)
   * @private
   */
  _cachePut(key, url, crawlResult, options) {
    const pages = crawlResult?.pages || [];
    const firstPage = pages[0] || {};
    const totalElementCount = pages.reduce((sum, p) => sum + (p.interactiveElements?.length || 0), 0);
    const totalFormCount = pages.reduce((sum, p) => sum + (p.forms?.length || 0), 0);
    // Remove existing entry with same key
    this.crawlCache = this.crawlCache.filter(c => c.key !== key);
    // Add to front
    this.crawlCache.unshift({
      key,
      url,
      title: firstPage.title || url,
      elementCount: totalElementCount,
      firstPageElementCount: firstPage.interactiveElements?.length || 0,
      formCount: totalFormCount,
      totalPages: pages.length,
      timestamp: new Date().toISOString(),
      clickBeforeCapture: options.clickBeforeCapture || null,
      crawlResult
    });
    // Trim to max size
    if (this.crawlCache.length > MAX_CACHE_SIZE) {
      this.crawlCache = this.crawlCache.slice(0, MAX_CACHE_SIZE);
    }
  }

  /**
   * Get cached crawl by key
   * @private
   */
  _cacheGet(key) {
    return this.crawlCache.find(c => c.key === key) || null;
  }

  /** Reload screenshot base64 from uploads/ when cache only has filename/path. */
  _ensurePageDataForVision(pageData) {
    if (!pageData) return pageData;
    const shot = ensureScreenshotForVision(pageData.screenshot);
    if (shot) return { ...pageData, screenshot: shot };
    return pageData;
  }

  /**
   * Crawl a URL or return cached result
   * @private
   */
  async _crawlOrCache(url, options = {}) {
    const key = this._cacheKey(url, options);
    const cached = this._cacheGet(key);
    if (cached) {
      console.log('[CrawlController] Cache HIT for', url);
      const cachedPages = cached.crawlResult?.pages || (cached.pageData ? [cached.pageData] : []);
      return {
        crawlResult: { pages: cachedPages, totalPages: cachedPages.length },
        pageData: cachedPages[0] || null,
        fromCache: true,
        cacheKey: key
      };
    }
    console.log('[CrawlController] Cache MISS for', url, '— crawling...');
    const crawlResult = await this.crawler.crawlPage(url, { ...options, maxDepth: options.maxDepth ?? 1 });
    const pageData = crawlResult?.pages?.[0] || null;
    if (crawlResult?.pages?.length) {
      this._cachePut(key, url, crawlResult, options);
    }
    return { crawlResult, pageData, fromCache: false, cacheKey: key };
  }

  /**
   * POST /api/crawl/page
   * Crawl a single page: collect DOM, accessibility tree, screenshot
   */
  crawlPage = async (req, res, next) => {
    try {
      const { url, options } = req.body;

      if (!url) {
        return res.status(400).json({ success: false, error: 'URL is required' });
      }

      const { crawlResult, pageData, fromCache, cacheKey } = await this._crawlOrCache(url, options || {});

      if (!pageData) {
        return res.status(500).json({ success: false, error: 'Failed to crawl page' });
      }

      res.json({
        success: true,
        data: {
          pages: [{
            ...pageData,
            screenshot: { path: pageData.screenshot.path, filename: pageData.screenshot.filename }
          }, ...(crawlResult?.pages || []).slice(1).map((p) => ({
            ...p,
            screenshot: { path: p.screenshot.path, filename: p.screenshot.filename }
          }))],
          fromCache,
          cacheKey
        }
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/crawl/analyze
   * Crawl a page AND send screenshot + DOM to GPT-4o vision for selector/workflow analysis
   */
  analyzePageSelectors = async (req, res, next) => {
    try {
      const { url, intent, options, cacheKey: requestedCacheKey, pageUrl } = req.body;

      if (!url) {
        return res.status(400).json({ success: false, error: 'URL is required' });
      }

      // Use cached crawl if cacheKey provided, otherwise crawl (with auto-cache)
      let pageData, fromCache;
      const pickPage = (pages = []) => {
        if (!pages.length) return null;
        if (pageUrl) {
          const match = pages.find((p) => p.url === pageUrl);
          if (match) return match;
        }
        return pages[0];
      };
      if (requestedCacheKey) {
        const cached = this._cacheGet(requestedCacheKey);
        if (cached) {
          const cachedPages = cached.crawlResult?.pages || (cached.pageData ? [cached.pageData] : []);
          pageData = pickPage(cachedPages);
          fromCache = true;
        }
      }
      if (!pageData) {
        const result = await this._crawlOrCache(url, options || {});
        pageData = pickPage(result.crawlResult?.pages || (result.pageData ? [result.pageData] : [])) || result.pageData;
        fromCache = result.fromCache;
      }

      if (!pageData) {
        return res.status(500).json({ success: false, error: 'Failed to crawl page' });
      }

      pageData = this._ensurePageDataForVision(pageData);

      // Step 2: Send to GPT-4o vision for analysis
      const analysis = await this.llm.analyzePageForSelectors(pageData, intent);

      res.json({
        success: true,
        data: {
          page: {
            url: pageData.url,
            title: pageData.title,
            screenshot: pageData.screenshot.filename,
            elementCount: pageData.interactiveElements.length,
            formCount: pageData.forms.length
          },
          analysis: analysis.parsed || analysis.content,
          usage: analysis.usage,
          fromCache
        }
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * POST /api/crawl/workflow
   * Crawl multiple pages and detect end-to-end workflows
   */
  detectWorkflow = async (req, res, next) => {
    try {
      const { url, intent, options } = req.body;

      if (!url) {
        return res.status(400).json({ success: false, error: 'URL is required' });
      }

      // Step 1: Crawl with depth to discover linked pages
      const crawlResult = await this.crawler.crawlPage(url, { ...options, maxDepth: 1 });

      const pagesForVision = (crawlResult.pages || []).map((p) => this._ensurePageDataForVision(p));

      // Step 2: Analyze workflows across all crawled pages
      const analysis = await this.llm.detectApplicationWorkflow(pagesForVision, intent);

      res.json({
        success: true,
        data: {
          crawledPages: crawlResult.pages.map(p => ({
            url: p.url,
            title: p.title,
            screenshot: p.screenshot.filename,
            elementCount: p.interactiveElements.length
          })),
          workflows: analysis.parsed || analysis.content,
          usage: analysis.usage
        }
      });
    } catch (error) {
      next(error);
    }
  };
  /**
   * POST /api/crawl/generate-page-object
   * Crawl a page, analyze selectors, and generate a POM page class
   * that follows the framework's existing pattern
   */
  generatePageObject = async (req, res, next) => {
    try {
      const { url, pageName, intent, frameworkName, options, cacheKey: requestedCacheKey } = req.body;

      if (!url || !pageName) {
        return res.status(400).json({ success: false, error: 'url and pageName are required' });
      }

      // Use cached crawl if cacheKey provided, otherwise crawl (with auto-cache)
      let pageData, fromCache;
      if (requestedCacheKey) {
        const cached = this._cacheGet(requestedCacheKey);
        if (cached) {
          pageData = cached.crawlResult?.pages?.[0] || cached.pageData || null;
          fromCache = true;
        }
      }
      if (!pageData) {
        const result = await this._crawlOrCache(url, options || {});
        pageData = result.pageData;
        fromCache = result.fromCache;
      }

      if (!pageData) {
        return res.status(500).json({ success: false, error: 'Failed to crawl page' });
      }

      pageData = this._ensurePageDataForVision(pageData);

      // Step 2: Get framework context if available
      let frameworkContext = null;
      if (frameworkName) {
        const fwDir = path.join(__dirname, '../../frameworks', frameworkName);
        if (fs.existsSync(fwDir)) {
          frameworkContext = this._getFrameworkContext(fwDir);
        }
      }

      // Step 3: Generate page object using AI or heuristic
      const pageObject = await this.llm.generatePageObject(pageData, pageName, intent, frameworkContext);

      // Step 4: Parse the generated content
      const analysis = await this.llm.analyzePageForSelectors(pageData, intent);

      const normalizedPO = FrameworkController.normalizeGeneratedPageObject(pageObject);

      let savedToFramework = null;
      let saveError = null;
      if (frameworkName) {
        if (!normalizedPO.pageContent) {
          saveError = 'Generated page had no TypeScript content to save. Try again or use a shorter page name.';
        } else {
          try {
            const fc = new FrameworkController();
            savedToFramework = fc.writePageToFramework(frameworkName, {
              pageName,
              className: normalizedPO.className || FrameworkController.pageNameToClassName(pageName),
              content: normalizedPO.pageContent,
              locators: normalizedPO.locators,
              parentClass: normalizedPO.parentClass
            });
          } catch (err) {
            saveError = err.message;
          }
        }
      }

      res.json({
        success: true,
        data: {
          page: {
            url: pageData.url,
            title: pageData.title,
            screenshot: pageData.screenshot.filename,
            elementCount: pageData.interactiveElements.length,
            formCount: pageData.forms.length
          },
          pageObject: {
            ...normalizedPO,
            className: normalizedPO.className || FrameworkController.pageNameToClassName(pageName)
          },
          savedToFramework,
          saveError,
          analysis: analysis.parsed || analysis.content,
          usage: pageObject.usage,
          domMismatch: normalizedPO.domMismatch,
          domMismatchReason: normalizedPO.domMismatchReason || null,
          fromCache
        }
      });
    } catch (error) {
      next(error);
    }
  };

  /**
   * Read framework context for AI prompt
   * @private
   */
  _getFrameworkContext(fwDir) {
    const context = {};

    // Read locators.ts
    const locatorsFile = path.join(fwDir, 'pages', 'locators.ts');
    if (fs.existsSync(locatorsFile)) {
      context.locators = fs.readFileSync(locatorsFile, 'utf-8');
    }

    // Read wrapper
    const wrapperFile = path.join(fwDir, 'utility', 'playwrightWrapper.ts');
    if (fs.existsSync(wrapperFile)) {
      context.wrapper = fs.readFileSync(wrapperFile, 'utf-8');
    }

    // Read fixtures
    const fixturesFile = path.join(fwDir, 'utility', 'customFixtures.ts');
    if (fs.existsSync(fixturesFile)) {
      context.fixtures = fs.readFileSync(fixturesFile, 'utf-8');
    }

    // Read existing page files for pattern reference
    const pagesDir = path.join(fwDir, 'pages');
    if (fs.existsSync(pagesDir)) {
      const pageFiles = fs.readdirSync(pagesDir).filter(f => f.endsWith('.ts') && f !== 'locators.ts');
      context.existingPages = {};
      for (const f of pageFiles.slice(0, 3)) { // Limit for token budget
        context.existingPages[f] = fs.readFileSync(path.join(pagesDir, f), 'utf-8');
      }
    }

    // Read existing tests for pattern reference
    const testsDir = path.join(fwDir, 'tests');
    if (fs.existsSync(testsDir)) {
      const testFiles = fs.readdirSync(testsDir).filter(f => f.endsWith('.ts'));
      context.existingTests = {};
      for (const f of testFiles.slice(0, 2)) {
        context.existingTests[f] = fs.readFileSync(path.join(testsDir, f), 'utf-8');
      }
    }

    return context;
  }

  /**
   * POST /api/crawl/save
   * Persist a cached crawl to disk as a JSON artifact for later reuse.
   * Body: { cacheKey, name? }
   */
  saveCrawl = async (req, res) => {
    try {
      const { cacheKey, name } = req.body || {};
      if (!cacheKey) {
        return res.status(400).json({ success: false, error: 'cacheKey is required' });
      }
      const cached = this._cacheGet(cacheKey);
      if (!cached) {
        return res.status(404).json({ success: false, error: 'Cache entry not found' });
      }

      const saveDir = path.join(__dirname, '../../data/savedCrawls');
      if (!fs.existsSync(saveDir)) {
        fs.mkdirSync(saveDir, { recursive: true });
      }

      const safeName = (name || cached.title || 'crawl')
        .toString()
        .replace(/[^a-zA-Z0-9-_]+/g, '_')
        .slice(0, 60) || 'crawl';
      const filename = `${Date.now()}_${safeName}.json`;
      const filepath = path.join(saveDir, filename);

      const pages = (cached.crawlResult?.pages || (cached.pageData ? [cached.pageData] : [])).map((p) => ({
        url: p.url,
        title: p.title,
        metadata: p.metadata,
        accessibilityTree: p.accessibilityTree,
        interactiveElements: p.interactiveElements,
        forms: p.forms,
        navigation: p.navigation,
        screenshot: p.screenshot ? { path: p.screenshot.path, filename: p.screenshot.filename } : null,
        timestamp: p.timestamp
      }));

      const payload = {
        key: cached.key,
        url: cached.url,
        title: cached.title,
        name: safeName,
        clickBeforeCapture: cached.clickBeforeCapture,
        savedAt: new Date().toISOString(),
        totalPages: pages.length,
        pages
      };

      fs.writeFileSync(filepath, JSON.stringify(payload, null, 2), 'utf-8');

      let ragResult = null;
      if (isRagIndexingAvailable()) {
        try {
          ragResult = await this.rag.buildIndex(filename);
        } catch (err) {
          console.warn('[CrawlController] Auto RAG index failed:', err.message);
          ragResult = { error: err.message };
        }
      }

      res.json({
        success: true,
        data: {
          filename,
          filepath,
          totalPages: pages.length,
          savedAt: payload.savedAt,
          name: safeName,
          rag: ragResult
        }
      });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  };

  /**
   * POST /api/crawl/rag/index
   * Build or rebuild a RAG index for a saved crawl file.
   * Body: { filename }
   */
  buildRagIndex = async (req, res) => {
    try {
      const { filename } = req.body || {};
      if (!filename) return res.status(400).json({ success: false, error: 'filename is required' });
      const result = await this.rag.buildIndex(filename);
      res.json({ success: true, data: result });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  };

  /**
   * POST /api/crawl/rag/query
   * Query RAG for relevant elements / locator candidates.
   * Body: { query, indexFilename?, topK?, pageUrl? }
   */
  queryRag = async (req, res) => {
    try {
      const { query, indexFilename, topK, pageUrl } = req.body || {};
      if (!query) return res.status(400).json({ success: false, error: 'query is required' });
      const results = await this.rag.query(query, { indexFilename, topK, pageUrl });
      res.json({ success: true, data: results });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  };

  /**
   * GET /api/crawl/rag/indexes
   * List available RAG indexes.
   */
  listRagIndexes = async (req, res) => {
    try {
      res.json({ success: true, data: this.rag.listIndexes() });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  };

  /**
   * GET /api/crawl/rag/chunks?indexFilename=<file>
   * Return all per-element chunks (without embeddings) from a RAG index.
   * Used by the frontend to source locator preview directly from the indexed DOM.
   */
  getRagChunks = async (req, res) => {
    try {
      const { indexFilename } = req.query || {};
      if (!indexFilename) {
        return res.status(400).json({ success: false, error: 'indexFilename query parameter is required' });
      }
      const data = this.rag.getIndexChunks(indexFilename);
      res.json({ success: true, data });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  };

  /**
   * GET /api/crawl/saved
   * List saved crawl artifacts from disk.
   */
  listSavedCrawls = async (req, res) => {
    try {
      const saveDir = path.join(__dirname, '../../data/savedCrawls');
      if (!fs.existsSync(saveDir)) {
        return res.json({ success: true, data: [] });
      }
      const files = fs.readdirSync(saveDir).filter((f) => f.endsWith('.json'));
      const items = files.map((f) => {
        const full = path.join(saveDir, f);
        try {
          const content = JSON.parse(fs.readFileSync(full, 'utf-8'));
          return {
            filename: f,
            url: content.url,
            title: content.title,
            name: content.name,
            totalPages: content.totalPages,
            savedAt: content.savedAt
          };
        } catch {
          return { filename: f, error: 'Corrupt file' };
        }
      }).sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || ''));
      res.json({ success: true, data: items });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  };

  /**
   * GET /api/crawl/cache/:key
   * Get full cached crawl result (including all pages) by cache key.
   */
  getCacheEntry = async (req, res) => {
    const { key } = req.params;
    const cached = this._cacheGet(key);
    if (!cached) {
      return res.status(404).json({ success: false, error: 'Cache entry not found' });
    }
    const pages = (cached.crawlResult?.pages || (cached.pageData ? [cached.pageData] : [])).map((p) => ({
      ...p,
      screenshot: p.screenshot ? { path: p.screenshot.path, filename: p.screenshot.filename } : null
    }));
    res.json({
      success: true,
      data: {
        key: cached.key,
        url: cached.url,
        title: cached.title,
        clickBeforeCapture: cached.clickBeforeCapture,
        timestamp: cached.timestamp,
        pages,
        totalPages: pages.length,
        cacheKey: cached.key
      }
    });
  };

  /**
   * GET /api/crawl/cache
   * List cached crawl results (metadata only, no full pageData)
   */
  listCache = async (req, res) => {
    const items = this.crawlCache.map(c => ({
      key: c.key,
      url: c.url,
      title: c.title,
      elementCount: c.elementCount,
      firstPageElementCount: c.firstPageElementCount ?? c.elementCount,
      formCount: c.formCount,
      totalPages: c.totalPages || 0,
      clickBeforeCapture: c.clickBeforeCapture,
      timestamp: c.timestamp,
      restoredFrom: c.restoredFrom || null
    }));
    res.json({ success: true, data: items });
  };

  /**
   * DELETE /api/crawl/cache
   * Clear crawl cache
   */
  clearCache = async (req, res) => {
    this.crawlCache = [];
    res.json({ success: true, message: 'Cache cleared' });
  };
}

module.exports = CrawlController;
