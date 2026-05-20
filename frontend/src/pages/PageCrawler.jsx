import { useState, useEffect } from 'react';
import { crawlService, frameworkService, settingsService } from '../services/api';
import { useApp } from '../context/AppContext';

const PageCrawler = () => {
  const { dispatch } = useApp();
  const [url, setUrl] = useState('');
  const [intent, setIntent] = useState('');
  const [activeTab, setActiveTab] = useState('crawl');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [crawlResult, setCrawlResult] = useState(null);
  const [analysisResult, setAnalysisResult] = useState(null);

  // Page Object generation state
  const [pageName, setPageName] = useState('');
  const [pageObjectResult, setPageObjectResult] = useState(null);
  const [frameworks, setFrameworks] = useState([]);
  const [selectedFramework, setSelectedFramework] = useState('');
  const [savingPage, setSavingPage] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(null);

  // Authentication state
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authLoginUrl, setAuthLoginUrl] = useState('');
  const [authUsername, setAuthUsername] = useState('');
  const [authPassword, setAuthPassword] = useState('');

  // Pre-crawl interaction
  const [clickBeforeCapture, setClickBeforeCapture] = useState('');

  // Crawl cache
  const [crawlCacheList, setCrawlCacheList] = useState([]);
  const [activeCacheKey, setActiveCacheKey] = useState(null);

  // Save locators state
  const [selectedLocators, setSelectedLocators] = useState({});
  const [savingLocators, setSavingLocators] = useState(false);
  const [locatorSaveResult, setLocatorSaveResult] = useState(null);

  // Save crawl artifact state
  const [crawlSaveName, setCrawlSaveName] = useState('');
  const [savingCrawl, setSavingCrawl] = useState(false);
  const [crawlSaveResult, setCrawlSaveResult] = useState(null);

  // RAG indexes
  const [ragIndexes, setRagIndexes] = useState([]);
  const [rebuildingRag, setRebuildingRag] = useState(null);

  /** From GET /api/settings/capabilities — explains why only "Crawl" works without Azure. */
  const [capabilities, setCapabilities] = useState(null);

  // Load frameworks and cache on mount
  useEffect(() => {
    loadFrameworks();
    loadCrawlCache();
    loadRagIndexes();
    loadCapabilities();
  }, []);

  const loadCapabilities = async () => {
    try {
      const res = await settingsService.getCapabilities();
      setCapabilities(res.data?.data || null);
    } catch {
      setCapabilities(null);
    }
  };

  const loadRagIndexes = async () => {
    try {
      const response = await crawlService.listRagIndexes();
      setRagIndexes(response.data.data || []);
    } catch {
      // silently fail
    }
  };

  const handleRebuildRagIndex = async (filename) => {
    setRebuildingRag(filename);
    setError(null);
    try {
      await crawlService.buildRagIndex(filename);
      await loadRagIndexes();
    } catch (err) {
      const errData = err.response?.data?.error;
      setError(typeof errData === 'string' ? errData : errData?.message || 'Failed to build RAG index.');
    } finally {
      setRebuildingRag(null);
    }
  };

  const loadFrameworks = async () => {
    try {
      const response = await frameworkService.listFrameworks();
      const fws = response.data.data || [];
      setFrameworks(fws);
      if (fws.length > 0) setSelectedFramework(fws[0].name);
    } catch {
      // silently fail
    }
  };

  const loadCrawlCache = async () => {
    try {
      const response = await crawlService.listCache();
      setCrawlCacheList(response.data.data || []);
    } catch {
      // silently fail
    }
  };

  const handleClearCache = async () => {
    try {
      await crawlService.clearCache();
      setCrawlCacheList([]);
      setActiveCacheKey(null);
    } catch {
      // silently fail
    }
  };

  const handleSelectCachedCrawl = async (item) => {
    setUrl(item.url);
    setActiveCacheKey(item.key);
    if (item.clickBeforeCapture) setClickBeforeCapture(item.clickBeforeCapture);
    setLoading(true);
    setError(null);
    try {
      const response = await crawlService.getCacheEntry(item.key);
      const fullEntry = response.data.data;
      setCrawlResult({
        pages: fullEntry.pages || [],
        totalPages: fullEntry.totalPages || 0,
        fromCache: true,
        cacheKey: fullEntry.cacheKey
      });
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: {
          url: item.url,
          cacheKey: item.key,
          intent,
          options: _buildAuthOptions(),
          crawl: {
            pages: fullEntry.pages || [],
            totalPages: fullEntry.totalPages || 0,
            cacheKey: fullEntry.cacheKey
          }
        }
      });
    } catch (err) {
      const errData = err.response?.data?.error;
      setError(typeof errData === 'string' ? errData : errData?.message || 'Failed to load cached crawl.');
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: {
          url: item.url,
          cacheKey: item.key,
          intent,
          options: _buildAuthOptions()
        }
      });
    } finally {
      setLoading(false);
    }
  };

  const _buildAuthOptions = () => {
    const opts = {};
    if (authEnabled && authLoginUrl.trim() && authUsername.trim()) {
      opts.auth = {
        type: 'form',
        loginUrl: authLoginUrl.trim(),
        username: authUsername.trim(),
        password: authPassword
      };
    }
    if (clickBeforeCapture.trim()) {
      opts.clickBeforeCapture = clickBeforeCapture.trim();
    }
    return opts;
  };

  const handleAnalyze = async () => {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    setAnalysisResult(null);
    setSelectedLocators({});
    setLocatorSaveResult(null);

    try {
      const response = await crawlService.analyzeSelectors(url, intent, _buildAuthOptions(), activeCacheKey);
      setAnalysisResult(response.data.data);
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: {
          url,
          cacheKey: activeCacheKey || null,
          intent,
          options: _buildAuthOptions(),
          analysis: response.data.data
        }
      });
      loadCrawlCache();
    } catch (err) {
      const errData = err.response?.data?.error;
      setError(typeof errData === 'string' ? errData : errData?.message || 'Analysis failed. Check the URL and try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleDetectWorkflow = async () => {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    setAnalysisResult(null);

    try {
      const response = await crawlService.detectWorkflow(url, intent, _buildAuthOptions());
      setAnalysisResult(response.data.data);
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: {
          url,
          cacheKey: activeCacheKey || null,
          intent,
          options: _buildAuthOptions(),
          workflow: response.data.data
        }
      });
      loadCrawlCache();
    } catch (err) {
      const errData = err.response?.data?.error;
      setError(typeof errData === 'string' ? errData : errData?.message || 'Workflow detection failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleCrawlOnly = async () => {
    if (!url.trim()) return;
    setLoading(true);
    setError(null);
    setCrawlResult(null);

    try {
      const response = await crawlService.crawlPage(url, _buildAuthOptions());
      setCrawlResult(response.data.data);
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: {
          url,
          cacheKey: response.data.data?.cacheKey || activeCacheKey || null,
          intent,
          options: _buildAuthOptions(),
          crawl: response.data.data
        }
      });
      loadCrawlCache();
    } catch (err) {
      const errData = err.response?.data?.error;
      setError(typeof errData === 'string' ? errData : errData?.message || 'Crawl failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGeneratePageObject = async () => {
    if (!url.trim() || !pageName.trim()) return;
    setLoading(true);
    setError(null);
    setPageObjectResult(null);
    setSaveSuccess(null);

    try {
      if (!selectedFramework) {
        setError('Select a framework before generating a page object.');
        setLoading(false);
        return;
      }
      const response = await crawlService.generatePageObject(url, pageName, intent, selectedFramework, _buildAuthOptions(), activeCacheKey);
      const data = response.data.data || {};
      setPageObjectResult(data);
      if (data.saveError) {
        setError(data.saveError);
      } else if (data.savedToFramework?.filename) {
        setSaveSuccess(data.savedToFramework);
      }
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: {
          url,
          cacheKey: activeCacheKey || null,
          intent,
          options: _buildAuthOptions(),
          pageObject: data
        }
      });
      loadCrawlCache();
    } catch (err) {
      const errData = err.response?.data?.error;
      setError(typeof errData === 'string' ? errData : errData?.message || 'Page object generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSavePageToFramework = async () => {
    if (!pageObjectResult || !selectedFramework) return;
    if (pageObjectResult.savedToFramework?.filepath) {
      setSaveSuccess(pageObjectResult.savedToFramework);
      return;
    }
    setSavingPage(true);
    setSaveSuccess(null);

    try {
      const po = pageObjectResult.pageObject || pageObjectResult;
      const className = po.className || pageName;
      const content = po.pageContent || '';
      if (!content.trim()) {
        setError('No generated TypeScript to save. Generate the page object again.');
        return;
      }
      const locators = po.locators || {};
      const parentClass = po.parentClass || null;

      const response = await frameworkService.savePage(
        selectedFramework,
        pageName,
        className,
        content,
        locators,
        parentClass
      );
      setSaveSuccess(response.data.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save page object');
    } finally {
      setSavingPage(false);
    }
  };

  const handleSaveCrawl = async () => {
    const keyToSave = activeCacheKey || crawlResult?.cacheKey;
    if (!keyToSave) {
      setError('Crawl a page first (or select a recent crawl) before saving.');
      return;
    }
    setSavingCrawl(true);
    setCrawlSaveResult(null);
    setError(null);
    try {
      const response = await crawlService.saveCrawl(keyToSave, crawlSaveName.trim() || undefined);
      setCrawlSaveResult(response.data.data);
      loadRagIndexes();
    } catch (err) {
      const errData = err.response?.data?.error;
      setError(typeof errData === 'string' ? errData : errData?.message || 'Failed to save crawl.');
    } finally {
      setSavingCrawl(false);
    }
  };

  const toggleLocatorSelection = (key) => {
    setSelectedLocators(prev => ({ ...prev, [key]: !prev[key] }));
  };

  const selectAllLocators = (fields) => {
    const all = {};
    fields.forEach(f => {
      all[f.key] = true;
    });
    setSelectedLocators(all);
  };

  const deselectAllLocators = () => {
    setSelectedLocators({});
  };

  /**
   * Extract selectors from formFlows into a flat list for the save table
   */
  const getFormFlowLocators = () => {
    if (!analysis?.formFlows?.length) return [];
    const locators = [];
    analysis.formFlows.forEach(form => {
      (form.fields || []).forEach(field => {
        if (field.selector) {
          const key = (field.label || field.name || '').replace(/[^a-zA-Z0-9]/g, '') + 'Input';
          locators.push({ key, label: field.label || field.name, selector: field.selector, type: field.type, testData: field.testData, formName: form.formName });
        }
      });
      if (form.submitSelector) {
        const key = (form.formName || 'form').replace(/[^a-zA-Z0-9]/g, '') + 'Submit';
        locators.push({ key, label: `${form.formName || 'Form'} Submit`, selector: form.submitSelector, type: 'submit', testData: null, formName: form.formName });
      }
    });
    return locators;
  };

  const handleSaveLocators = async () => {
    if (!selectedFramework) return;
    setSavingLocators(true);
    setLocatorSaveResult(null);

    const formLocators = getFormFlowLocators();
    const locatorsToSave = {};
    formLocators.forEach(f => {
      if (selectedLocators[f.key]) {
        locatorsToSave[f.key] = f.selector;
      }
    });

    if (Object.keys(locatorsToSave).length === 0) {
      setError('No locators selected. Check the boxes next to the selectors you want to save.');
      setSavingLocators(false);
      return;
    }

    try {
      const pName = analysis.pagePurpose || url;
      const response = await frameworkService.saveLocators(selectedFramework, pName, locatorsToSave);
      setLocatorSaveResult(response.data.data);
    } catch (err) {
      setError(err.response?.data?.error || 'Failed to save locators');
    } finally {
      setSavingLocators(false);
    }
  };

  const analysis = analysisResult?.analysis;
  const workflows = analysisResult?.workflows;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Page Crawler</h1>
        <p className="text-gray-500 mt-1">
          Crawl once and cache only what is needed for automation. Continue selector/workflow/page creation in Plan Automation.
        </p>
      </div>

      {capabilities && !capabilities.azureChatConfigured && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <p className="font-medium">Only “Crawl Page” works until Azure OpenAI is configured</p>
          <p className="mt-1 text-amber-900/90">
            DOM crawling uses Playwright and does not call Azure. Selector analysis, workflow detection, page-object generation, script generation, and self-healing all need{' '}
            <code className="bg-white/80 px-1 rounded">AZURE_OPENAI_API_KEY</code>, <code className="bg-white/80 px-1 rounded">AZURE_OPENAI_ENDPOINT</code>, and{' '}
            <code className="bg-white/80 px-1 rounded">AZURE_OPENAI_CHAT_DEPLOYMENT</code> in <code className="bg-white/80 px-1 rounded">backend/.env</code>, then restart the backend.
            See <code className="bg-white/80 px-1 rounded">docs/AZURE_OPENAI.md</code>.
          </p>
        </div>
      )}

      {capabilities && capabilities.azureChatConfigured && !capabilities.azureEmbeddingsConfigured && (
        <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
          <p className="font-medium">RAG / reindex needs an embeddings deployment</p>
          <p className="mt-1 text-sky-900/90">
            Saving a crawl and building a locator index call Azure embeddings. Set <code className="bg-white/80 px-1 rounded">AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT</code> or{' '}
            <code className="bg-white/80 px-1 rounded">AZURE_OPENAI_EMBEDDING_DEPLOYMENT</code> (and a valid key for your endpoint), then restart the backend.
          </p>
        </div>
      )}

      {/* Recent Crawls Cache */}
      {crawlCacheList.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-gray-700">📦 Recent Crawls <span className="text-gray-400 font-normal">({crawlCacheList.length}/5 — reuse to skip re-crawling)</span></h3>
            <button
              onClick={handleClearCache}
              className="text-xs text-red-500 hover:text-red-700 px-2 py-1 rounded hover:bg-red-50"
            >
              Clear All
            </button>
          </div>
          <div className="space-y-2">
            {crawlCacheList.map((item) => (
              <button
                key={item.key}
                onClick={() => handleSelectCachedCrawl(item)}
                className={`w-full text-left p-3 rounded-lg border transition-colors text-xs ${
                  activeCacheKey === item.key
                    ? 'border-brand-500 bg-brand-50 ring-1 ring-brand-300'
                    : 'border-gray-200 hover:border-brand-300 hover:bg-gray-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-medium text-gray-800 truncate">{item.title || item.url}</span>
                  {activeCacheKey === item.key && <span className="text-brand-600 font-semibold text-[10px]">SELECTED</span>}
                </div>
                <div className="flex items-center gap-3 mt-1 text-gray-500">
                  <span className="truncate max-w-xs">{item.url}</span>
                  <span>
                    {item.elementCount} elements
                    {item.totalPages > 1 && (
                      <span className="text-gray-400">
                        {' '}({item.firstPageElementCount ?? item.elementCount} on first page, {item.totalPages} pages)
                      </span>
                    )}
                  </span>
                  <span>{item.formCount} forms</span>
                  {item.clickBeforeCapture && <span className="text-brand-500">click: {item.clickBeforeCapture}</span>}
                  <span className="ml-auto text-gray-400">{new Date(item.timestamp).toLocaleTimeString()}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* RAG Indexes */}
      {ragIndexes.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-gray-700">
              🧠 RAG Indexes <span className="text-gray-400 font-normal">({ragIndexes.length} — used for locator generation & self-healing)</span>
            </h3>
          </div>
          <div className="space-y-2">
            {ragIndexes.map((item) => (
              <div key={item.filename} className="flex items-center justify-between p-3 rounded-lg border border-gray-200 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-gray-800 truncate">{item.source || item.filename}</p>
                  <div className="flex items-center gap-3 mt-1 text-gray-500">
                    <span>{item.totalChunks} elements indexed</span>
                    <span>model: {item.embeddingModel}</span>
                    {item.createdAt && <span className="ml-auto text-gray-400">{new Date(item.createdAt).toLocaleString()}</span>}
                  </div>
                </div>
                <button
                  onClick={() => handleRebuildRagIndex(item.source || item.filename.replace(/\.index\.json$/i, '.json'))}
                  disabled={rebuildingRag === item.filename}
                  className="ml-3 px-3 py-1.5 text-[11px] bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50 font-medium"
                >
                  {rebuildingRag === item.filename ? 'Re-indexing...' : 'Re-index'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Input */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Target URL</label>
          <input
            type="url"
            value={url}
            onChange={(e) => { setUrl(e.target.value); setActiveCacheKey(null); }}
            placeholder="https://your-app.com/login"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Intent (optional)</label>
          <input
            type="text"
            value={intent}
            onChange={(e) => setIntent(e.target.value)}
            placeholder="e.g. Test the login flow, Automate checkout process"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
          />
        </div>

        {/* Authentication Toggle */}
        <div className="border border-gray-200 rounded-lg">
          <button
            type="button"
            onClick={() => setAuthEnabled(!authEnabled)}
            className="w-full flex items-center justify-between px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 rounded-lg"
          >
            <span>🔐 Login Before Crawl {authEnabled && authLoginUrl ? '(enabled)' : ''}</span>
            <span className="text-gray-400">{authEnabled ? '▲' : '▼'}</span>
          </button>
          {authEnabled && (
            <div className="px-4 pb-4 space-y-3 border-t border-gray-200 pt-3">
              <p className="text-xs text-gray-500">For pages behind authentication — the crawler will log in first, then navigate to the target URL.</p>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Login Page URL</label>
                <input
                  type="url"
                  value={authLoginUrl}
                  onChange={(e) => setAuthLoginUrl(e.target.value)}
                  placeholder="https://your-app.com/login"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Username / Email</label>
                  <input
                    type="text"
                    value={authUsername}
                    onChange={(e) => setAuthUsername(e.target.value)}
                    placeholder="admin@example.com"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Password</label>
                  <input
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Pre-crawl interaction */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Click Before Capture <span className="text-gray-400 font-normal">(optional)</span></label>
          <input
            type="text"
            value={clickBeforeCapture}
            onChange={(e) => setClickBeforeCapture(e.target.value)}
            placeholder="e.g. Add New Tenant, #openModal, button:has-text('Create')"
            className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
          />
          <p className="text-xs text-gray-400 mt-1">Button text or CSS selector to click before capturing the page (opens modals/forms)</p>
        </div>

        <button
          onClick={handleCrawlOnly}
          disabled={loading || !url.trim()}
          className="w-full py-3 bg-brand-600 text-white rounded-xl hover:bg-brand-700 disabled:opacity-50 font-semibold transition-colors"
        >
          {loading ? '⏳ Crawling...' : `🕷️ Crawl Page${activeCacheKey ? ' (refresh cache)' : ''}`}
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">{error}</div>
      )}

      {/* Raw Crawl Results */}
      {crawlResult && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-gray-800">
              Crawl Results ({crawlResult.totalPages} pages)
            </h3>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={crawlSaveName}
                onChange={(e) => setCrawlSaveName(e.target.value)}
                placeholder="Save name (optional)"
                className="px-3 py-1.5 border border-gray-300 rounded-lg text-xs focus:ring-2 focus:ring-brand-500 focus:border-transparent"
              />
              <button
                onClick={handleSaveCrawl}
                disabled={savingCrawl || (!activeCacheKey && !crawlResult?.cacheKey)}
                className="px-3 py-1.5 text-xs bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 font-medium"
              >
                {savingCrawl ? '💾 Saving...' : '💾 Save Crawl'}
              </button>
            </div>
          </div>
          {crawlSaveResult && (
            <div className="mb-3 bg-green-50 border border-green-200 text-green-700 rounded-lg px-3 py-2 text-xs">
              ✅ Saved crawl to <code className="bg-white px-1 py-0.5 rounded">{crawlSaveResult.filename}</code> ({crawlSaveResult.totalPages} pages)
            </div>
          )}
          <p className="text-xs text-gray-500 mb-3">This crawl is cached and can now be reused in Plan Automation without re-crawling.</p>
          {crawlResult.pages.map((page, i) => (
            <div key={i} className="mb-4 p-4 bg-gray-50 rounded-lg">
              <p className="font-medium text-gray-900">{page.title}</p>
              <p className="text-xs text-gray-500 mb-2">{page.url}</p>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 bg-white rounded text-xs">
                  <p className="font-bold text-brand-700">{page.interactiveElements?.length || 0}</p>
                  <p className="text-gray-500">Elements</p>
                </div>
                <div className="p-2 bg-white rounded text-xs">
                  <p className="font-bold text-brand-700">{page.forms?.length || 0}</p>
                  <p className="text-gray-500">Forms</p>
                </div>
                <div className="p-2 bg-white rounded text-xs">
                  <p className="font-bold text-brand-700">{page.navigation?.links?.length || 0}</p>
                  <p className="text-gray-500">Nav Links</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

    </div>
  );
};

export default PageCrawler;
