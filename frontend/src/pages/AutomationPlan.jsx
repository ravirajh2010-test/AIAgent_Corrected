import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { automationService, requirementsService, frameworkService, crawlService } from '../services/api';

const AutomationPlan = () => {
  const { state, dispatch } = useApp();
  const [planning, setPlanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [manualRequirements, setManualRequirements] = useState('');
  const [savedRequirements, setSavedRequirements] = useState([]);
  const [loadingReqs, setLoadingReqs] = useState(true);
  const [identifiedPages, setIdentifiedPages] = useState(null);
  const [addingToCode, setAddingToCode] = useState({});
  const [addedPages, setAddedPages] = useState({});
  const [frameworks, setFrameworks] = useState([]);
  const [selectedFramework, setSelectedFramework] = useState('');
  const [editingPage, setEditingPage] = useState(null); // index of page being edited
  const [crawlPlanning, setCrawlPlanning] = useState(false);
  const [crawlAnalysis, setCrawlAnalysis] = useState(null);
  const [crawlWorkflow, setCrawlWorkflow] = useState(null);
  const [crawlPageName, setCrawlPageName] = useState('');
  const [crawlGeneratingPage, setCrawlGeneratingPage] = useState(false);
  const [crawlSavingLocators, setCrawlSavingLocators] = useState(false);
  const [generatingPlanScript, setGeneratingPlanScript] = useState(false);
  const [selectedCrawlPage, setSelectedCrawlPage] = useState('all');
  const [aiPageAnalysis, setAiPageAnalysis] = useState(null);
  const [analyzingFilteredPage, setAnalyzingFilteredPage] = useState(false);
  const [ragChunks, setRagChunks] = useState(null);
  const [ragIndexName, setRagIndexName] = useState(null);

  // Load saved requirements and frameworks on mount
  useEffect(() => {
    loadSavedRequirements();
    loadFrameworks();
  }, []);

  useEffect(() => {
    const analyzeSelectedPage = async () => {
      const selectedPageUrl = selectedCrawlPage.startsWith('page-') ? null : selectedCrawlPage;
      if (!state.crawlContext?.url || selectedCrawlPage === 'all' || !selectedPageUrl) {
        setAiPageAnalysis(null);
        return;
      }
      setAnalyzingFilteredPage(true);
      try {
        const response = await crawlService.analyzeSelectors(
          state.crawlContext.url,
          state.crawlContext.intent || '',
          state.crawlContext.options || {},
          state.crawlContext.cacheKey || null,
          selectedPageUrl
        );
        setAiPageAnalysis(response.data?.data?.analysis || null);
      } catch {
        setAiPageAnalysis(null);
      } finally {
        setAnalyzingFilteredPage(false);
      }
    };
    analyzeSelectedPage();
  }, [selectedCrawlPage, state.crawlContext]);

  // Load RAG chunks for the currently active crawl (if an index exists for that URL).
  useEffect(() => {
    const loadRagChunks = async () => {
      if (!state.crawlContext?.url) {
        setRagChunks(null);
        setRagIndexName(null);
        return;
      }
      try {
        const res = await crawlService.listRagIndexes();
        const indexes = res.data?.data || [];
        if (!indexes.length) {
          setRagChunks(null);
          setRagIndexName(null);
          return;
        }
        // Pick newest index. The index.source points to a saved crawl filename,
        // which contains the crawl URL; we use latest index to bias RAG usage.
        const latest = indexes[0];
        const chunksRes = await crawlService.getRagChunks(latest.filename);
        setRagChunks(chunksRes.data?.data?.chunks || []);
        setRagIndexName(latest.filename);
      } catch {
        setRagChunks(null);
        setRagIndexName(null);
      }
    };
    loadRagChunks();
  }, [state.crawlContext?.url, state.crawlContext?.cacheKey]);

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

  const loadSavedRequirements = async () => {
    setLoadingReqs(true);
    try {
      const response = await requirementsService.list();
      setSavedRequirements(response.data.data || []);
    } catch {
      // silently fail
    } finally {
      setLoadingReqs(false);
    }
  };

  const handlePlan = async () => {
    setPlanning(true);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      const requirements = state.parsedDocument?.requirements?.length > 0
        ? state.parsedDocument.requirements
        : manualRequirements.split('\n').filter(Boolean).map((text, i) => ({ id: `REQ-${i + 1}`, text }));

      const testData = state.parsedDocument?.testData || [];
      const businessRules = [...(state.parsedDocument?.businessRules || [])];
      if (state.crawlContext?.analysis?.analysis) {
        businessRules.push({
          source: 'crawlAnalysis',
          details: state.crawlContext.analysis.analysis
        });
      }
      if (state.crawlContext?.workflow?.workflows) {
        businessRules.push({
          source: 'crawlWorkflow',
          details: state.crawlContext.workflow.workflows
        });
      }

      const response = await automationService.planAutomation(requirements, testData, businessRules);
      dispatch({ type: 'SET_AUTOMATION_PLAN', payload: response.data.data.plan });
      setIdentifiedPages(response.data.data.pages || null);
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Planning failed' });
    } finally {
      setPlanning(false);
    }
  };

  const handleAnalyzeFromCrawl = async () => {
    if (!state.crawlContext?.url) return;
    setCrawlPlanning(true);
    try {
      const response = await crawlService.analyzeSelectors(
        state.crawlContext.url,
        state.crawlContext.intent || '',
        state.crawlContext.options || {},
        state.crawlContext.cacheKey || null
      );
      setCrawlAnalysis(response.data.data);
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: { ...state.crawlContext, analysis: response.data.data }
      });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Cached crawl analysis failed' });
    } finally {
      setCrawlPlanning(false);
    }
  };

  const handleWorkflowFromCrawl = async () => {
    if (!state.crawlContext?.url) return;
    setCrawlPlanning(true);
    try {
      const response = await crawlService.detectWorkflow(
        state.crawlContext.url,
        state.crawlContext.intent || '',
        state.crawlContext.options || {}
      );
      setCrawlWorkflow(response.data.data);
      dispatch({
        type: 'SET_CRAWL_CONTEXT',
        payload: { ...state.crawlContext, workflow: response.data.data }
      });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Cached crawl workflow detection failed' });
    } finally {
      setCrawlPlanning(false);
    }
  };

  /**
   * Resolve the best owner-page for a selector.
   * - If the element is a link whose href matches one of the crawled page URLs,
   *   the target page is the owner (so "Login" nav link is owned by /login, not /onboarding).
   * - Otherwise the first page that contained the selector wins.
   */
  const resolveSelectorOwners = (rows, crawledPages) => {
    const pageUrlSet = new Set(
      crawledPages.map((p) => (p.url || '').replace(/\/$/, '')).filter(Boolean)
    );
    const owner = new Map();
    const firstSeen = new Map();

    const normUrl = (u) => {
      if (!u) return '';
      try {
        const abs = new URL(u, window.location.origin);
        return abs.toString().replace(/\/$/, '');
      } catch {
        return String(u).replace(/\/$/, '');
      }
    };

    for (const row of rows) {
      if (!firstSeen.has(row.selector)) firstSeen.set(row.selector, row.pageUrl);
      const href = row.element?.href;
      if (href) {
        const hrefAbs = normUrl(href);
        const matchPage = crawledPages.find((p) => normUrl(p.url) === hrefAbs);
        if (matchPage && pageUrlSet.has(normUrl(matchPage.url))) {
          owner.set(row.selector, matchPage.url);
          continue;
        }
      }
      if (!owner.has(row.selector)) {
        owner.set(row.selector, firstSeen.get(row.selector));
      }
    }
    return owner;
  };

  const getCrawlFormFlowLocators = (selectedPageValue = 'all') => {
    const crawledPages = state.crawlContext?.crawl?.pages || [];
    const pagesToProcess = selectedPageValue === 'all'
      ? crawledPages
      : crawledPages.filter((p, idx) => (p.url || `page-${idx}`) === selectedPageValue);

    // --- Primary path: source from RAG index (best-strategy candidates already ranked).
    if (Array.isArray(ragChunks) && ragChunks.length > 0) {
      const safeName = (value, fallback = 'element') => {
        const cleaned = String(value || '')
          .replace(/[^a-zA-Z0-9]+/g, ' ')
          .trim()
          .split(' ')
          .map((part, i) => i === 0 ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
          .join('');
        return cleaned || fallback;
      };

      const rows = ragChunks
        .filter((c) => Array.isArray(c.candidates) && c.candidates.length > 0)
        .map((c) => {
          const best = c.candidates[0];
          const el = c.element || {};
          const normalizedType = String(el.type || '').toLowerCase();
          const typedFallback =
            normalizedType === 'password' ? 'password' :
            normalizedType === 'email' ? 'email' :
            normalizedType === 'text' ? 'textInput' :
            normalizedType === 'search' ? 'search' :
            normalizedType === 'tel' ? 'phone' :
            normalizedType === 'number' ? 'numberInput' :
            '';
          const keyBase =
            el.dataTestId || el.id || el.name || el.ariaLabel || el.placeholder ||
            el.text || typedFallback || `${el.tag || 'element'}${el.type || ''}`;
          const isInput = el.tag === 'input' || el.tag === 'textarea' || el.tag === 'select';
          const suffix = isInput ? 'Input' : 'Element';
          return {
            key: `${safeName(keyBase, 'ragElement')}${suffix}`,
            selector: best.selector,
            strategy: best.strategy,
            source: 'rag',
            alternates: c.candidates.slice(1, 4).map((x) => x.selector),
            element: el,
            pageUrl: c.pageUrl || '',
            pageTitle: c.pageTitle || 'Untitled'
          };
        });

      const ownerMap = resolveSelectorOwners(rows, crawledPages);
      const seen = new Set();
      const deduped = [];
      for (const row of rows) {
        const ownerPage = ownerMap.get(row.selector) || row.pageUrl;
        const ownedRow = { ...row, pageUrl: ownerPage, pageTitle: crawledPages.find((p) => p.url === ownerPage)?.title || row.pageTitle };
        const dk = `${ownedRow.key}:${ownedRow.selector}`;
        if (seen.has(dk)) continue;
        seen.add(dk);
        deduped.push(ownedRow);
      }

      const filtered = deduped.filter((row) => {
        if (selectedPageValue === 'all') {
          return (ownerMap.get(row.selector) || row.pageUrl) === row.pageUrl;
        }
        const selectedPage = pagesToProcess[0];
        const selectedPageId = selectedPage?.url || selectedPage?.title || 'unknown';
        return (ownerMap.get(row.selector) || row.pageUrl) === selectedPageId;
      });

      return filtered;
    }

    // --- Fallback path: raw DOM from the in-memory crawl (no RAG index yet).
    const dedup = new Set();
    const locators = [];
    const selectorOwner = new Map();

    const safeName = (value, fallback = 'element') => {
      const cleaned = String(value || '')
        .replace(/[^a-zA-Z0-9]+/g, ' ')
        .trim()
        .split(' ')
        .map((part, i) => i === 0 ? part.toLowerCase() : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
        .join('');
      return cleaned || fallback;
    };

    const esc = (v) => String(v || '').replace(/"/g, '\\"').trim();
    const bestSelector = (el) => {
      if (el.dataTestId) return { selector: `[data-testid="${esc(el.dataTestId)}"]`, confidence: 1, strategy: 'testId' };
      if (el.ariaLabel && (el.tag === 'input' || el.tag === 'textarea' || el.tag === 'select')) {
        return { selector: `${el.tag}[aria-label="${esc(el.ariaLabel)}"]`, confidence: 0.95, strategy: 'ariaLabel' };
      }
      if (el.ariaLabel && (el.tag === 'button' || el.tag === 'a')) {
        return { selector: `${el.tag}[aria-label="${esc(el.ariaLabel)}"]`, confidence: 0.94, strategy: 'ariaLabel' };
      }
      if (el.id) return { selector: `#${esc(el.id)}`, confidence: 0.92, strategy: 'id' };
      if (el.name && el.type) return { selector: `${el.tag || 'input'}[name="${esc(el.name)}"][type="${esc(el.type)}"]`, confidence: 0.9, strategy: 'name+type' };
      if (el.name) return { selector: `${el.tag || 'input'}[name="${esc(el.name)}"]`, confidence: 0.88, strategy: 'name' };
      if (el.placeholder) return { selector: `${el.tag || 'input'}[placeholder="${esc(el.placeholder)}"]`, confidence: 0.84, strategy: 'placeholder' };
      if (el.tag === 'button' && el.text) return { selector: `button:has-text("${esc(el.text)}")`, confidence: 0.8, strategy: 'text' };
      if (el.tag === 'a' && el.text) return { selector: `a:has-text("${esc(el.text)}")`, confidence: 0.79, strategy: 'text' };
      if (el.type && !['text', 'password', 'email'].includes(String(el.type).toLowerCase())) {
        return { selector: `${el.tag || 'input'}[type="${esc(el.type)}"]`, confidence: 0.65, strategy: 'type' };
      }
      return { selector: el.tag || 'div', confidence: 0.25, strategy: 'tag' };
    };

    for (const page of pagesToProcess) {
      const domElements = page.interactiveElements || [];
      for (const el of domElements) {
        const { selector, confidence, strategy } = bestSelector(el);
        if (confidence < 0.6) continue;
        const normalizedType = String(el.type || '').toLowerCase();
        const typedFallback =
          normalizedType === 'password' ? 'password' :
          normalizedType === 'email' ? 'email' :
          normalizedType === 'text' ? 'textInput' :
          normalizedType === 'search' ? 'search' :
          normalizedType === 'tel' ? 'phone' :
          normalizedType === 'number' ? 'numberInput' :
          '';
        const keyBase =
          el.dataTestId ||
          el.id ||
          el.name ||
          el.ariaLabel ||
          el.placeholder ||
          el.text ||
          typedFallback ||
          `${el.tag || 'element'}${el.type || ''}`;
        const suffix = (el.tag === 'input' || el.tag === 'textarea' || el.tag === 'select') ? 'Input' : 'Element';
        const key = `${safeName(keyBase, 'domElement')}${suffix}`;
        const dedupKey = `${key}:${selector}`;
        if (!dedup.has(dedupKey)) {
          dedup.add(dedupKey);
          if (!selectorOwner.has(selector)) {
            selectorOwner.set(selector, page.url || page.title || 'unknown');
          }
          locators.push({
            key,
            selector,
            strategy,
            source: 'domCrawl',
            pageTitle: page.title || 'Untitled',
            pageUrl: page.url || ''
          });
        }
      }
    }

    // Merge with AI selector recommendations for the selected page.
    const aiSelectors = aiPageAnalysis?.selectors || [];
    const aiOwnerPage = pagesToProcess[0];
    const aiOwnerId = aiOwnerPage?.url || aiOwnerPage?.title || 'unknown';
    for (const ai of aiSelectors) {
      if (!ai?.preferred) continue;
      const key = `${safeName(ai.element || 'aiElement', 'aiElement')}Element`;
      const dedupKey = `${key}:${ai.preferred}`;
      if (!dedup.has(dedupKey)) {
        dedup.add(dedupKey);
        if (!selectorOwner.has(ai.preferred)) {
          selectorOwner.set(ai.preferred, aiOwnerId);
        }
        locators.push({
          key,
          selector: ai.preferred,
          strategy: ai.strategy || 'ai',
          source: 'ai',
          pageTitle: aiOwnerPage?.title || 'Untitled',
          pageUrl: aiOwnerPage?.url || ''
        });
      }
    }

    // Fallback to analysis flow only if DOM crawl payload is unavailable.
    if (locators.length === 0) {
      const analysis = crawlAnalysis?.analysis || state.crawlContext?.analysis?.analysis;
      if (!analysis?.formFlows?.length) return [];
      analysis.formFlows.forEach(form => {
        (form.fields || []).forEach(field => {
          if (field.selector) {
            const key = (field.label || field.name || '').replace(/[^a-zA-Z0-9]/g, '') + 'Input';
            locators.push({ key, selector: field.selector, strategy: 'analysis' });
          }
        });
        if (form.submitSelector) {
          const key = (form.formName || 'form').replace(/[^a-zA-Z0-9]/g, '') + 'Submit';
          locators.push({ key, selector: form.submitSelector, strategy: 'analysis' });
        }
      });
    }

    return locators
      .map((row) => ({
        key: row.key,
        selector: row.selector,
        strategy: row.strategy,
        source: row.source || 'domCrawl',
        pageTitle: row.pageTitle || 'Untitled',
        pageUrl: row.pageUrl || ''
      }))
      .filter((row) => {
        // Strict ownership: a selector belongs to the first page it was seen on.
        // This keeps "one element on one page only" both when filtered and in "All pages" view.
        const ownerId = selectorOwner.get(row.selector);
        if (!ownerId) return true;
        if (selectedPageValue === 'all') {
          return ownerId === (row.pageUrl || row.pageTitle || 'unknown');
        }
        const selectedPage = pagesToProcess[0];
        const selectedPageId = selectedPage?.url || selectedPage?.title || 'unknown';
        return ownerId === selectedPageId;
      })
      .filter((row) => {
        // AI-driven relevance filtering for page-specific previews.
        if (selectedPageValue === 'all') return true;
        if (!aiPageAnalysis) return true;

        const aiSelectors = [
          ...(aiPageAnalysis.selectors || []).flatMap((s) => [s?.preferred, s?.fallback].filter(Boolean)),
          ...(aiPageAnalysis.formFlows || []).flatMap((f) => [
            ...(f.fields || []).map((x) => x.selector).filter(Boolean),
            f.submitSelector
          ].filter(Boolean))
        ];

        const normalize = (v) => String(v || '').toLowerCase().replace(/\s+/g, '');
        const rowSel = normalize(row.selector);
        const aiMatch = aiSelectors.some((sel) => {
          const s = normalize(sel);
          return s && (rowSel.includes(s) || s.includes(rowSel));
        });
        if (aiMatch) return true;

        const selectedPageMeta = pagesToProcess[0];
        const pageHint = `${selectedPageMeta?.title || ''} ${selectedPageMeta?.url || ''}`.toLowerCase();
        const isLoginPage = /login|sign[\s-]?in|auth/.test(pageHint);
        if (!isLoginPage) return true;

        // For login-like pages, keep only auth-relevant controls if AI does not map directly.
        const authPattern = /(user|email|login|sign[\s-]?in|pass|pwd|submit|remember|otp|code|org|organi[sz]ation|tenant|business|register|signup|sign[\s-]?up)/i;
        return authPattern.test(row.key) || authPattern.test(row.selector);
      })
      .filter((row) => {
        const isGenericKey = /^(domElement|element|input|button|link)/i.test(row.key);
        if (!isGenericKey) return true;
        // Never drop essential auth/login field selectors.
        return /(password|email|username|user|login|sign[\s-]?in|organi[sz]ation|org|tenant)/i.test(row.selector);
      });
  };

  const crawlPages = state.crawlContext?.crawl?.pages || [];
  const crawlPageOptions = crawlPages.map((p, idx) => ({
    value: p.url || `page-${idx}`,
    label: `${p.title || `Page ${idx + 1}`} (${p.url || 'no-url'})`
  }));
  const crawlLocatorPreview = getCrawlFormFlowLocators(selectedCrawlPage);

  const handleSaveLocatorsFromCrawl = async () => {
    if (!selectedFramework || !state.crawlContext?.url) return;
    const locatorRows = getCrawlFormFlowLocators(selectedCrawlPage);
    if (locatorRows.length === 0) {
      dispatch({ type: 'SET_ERROR', payload: 'No crawl-derived locators available to save.' });
      return;
    }
    setCrawlSavingLocators(true);
    try {
      const payload = {};
      locatorRows.forEach((row) => { payload[row.key] = row.selector; });
      await frameworkService.saveLocators(selectedFramework, state.crawlContext.url, payload);
      dispatch({ type: 'SET_ERROR', payload: { success: true, message: `✅ Saved ${locatorRows.length} crawl locators to ${selectedFramework}` } });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Failed to save crawl locators' });
    } finally {
      setCrawlSavingLocators(false);
    }
  };

  const handleGeneratePageFromCrawl = async () => {
    if (!state.crawlContext?.url || !crawlPageName.trim()) return;
    if (!selectedFramework) {
      dispatch({ type: 'SET_ERROR', payload: 'Select a framework in the dropdown above before generating a page.' });
      return;
    }
    setCrawlGeneratingPage(true);
    dispatch({ type: 'SET_ERROR', payload: null });
    try {
      const response = await crawlService.generatePageObject(
        state.crawlContext.url,
        crawlPageName.trim(),
        state.crawlContext.intent || '',
        selectedFramework,
        state.crawlContext.options || {},
        state.crawlContext.cacheKey || null
      );
      const data = response.data.data || {};
      const saveErr = data.saveError;
      const saved = data.savedToFramework;

      if (saveErr) {
        throw new Error(saveErr);
      }
      if (!saved?.filepath) {
        const pageObj = data.pageObject || {};
        await frameworkService.savePage(
          selectedFramework,
          crawlPageName.trim(),
          pageObj.className || crawlPageName.trim(),
          pageObj.pageContent || '',
          pageObj.locators || {},
          pageObj.parentClass || null
        );
      }

      const fileLabel = saved?.filename || crawlPageName.trim();
      const pathLabel = saved?.filepath ? ` → ${saved.filepath}` : '';
      dispatch({
        type: 'SET_ERROR',
        payload: {
          success: true,
          message: `✅ Saved ${fileLabel} to ${selectedFramework}/pages/${fileLabel}${pathLabel}`
        }
      });
    } catch (error) {
      dispatch({
        type: 'SET_ERROR',
        payload: error.response?.data?.error || error.message || 'Failed to generate page from cached crawl'
      });
    } finally {
      setCrawlGeneratingPage(false);
    }
  };

  const handleGenerateScriptToTests = async () => {
    setGeneratingPlanScript(true);
    dispatch({ type: 'SET_ERROR', payload: null });
    try {
      const requirements = state.parsedDocument?.requirements?.length > 0
        ? state.parsedDocument.requirements
        : manualRequirements.split('\n').filter(Boolean).map((text, i) => ({ id: `REQ-${i + 1}`, text }));
      const testData = state.parsedDocument?.testData || [];
      const context = [
        state.automationPlan ? `AutomationPlan:\n${state.automationPlan}` : '',
        state.crawlContext?.analysis ? `CrawlAnalysis:\n${JSON.stringify(state.crawlContext.analysis)}` : '',
        state.crawlContext?.workflow ? `Workflow:\n${JSON.stringify(state.crawlContext.workflow)}` : ''
      ].filter(Boolean).join('\n\n');

      const response = await automationService.generateScripts(
        ['playwright'],
        requirements,
        testData,
        context,
        null,
        null,
        selectedFramework
      );
      const script = response.data?.data?.scripts?.playwright?.content;
      if (!script) throw new Error('No Playwright script generated');

      const baseName = (manualRequirements || 'plan_generated_script')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 50) || 'plan_generated_script';
      const filename = `${baseName}.spec.ts`;
      const saveRes = await frameworkService.saveTest(selectedFramework, filename, script, null);
      const pathSaved = saveRes.data?.data?.scriptPath;
      dispatch({ type: 'SET_ERROR', payload: { success: true, message: `✅ Generated and saved script to tests: ${pathSaved || filename}` } });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || error.message || 'Failed to generate script from plan' });
    } finally {
      setGeneratingPlanScript(false);
    }
  };

  const handleSaveRequirement = async () => {
    if (!manualRequirements.trim() && !state.automationPlan) return;

    setSaving(true);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      const text = manualRequirements.trim();
      const title = text.substring(0, 60) + (text.length > 60 ? '...' : '');
      const plan = state.automationPlan || null;

      const pages = identifiedPages || null;
      const response = await requirementsService.save(text, title, plan, pages);
      setSavedRequirements(prev => [...prev, response.data.data]);
      dispatch({ type: 'SET_ERROR', payload: { success: true, message: '✅ Requirement saved successfully!' } });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Failed to save requirement' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteRequirement = async (id) => {
    try {
      await requirementsService.delete(id);
      setSavedRequirements(prev => prev.filter(r => r.id !== id));
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Failed to delete' });
    }
  };

  const handleLoadRequirement = (req) => {
    setManualRequirements(req.text);
    if (req.plan) {
      dispatch({ type: 'SET_AUTOMATION_PLAN', payload: req.plan });
    }
    if (req.pages) {
      setIdentifiedPages(req.pages);
    }
  };

  const handleAddToCode = async (page, idx) => {
    setAddingToCode(prev => ({ ...prev, [idx]: true }));
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      const response = await automationService.generatePageFromPlan(page, selectedFramework);
      const data = response.data.data;

      if (data.generated) {
        setAddedPages(prev => ({ ...prev, [idx]: data }));
        dispatch({ type: 'SET_ERROR', payload: { success: true, message: `✅ ${data.className} added to ${selectedFramework} → ${data.filename} (${data.locatorsAdded} locators)` } });
      } else {
        dispatch({ type: 'SET_ERROR', payload: data.reason || 'Could not generate page object' });
      }
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Failed to add page to code' });
    } finally {
      setAddingToCode(prev => ({ ...prev, [idx]: false }));
    }
  };

  const handleAddAllToCode = async () => {
    if (!identifiedPages?.pages) return;
    for (let i = 0; i < identifiedPages.pages.length; i++) {
      if (!addedPages[i]) {
        await handleAddToCode(identifiedPages.pages[i], i);
      }
    }
  };

  const updatePage = (idx, field, value) => {
    setIdentifiedPages(prev => {
      const updated = { ...prev, pages: [...prev.pages] };
      updated.pages[idx] = { ...updated.pages[idx], [field]: value };
      return updated;
    });
  };

  const addListItem = (idx, field) => {
    setIdentifiedPages(prev => {
      const updated = { ...prev, pages: [...prev.pages] };
      updated.pages[idx] = { ...updated.pages[idx], [field]: [...(updated.pages[idx][field] || []), ''] };
      return updated;
    });
  };

  const updateListItem = (pageIdx, field, itemIdx, value) => {
    setIdentifiedPages(prev => {
      const updated = { ...prev, pages: [...prev.pages] };
      const list = [...(updated.pages[pageIdx][field] || [])];
      list[itemIdx] = value;
      updated.pages[pageIdx] = { ...updated.pages[pageIdx], [field]: list };
      return updated;
    });
  };

  const removeListItem = (pageIdx, field, itemIdx) => {
    setIdentifiedPages(prev => {
      const updated = { ...prev, pages: [...prev.pages] };
      const list = [...(updated.pages[pageIdx][field] || [])];
      list.splice(itemIdx, 1);
      updated.pages[pageIdx] = { ...updated.pages[pageIdx], [field]: list };
      return updated;
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Plan UI Automation</h1>
        <p className="text-gray-500 mt-1">Generate a test plan from requirements using GPT-4o</p>
      </div>

      {/* Input Sources */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* From Document */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="font-semibold text-gray-800 mb-3">📄 From Parsed Document</h2>
          {state.parsedDocument ? (
            <div className="space-y-2">
              <p className="text-sm text-green-600">✅ {state.parsedDocument.requirements.length} requirements loaded</p>
              <p className="text-sm text-blue-600">✅ {state.parsedDocument.testData.length} test data rows</p>
              <p className="text-sm text-amber-600">✅ {state.parsedDocument.businessRules.length} business rules</p>
            </div>
          ) : (
            <p className="text-sm text-gray-400">No document parsed. Upload and parse a document first.</p>
          )}
        </div>

        {/* Manual Input */}
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="font-semibold text-gray-800 mb-3">✏️ Manual Requirements</h2>
          <textarea
            value={manualRequirements}
            onChange={(e) => setManualRequirements(e.target.value)}
            placeholder="Enter requirements (one per line)&#10;e.g. Login page should validate email format&#10;Dashboard should show recent orders"
            className="w-full h-32 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent resize-none"
          />
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex gap-3">
        <button
          onClick={handlePlan}
          disabled={planning || (!state.parsedDocument && !manualRequirements.trim())}
          className="flex-1 py-3 bg-brand-600 text-white rounded-xl hover:bg-brand-700 disabled:opacity-50 font-semibold transition-colors"
        >
          {planning ? '⏳ Planning with GPT-4o...' : '📋 Plan UI Automation'}
        </button>
        <button
          onClick={handleSaveRequirement}
          disabled={saving || !manualRequirements.trim()}
          className="px-6 py-3 bg-green-600 text-white rounded-xl hover:bg-green-700 disabled:opacity-50 font-semibold transition-colors"
        >
          {saving ? '💾 Saving...' : '💾 Save Requirement'}
        </button>
        <button
          onClick={handleGenerateScriptToTests}
          disabled={generatingPlanScript || (!state.parsedDocument && !manualRequirements.trim())}
          className="px-6 py-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-50 font-semibold transition-colors"
        >
          {generatingPlanScript ? '⚡ Generating...' : '⚡ Generate Script to tests/'}
        </button>
      </div>

      {/* Crawl-first bridge */}
      <div className={`rounded-xl border p-5 ${state.crawlContext?.url ? 'bg-blue-50 border-blue-200' : 'bg-amber-50 border-amber-200'}`}>
        <h2 className="font-semibold text-gray-800">🔗 Crawl-First Flow</h2>
        {state.crawlContext?.url ? (
          <div className="space-y-3 mt-2">
            <p className="text-sm text-gray-700">
              Using cached crawl for: <code className="bg-white px-1.5 py-0.5 rounded">{state.crawlContext.url}</code>
              {state.crawlContext.cacheKey && <span className="text-xs text-gray-500 ml-2">cache: {state.crawlContext.cacheKey.slice(0, 8)}...</span>}
            </p>
            <div className="flex flex-wrap gap-2">
              <button onClick={handleAnalyzeFromCrawl} disabled={crawlPlanning} className="px-3 py-1.5 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
                {crawlPlanning ? 'Analyzing...' : 'Analyze Selectors (cached crawl)'}
              </button>
              <button onClick={handleWorkflowFromCrawl} disabled={crawlPlanning} className="px-3 py-1.5 text-xs bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 disabled:opacity-50">
                {crawlPlanning ? 'Detecting...' : 'Detect Workflow (cached crawl)'}
              </button>
              <button onClick={handleSaveLocatorsFromCrawl} disabled={crawlSavingLocators} className="px-3 py-1.5 text-xs bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50">
                {crawlSavingLocators ? 'Saving...' : 'Save Crawl Locators'}
              </button>
            </div>
            <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
              <div className="px-3 py-2 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-gray-700">
                    {ragChunks?.length ? 'RAG-backed Locator Preview' : 'DOM-derived Locator Preview'}
                  </p>
                  <p className="text-[10px] text-gray-500 mt-0.5">
                    {ragChunks?.length
                      ? `Source: RAG index (${ragIndexName || 'saved crawl'}) — Playwright best-strategy candidates ranked per element.`
                      : `Source: crawled DOM ${aiPageAnalysis ? '+ AI analysis' : ''} — RAG index not available for this crawl yet.`}
                  </p>
                </div>
                <span className="text-[11px] text-gray-500">
                  {analyzingFilteredPage ? 'AI filtering...' : `${crawlLocatorPreview.length} locator(s)`}
                </span>
              </div>
              <div className="px-3 py-2 border-b border-gray-100 bg-white flex items-center gap-2">
                <span className="text-[11px] text-gray-500">Page filter:</span>
                <select
                  value={selectedCrawlPage}
                  onChange={(e) => setSelectedCrawlPage(e.target.value)}
                  className="text-xs border border-gray-300 rounded px-2 py-1 focus:ring-2 focus:ring-brand-500"
                >
                  <option value="all">All pages</option>
                  {crawlPageOptions.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </div>
              {crawlLocatorPreview.length === 0 ? (
                <p className="text-xs text-gray-500 px-3 py-3">No DOM-derived locators found yet. Crawl page first.</p>
              ) : (
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50 sticky top-0">
                      <tr>
                        <th className="text-left px-3 py-2 text-gray-600 font-medium">Key</th>
                        <th className="text-left px-3 py-2 text-gray-600 font-medium">Selector</th>
                        <th className="text-left px-3 py-2 text-gray-600 font-medium">Strategy</th>
                        <th className="text-left px-3 py-2 text-gray-600 font-medium">Source</th>
                        {selectedCrawlPage === 'all' && (
                          <th className="text-left px-3 py-2 text-gray-600 font-medium">Page</th>
                        )}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {crawlLocatorPreview.map((row, idx) => {
                        const sourceBadge = row.source === 'ai'
                          ? 'bg-purple-100 text-purple-700'
                          : row.source === 'rag'
                            ? 'bg-pink-100 text-pink-700'
                            : 'bg-emerald-100 text-emerald-700';
                        const sourceLabel = row.source === 'ai' ? 'AI' : row.source === 'rag' ? 'RAG' : 'DOM';
                        return (
                          <tr key={`${row.key}-${idx}`}>
                            <td className="px-3 py-2 font-mono text-gray-700 whitespace-nowrap">{row.key}</td>
                            <td className="px-3 py-2">
                              <code className="text-[11px] text-brand-700 bg-brand-50 px-1.5 py-0.5 rounded">{row.selector}</code>
                              {row.alternates?.length ? (
                                <span
                                  className="ml-1 text-[10px] text-gray-400"
                                  title={`Fallbacks: ${row.alternates.join(' | ')}`}
                                >
                                  +{row.alternates.length}
                                </span>
                              ) : null}
                            </td>
                            <td className="px-3 py-2 text-[11px] text-gray-600">
                              <span className="px-2 py-0.5 rounded bg-gray-100">{row.strategy || 'dom'}</span>
                            </td>
                            <td className="px-3 py-2 text-[11px]">
                              <span className={`px-2 py-0.5 rounded ${sourceBadge}`}>{sourceLabel}</span>
                            </td>
                            {selectedCrawlPage === 'all' && (
                              <td className="px-3 py-2 text-[11px] text-gray-500 truncate max-w-[180px]" title={row.pageUrl}>
                                {row.pageTitle}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <input
                value={crawlPageName}
                onChange={(e) => setCrawlPageName(e.target.value)}
                placeholder="Page class name (e.g. DashboardPage)"
                className="px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent"
              />
              <button
                onClick={handleGeneratePageFromCrawl}
                disabled={crawlGeneratingPage || !crawlPageName.trim() || !selectedFramework}
                title={!selectedFramework ? 'Select a framework first' : undefined}
                className="px-3 py-2 text-xs bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:opacity-50"
              >
                {crawlGeneratingPage ? 'Generating...' : 'Generate Page from Crawl'}
              </button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-amber-700 mt-2">
            Crawl page first in `Page Crawler` tab, then return here to reuse cache for selectors/workflow/page object and planning.
          </p>
        )}
      </div>

      {/* Identified Pages */}
      {identifiedPages && identifiedPages.pages && identifiedPages.pages.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-3">
              <h2 className="font-semibold text-gray-800">🗂️ Pages Identified ({identifiedPages.totalPages || identifiedPages.pages.length})</h2>
              {identifiedPages.flow && (
                <span className="text-xs text-gray-500 bg-gray-100 px-3 py-1 rounded-full font-mono">
                  {Array.isArray(identifiedPages.flow) ? identifiedPages.flow.join(' · ') : identifiedPages.flow}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              {frameworks.length > 1 && (
                <select
                  value={selectedFramework}
                  onChange={(e) => setSelectedFramework(e.target.value)}
                  className="text-xs border border-gray-300 rounded-lg px-2 py-1.5 focus:ring-2 focus:ring-brand-500"
                >
                  {frameworks.map(fw => (
                    <option key={fw.name} value={fw.name}>{fw.name}</option>
                  ))}
                </select>
              )}
              <button
                onClick={handleAddAllToCode}
                disabled={Object.keys(addedPages).length === identifiedPages.pages.length}
                className="px-3 py-1.5 text-xs bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50 font-medium transition-colors"
              >
                ➕ Add All to Code
              </button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {identifiedPages.pages.map((page, idx) => {
              const isAdded = !!addedPages[idx];
              const isAdding = !!addingToCode[idx];
              const isEditing = editingPage === idx;
              return (
                <div key={idx} className={`border rounded-lg p-4 transition-all bg-gradient-to-br from-white to-gray-50 ${
                  isAdded ? 'border-green-300 bg-gradient-to-br from-green-50 to-white' : 'border-gray-200 hover:border-brand-400 hover:shadow-md'
                }`}>
                  <div className="flex items-start gap-3 mb-3">
                    <span className={`flex-shrink-0 w-8 h-8 rounded-lg flex items-center justify-center text-sm font-bold ${
                      isAdded ? 'bg-green-100 text-green-700' : 'bg-brand-100 text-brand-700'
                    }`}>
                      {isAdded ? '✓' : idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      {isEditing ? (
                        <>
                          <input
                            value={page.name || ''}
                            onChange={(e) => updatePage(idx, 'name', e.target.value)}
                            className="w-full text-sm font-semibold text-gray-900 border border-gray-300 rounded px-2 py-1 mb-1 focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                            placeholder="ClassName (PascalCase)"
                          />
                          <input
                            value={page.title || ''}
                            onChange={(e) => updatePage(idx, 'title', e.target.value)}
                            className="w-full text-xs text-gray-700 border border-gray-300 rounded px-2 py-1 mb-1 focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                            placeholder="Display title"
                          />
                          <input
                            value={page.url || ''}
                            onChange={(e) => updatePage(idx, 'url', e.target.value)}
                            className="w-full text-xs text-gray-400 font-mono border border-gray-300 rounded px-2 py-1 focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                            placeholder="/url-path"
                          />
                        </>
                      ) : (
                        <>
                          <h3 className="font-semibold text-gray-900 text-sm">{page.title || page.name}</h3>
                          {page.url && <p className="text-xs text-gray-400 font-mono truncate">{page.url}</p>}
                        </>
                      )}
                    </div>
                    {/* Edit toggle */}
                    {!isAdded && (
                      <button
                        onClick={() => setEditingPage(isEditing ? null : idx)}
                        className={`flex-shrink-0 w-7 h-7 rounded flex items-center justify-center text-xs transition-colors ${
                          isEditing ? 'bg-brand-100 text-brand-700' : 'bg-gray-100 text-gray-500 hover:bg-gray-200'
                        }`}
                        title={isEditing ? 'Done editing' : 'Edit page'}
                      >
                        {isEditing ? '✓' : '✎'}
                      </button>
                    )}
                  </div>
                  {isEditing ? (
                    <textarea
                      value={page.description || ''}
                      onChange={(e) => updatePage(idx, 'description', e.target.value)}
                      className="w-full text-xs text-gray-600 border border-gray-300 rounded px-2 py-1 mb-3 resize-none focus:ring-2 focus:ring-brand-500 focus:border-transparent"
                      rows={2}
                      placeholder="Page description"
                    />
                  ) : (
                    <p className="text-xs text-gray-600 mb-3">{page.description}</p>
                  )}
                  {/* Key Elements */}
                  <div className="mb-2">
                    <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide mb-1">Key Elements</p>
                    <div className="flex flex-wrap gap-1">
                      {(page.keyElements || []).map((el, i) => (
                        isEditing ? (
                          <span key={i} className="inline-flex items-center gap-0.5 text-[11px] bg-blue-50 text-blue-700 rounded-full border border-blue-200">
                            <input
                              value={el}
                              onChange={(e) => updateListItem(idx, 'keyElements', i, e.target.value)}
                              className="bg-transparent px-2 py-0.5 w-24 min-w-0 focus:outline-none text-[11px]"
                            />
                            <button onClick={() => removeListItem(idx, 'keyElements', i)} className="pr-1.5 text-blue-400 hover:text-red-500">×</button>
                          </span>
                        ) : (
                          <span key={i} className="text-[11px] bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full">{el}</span>
                        )
                      ))}
                      {isEditing && (
                        <button
                          onClick={() => addListItem(idx, 'keyElements')}
                          className="text-[11px] text-blue-500 hover:text-blue-700 px-2 py-0.5 border border-dashed border-blue-300 rounded-full"
                        >+</button>
                      )}
                    </div>
                  </div>
                  {/* Actions */}
                  <div className="mb-3">
                    <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-wide mb-1">Actions</p>
                    <div className="flex flex-wrap gap-1">
                      {(page.actions || []).map((action, i) => (
                        isEditing ? (
                          <span key={i} className="inline-flex items-center gap-0.5 text-[11px] bg-green-50 text-green-700 rounded-full border border-green-200">
                            <input
                              value={action}
                              onChange={(e) => updateListItem(idx, 'actions', i, e.target.value)}
                              className="bg-transparent px-2 py-0.5 w-24 min-w-0 focus:outline-none text-[11px]"
                            />
                            <button onClick={() => removeListItem(idx, 'actions', i)} className="pr-1.5 text-green-400 hover:text-red-500">×</button>
                          </span>
                        ) : (
                          <span key={i} className="text-[11px] bg-green-50 text-green-700 px-2 py-0.5 rounded-full">{action}</span>
                        )
                      ))}
                      {isEditing && (
                        <button
                          onClick={() => addListItem(idx, 'actions')}
                          className="text-[11px] text-green-500 hover:text-green-700 px-2 py-0.5 border border-dashed border-green-300 rounded-full"
                        >+</button>
                      )}
                    </div>
                  </div>
                  {/* Add to Code button */}
                  <div className="pt-2 border-t border-gray-100">
                    {isAdded ? (
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-green-600 font-medium">✅ Added as {addedPages[idx].filename}</span>
                        <span className="text-[10px] text-gray-400">{addedPages[idx].locatorsAdded} locators</span>
                      </div>
                    ) : (
                      <button
                        onClick={() => handleAddToCode(page, idx)}
                        disabled={isAdding || isEditing}
                        className="w-full py-2 text-xs font-semibold bg-brand-50 text-brand-700 rounded-lg hover:bg-brand-100 disabled:opacity-50 transition-colors"
                      >
                        {isAdding ? '⏳ Generating...' : '➕ Add to Code'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Plan Output */}
      {state.automationPlan && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="font-semibold text-gray-800 mb-4">Automation Plan</h2>
          <div className="prose prose-sm max-w-none bg-gray-50 p-4 rounded-lg overflow-auto whitespace-pre-wrap text-sm">
            {state.automationPlan}
          </div>
        </div>
      )}

      {/* Saved Requirements */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="font-semibold text-gray-800 mb-4">📂 Saved Requirements</h2>
        {loadingReqs ? (
          <p className="text-sm text-gray-400">Loading...</p>
        ) : savedRequirements.length === 0 ? (
          <p className="text-sm text-gray-400">No saved requirements yet. Enter a requirement and click "Save Requirement" to save it for future use.</p>
        ) : (
          <div className="space-y-3">
            {savedRequirements.map((req) => (
              <div key={req.id} className="flex items-start gap-3 p-4 bg-gray-50 rounded-lg border border-gray-100 hover:border-brand-300 transition-colors">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-800 truncate">{req.title}</p>
                  <p className="text-xs text-gray-500 mt-1 line-clamp-2">{req.text}</p>
                  <div className="flex items-center gap-2 mt-2">
                    <span className="text-xs text-gray-400">{new Date(req.createdAt).toLocaleDateString()}</span>
                    {req.plan && <span className="text-xs text-green-600 font-medium">Has Plan</span>}
                    {req.pages && <span className="text-xs text-blue-600 font-medium">{req.pages.totalPages || req.pages.pages?.length || 0} page(s)</span>}
                    {req.scripts?.length > 0 && (
                      <span className="text-xs text-brand-600 font-medium">{req.scripts.length} script(s)</span>
                    )}
                  </div>
                </div>
                <div className="flex gap-2 flex-shrink-0">
                  <button
                    onClick={() => handleLoadRequirement(req)}
                    className="px-3 py-1.5 text-xs bg-brand-600 text-white rounded-lg hover:bg-brand-700 font-medium"
                  >
                    Load
                  </button>
                  <button
                    onClick={() => handleDeleteRequirement(req.id)}
                    className="px-3 py-1.5 text-xs bg-red-100 text-red-600 rounded-lg hover:bg-red-200 font-medium"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default AutomationPlan;
