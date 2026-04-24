import { useState, useRef, useEffect, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { executionService, automationService, frameworkService } from '../services/api';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

// Live Terminal component — renders a scrolling dark terminal with colored log lines
const LiveTerminal = ({ logs, isRunning, startTime }) => {
  const termRef = useRef(null);
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.scrollTop = termRef.current.scrollHeight;
    }
  }, [logs]);

  // Elapsed timer
  useEffect(() => {
    if (!isRunning) return;
    const start = startTime || Date.now();
    const interval = setInterval(() => {
      setElapsed(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(interval);
  }, [isRunning, startTime]);

  useEffect(() => {
    if (!isRunning) setElapsed(0);
  }, [isRunning]);

  const getLineColor = (entry) => {
    if (entry.type === 'error' || entry.type === 'fatal') return 'text-red-400';
    if (entry.type === 'heal') return 'text-yellow-300';
    if (entry.type === 'phase') return 'text-cyan-400 font-semibold';
    if (entry.type === 'complete') return 'text-green-400 font-bold';
    if (entry.level === 'pass') return 'text-green-400';
    if (entry.type === 'console') {
      if (entry.level === 'error') return 'text-red-400';
      if (entry.level === 'warning') return 'text-yellow-400';
      return 'text-gray-300';
    }
    if (entry.type === 'done') return 'text-green-400 font-bold';
    if (entry.message?.startsWith('→')) return 'text-blue-400';
    if (entry.message?.startsWith('←')) {
      if (entry.level === 'error') return 'text-red-400';
      return 'text-blue-300';
    }
    return 'text-gray-400';
  };

  const getPrefix = (entry) => {
    if (entry.type === 'phase') return '▸ ';
    if (entry.type === 'heal') return '🩹 ';
    if (entry.type === 'error' || entry.type === 'fatal') return '✗ ';
    if (entry.type === 'complete') return '■ ';
    if (entry.type === 'console') return '  ⌁ ';
    if (entry.type === 'done') return '✓ ';
    if (entry.message?.startsWith('→') || entry.message?.startsWith('←')) return '  ';
    return '  ';
  };

  const formatTime = (ts) => {
    if (!ts) return '';
    try {
      const d = new Date(ts);
      return d.toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch { return ''; }
  };

  const formatElapsed = (secs) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return m > 0 ? `${m}m ${s}s` : `${s}s`;
  };

  return (
    <div className="bg-gray-950 rounded-xl border border-gray-800 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 bg-gray-900 border-b border-gray-800">
        <div className="flex items-center gap-2">
          <div className="flex gap-1.5">
            <span className="w-3 h-3 rounded-full bg-red-500 inline-block" />
            <span className="w-3 h-3 rounded-full bg-yellow-500 inline-block" />
            <span className="w-3 h-3 rounded-full bg-green-500 inline-block" />
          </div>
          <span className="text-xs text-gray-400 font-mono ml-2">Execution Terminal</span>
          <span className="text-xs text-gray-600 font-mono ml-1">({logs.length} events)</span>
        </div>
        <div className="flex items-center gap-3">
          {isRunning && (
            <span className="text-xs text-yellow-400 font-mono">{formatElapsed(elapsed)}</span>
          )}
          {isRunning ? (
            <span className="flex items-center gap-1.5 text-xs text-green-400">
              <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse inline-block" />
              LIVE
            </span>
          ) : logs.length > 0 ? (
            <span className="text-xs text-gray-500">FINISHED</span>
          ) : null}
        </div>
      </div>
      <div ref={termRef} className="p-4 max-h-[500px] overflow-y-auto font-mono text-xs leading-relaxed">
        {logs.length === 0 && !isRunning && (
          <p className="text-gray-600">Terminal output will appear here when you execute a test...</p>
        )}
        {logs.length === 0 && isRunning && (
          <p className="text-gray-500 animate-pulse">Connecting to execution stream...</p>
        )}
        {logs.map((entry, i) => (
          <div key={i} className={`py-0.5 ${getLineColor(entry)}`}>
            <span className="text-gray-600 select-none">{formatTime(entry.timestamp)} </span>
            <span className="select-none">{getPrefix(entry)}</span>
            {entry.message}
          </div>
        ))}
        {isRunning && logs.length > 0 && (
          <span className="inline-block w-2 h-4 bg-green-400 animate-pulse ml-0.5" />
        )}
      </div>
    </div>
  );
};

const TestExecution = () => {
  const { state, dispatch } = useApp();
  const [executing, setExecuting] = useState(false);
  const [activeTab, setActiveTab] = useState('playwright');
  const [scriptPath, setScriptPath] = useState('');
  const [collectionPath, setCollectionPath] = useState('');
  const [k6Path, setK6Path] = useState('');
  const [selfHealEnabled, setSelfHealEnabled] = useState(true);
  const [healingData, setHealingData] = useState(null);
  const [terminalLogs, setTerminalLogs] = useState([]);
  const [savedScripts, setSavedScripts] = useState([]);
  const [loadingScripts, setLoadingScripts] = useState(true);
  const [execStartTime, setExecStartTime] = useState(null);
  const abortRef = useRef(null);

  // Framework state
  const [frameworks, setFrameworks] = useState([]);
  const [selectedFramework, setSelectedFramework] = useState('');
  const [frameworkTests, setFrameworkTests] = useState([]);
  const [headedMode, setHeadedMode] = useState(true);
  const [browserProject, setBrowserProject] = useState('chromium');

  // Load saved scripts and frameworks on mount
  useEffect(() => {
    loadSavedScripts();
    loadFrameworks();
  }, []);

  // Load framework tests when selection changes
  useEffect(() => {
    if (selectedFramework) {
      loadFrameworkTests(selectedFramework);
    }
  }, [selectedFramework]);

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

  const loadFrameworkTests = async (name) => {
    try {
      const response = await frameworkService.getStructure(name);
      setFrameworkTests(response.data.data?.tests || []);
    } catch {
      // silently fail
    }
  };

  const loadSavedScripts = async () => {
    setLoadingScripts(true);
    try {
      const response = await automationService.listScripts();
      setSavedScripts(response.data.data || []);
    } catch {
      // silently fail
    } finally {
      setLoadingScripts(false);
    }
  };

  // Auto-populate script path from context if navigating from ScriptGeneration
  useEffect(() => {
    if (state.scriptPathForExecution) {
      const { scriptType, scriptPath: path } = state.scriptPathForExecution;
      setActiveTab(scriptType);
      if (scriptType === 'playwright') setScriptPath(path);
      else if (scriptType === 'api') setCollectionPath(path);
      else if (scriptType === 'performance') setK6Path(path);
      
      // Clear the context after using it
      dispatch({ type: 'SET_SCRIPT_PATH_FOR_EXECUTION', payload: null });
    }
  }, [state.scriptPathForExecution, dispatch]);

  // SSE streaming execution for Playwright resilient mode
  const executeWithStream = useCallback(async (path, config) => {
    setTerminalLogs([]);
    setHealingData(null);
    setExecStartTime(Date.now());
    dispatch({ type: 'SET_EXECUTION_RESULTS', payload: null });
    dispatch({ type: 'SET_ERROR', payload: null });
    setExecuting(true);

    const abortController = new AbortController();
    abortRef.current = abortController;

    try {
      const response = await fetch(`${API_URL}/execution/playwright/resilient/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scriptPath: path, config }),
        signal: abortController.signal
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || `HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const evt = JSON.parse(line.slice(6));

            if (evt.type === 'done') {
              // Final result
              dispatch({ type: 'SET_EXECUTION_RESULTS', payload: evt.results });
              if (evt.results?.logs) {
                dispatch({ type: 'SET_EXECUTION_LOGS', payload: evt.results.logs });
              }
              if (evt.healing) {
                setHealingData(evt.healing);
              }
              // If execution still failed after self-heal attempts, push to Self-Heal page
              if (evt.results?.status === 'failed' && (!evt.healing?.healedSuccessfully)) {
                dispatch({
                  type: 'SET_UNHEALED_FAILURE',
                  payload: {
                    errors: evt.results.errors || [],
                    logs: evt.results.logs || [],
                    domSnapshot: evt.domSnapshot || null,
                    screenshotPath: evt.screenshotPath || null,
                    scriptPath: evt.scriptPath || null,
                    healing: evt.healing || null,
                    timestamp: evt.timestamp
                  }
                });
              }
              setTerminalLogs(prev => [...prev, { type: 'complete', message: `Execution complete — ${evt.results?.status}`, timestamp: evt.timestamp }]);
            } else if (evt.type === 'fatal') {
              dispatch({ type: 'SET_ERROR', payload: evt.message });
              setTerminalLogs(prev => [...prev, evt]);
            } else if (evt.type !== 'init') {
              setTerminalLogs(prev => [...prev, evt]);
            }
          } catch {
            // skip malformed SSE lines
          }
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        dispatch({ type: 'SET_ERROR', payload: err.message || 'Stream execution failed' });
        setTerminalLogs(prev => [...prev, { type: 'fatal', message: err.message, timestamp: new Date().toISOString() }]);
      }
    } finally {
      setExecuting(false);
      abortRef.current = null;
    }
  }, [dispatch]);

  // Helper to add a log line to the terminal
  const addLog = useCallback((type, message, extra = {}) => {
    setTerminalLogs(prev => [...prev, { type, message, timestamp: new Date().toISOString(), ...extra }]);
  }, []);

  // Framework test execution via SSE (npx playwright test)
  const executeFrameworkTest = useCallback(async (testFile, headed = false, project = '', selfHeal = false) => {
    setTerminalLogs([]);
    setHealingData(null);
    setExecStartTime(Date.now());
    dispatch({ type: 'SET_EXECUTION_RESULTS', payload: null });
    dispatch({ type: 'SET_ERROR', payload: null });
    setExecuting(true);

    const abortController = new AbortController();
    abortRef.current = abortController;

    try {
      const body = { testFile, headed };
      if (project && project !== 'all') body.project = project;
      if (selfHeal) { body.selfHeal = true; body.maxRetries = 3; }
      const response = await fetch(`${API_URL}/framework/${selectedFramework}/run-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: abortController.signal
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody.error || `HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue;
          try {
            const evt = JSON.parse(line.slice(6));

            if (evt.type === 'done') {
              dispatch({ type: 'SET_EXECUTION_RESULTS', payload: evt.results });
              if (evt.healing) {
                setHealingData(evt.healing);
              }
              setTerminalLogs(prev => [...prev, { type: 'complete', message: `Execution complete — ${evt.results?.status}`, timestamp: evt.timestamp }]);
            } else if (evt.type === 'fatal') {
              dispatch({ type: 'SET_ERROR', payload: evt.message });
              setTerminalLogs(prev => [...prev, evt]);
            } else if (evt.type !== 'init') {
              setTerminalLogs(prev => [...prev, evt]);
            }
          } catch {
            // skip malformed SSE lines
          }
        }
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        dispatch({ type: 'SET_ERROR', payload: err.message || 'Framework execution failed' });
        setTerminalLogs(prev => [...prev, { type: 'fatal', message: err.message, timestamp: new Date().toISOString() }]);
      }
    } finally {
      setExecuting(false);
      abortRef.current = null;
    }
  }, [dispatch, selectedFramework]);

  const handleExecute = async () => {
    setExecuting(true);
    setHealingData(null);
    setTerminalLogs([]);
    setExecStartTime(Date.now());
    dispatch({ type: 'SET_ERROR', payload: null });
    dispatch({ type: 'SET_EXECUTION_RESULTS', payload: null });

    const inputPath = getInputValue();

    // Detect if this is a framework test
    if (activeTab === 'playwright' && (inputPath.includes('frameworks') || frameworkTests.some(t => t.name === inputPath || t.path === inputPath))) {
      await executeFrameworkTest(inputPath, headedMode, browserProject, selfHealEnabled);
      return;
    }

    // If Playwright + self-heal, use SSE stream
    if (activeTab === 'playwright' && selfHealEnabled) {
      await executeWithStream(scriptPath, {
        headless: true,
        persistFixes: true,
        maxRetries: 3
      });
      return;
    }

    // Non-streamed execution — emit terminal lifecycle logs
    const modeLabel = activeTab === 'playwright' ? 'Playwright' : activeTab === 'api' ? 'API (Newman)' : 'k6 Performance';
    addLog('phase', `Starting ${modeLabel} execution...`);
    addLog('log', `Script: ${inputPath}`);

    try {
      let response;
      switch (activeTab) {
        case 'playwright':
          addLog('log', 'Launching browser (headless)...');
          response = await executionService.executePlaywright(scriptPath, { headless: true });
          break;
        case 'api':
          addLog('log', 'Running Newman collection...');
          response = await executionService.executeAPI(collectionPath);
          break;
        case 'performance':
          addLog('log', 'Running k6 performance test...');
          response = await executionService.executePerformance(k6Path);
          break;
      }

      const results = response.data.data?.results || response.data;
      dispatch({ type: 'SET_EXECUTION_RESULTS', payload: results });

      // Replay console logs from the result into terminal
      const consoleLogs = response.data.data?.results?.logs || results?.logs || [];
      if (consoleLogs.length > 0) {
        dispatch({ type: 'SET_EXECUTION_LOGS', payload: consoleLogs });
        consoleLogs.forEach(log => {
          addLog('console', log.text, { level: log.level });
        });
      }

      // Show errors in terminal
      const errors = results?.errors || [];
      errors.forEach(err => {
        addLog('error', err.message || String(err));
      });

      const status = results?.status || (results?.failed > 0 ? 'failed' : 'passed');
      const duration = results?.duration ? `${results.duration}ms` : '';
      addLog('complete', `Execution finished — ${status} ${duration}`.trim());
    } catch (error) {
      const errData = error.response?.data?.error;
      const errMsg = typeof errData === 'string' ? errData : errData?.message || error.message || 'Execution failed';
      dispatch({ type: 'SET_ERROR', payload: errMsg });
      addLog('error', errMsg);
      addLog('complete', 'Execution failed');
    } finally {
      setExecuting(false);
    }
  };

  const handleCancel = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      setTerminalLogs(prev => [...prev, { type: 'error', message: 'Execution cancelled by user.', timestamp: new Date().toISOString() }]);
    }
  };

  const tabs = [
    { id: 'playwright', label: '🎭 Playwright', placeholder: 'Path to Playwright script...' },
    { id: 'api', label: '🌐 API (Newman)', placeholder: 'Path to Postman collection...' },
    { id: 'performance', label: '⚡ k6 Performance', placeholder: 'Path to k6 script...' }
  ];

  const getInputValue = () => {
    if (activeTab === 'playwright') return scriptPath;
    if (activeTab === 'api') return collectionPath;
    return k6Path;
  };

  const setInputValue = (val) => {
    if (activeTab === 'playwright') setScriptPath(val);
    else if (activeTab === 'api') setCollectionPath(val);
    else setK6Path(val);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Execute Tests</h1>
        <p className="text-gray-500 mt-1">Run Playwright, API, and performance tests with optional self-healing</p>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-200">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-5 py-3 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'border-b-2 border-brand-600 text-brand-700'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Saved Scripts */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="font-semibold text-gray-800 mb-3">📂 Saved Scripts</h2>
        {loadingScripts ? (
          <p className="text-sm text-gray-400">Loading scripts...</p>
        ) : savedScripts.filter(s => {
          if (activeTab === 'playwright') return s.scriptType === 'playwright';
          if (activeTab === 'api') return s.scriptType === 'api';
          return s.scriptType === 'performance';
        }).length === 0 ? (
          <p className="text-sm text-gray-400">No saved scripts for this type. Generate and save scripts first.</p>
        ) : (
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {savedScripts
              .filter(s => {
                if (activeTab === 'playwright') return s.scriptType === 'playwright';
                if (activeTab === 'api') return s.scriptType === 'api';
                return s.scriptType === 'performance';
              })
              .map((script) => (
                <button
                  key={script.id}
                  onClick={() => setInputValue(script.scriptPath)}
                  className={`w-full text-left p-3 rounded-lg border transition-all ${
                    getInputValue() === script.scriptPath
                      ? 'border-brand-500 bg-brand-50'
                      : 'border-gray-100 bg-gray-50 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-mono text-gray-800 truncate">{script.filename}</p>
                      <p className="text-xs text-gray-400 mt-0.5">{new Date(script.createdAt).toLocaleString()}</p>
                    </div>
                    {script.requirementId && (
                      <span className="text-xs text-brand-600 bg-brand-100 px-2 py-0.5 rounded-full flex-shrink-0 ml-2">Linked</span>
                    )}
                  </div>
                </button>
              ))}
          </div>
        )}
      </div>

      {/* Framework Tests */}
      {activeTab === 'playwright' && frameworks.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-gray-800">🧪 Framework Tests</h2>
            <select
              value={selectedFramework}
              onChange={(e) => setSelectedFramework(e.target.value)}
              className="text-sm border border-gray-200 rounded-lg px-2 py-1"
            >
              {frameworks.map(fw => (
                <option key={fw.name} value={fw.name}>{fw.name}</option>
              ))}
            </select>
          </div>
          {frameworkTests.length === 0 ? (
            <p className="text-sm text-gray-400">No tests in framework. Generate and save tests from Script Generation.</p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto">
              {frameworkTests.map((test) => (
                <button
                  key={test.name}
                  onClick={() => {
                    setActiveTab('playwright');
                    setScriptPath(test.name);
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-all ${
                    scriptPath === test.name
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-gray-100 bg-gray-50 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="text-xs bg-indigo-100 text-indigo-700 px-2 py-0.5 rounded-full">{selectedFramework}</span>
                    <p className="text-sm font-mono text-gray-800 truncate">{test.name}</p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Script Path Input + Self-Heal Toggle */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Script / Collection Path</label>
          <div className="flex gap-3">
            <input
              type="text"
              value={getInputValue()}
              onChange={(e) => setInputValue(e.target.value)}
              placeholder={tabs.find(t => t.id === activeTab)?.placeholder}
              className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            />
            <button
              onClick={handleExecute}
              disabled={executing || !getInputValue().trim()}
              className="px-6 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:opacity-50 font-medium transition-colors"
            >
              {executing ? '⏳ Running...' : '▶️ Execute'}
            </button>
            {executing && (
              <button
                onClick={handleCancel}
                className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 font-medium transition-colors"
              >
                ✕ Stop
              </button>
            )}
          </div>
        </div>

        {/* Framework Options — only for framework tests */}
        {activeTab === 'playwright' && frameworkTests.some(t => t.name === getInputValue() || t.path === getInputValue()) && (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-4 p-3 bg-gradient-to-r from-indigo-50 to-blue-50 rounded-lg border border-indigo-200">
              <div className="flex-1">
                <p className="text-sm font-semibold text-indigo-800">Headed Mode (Show Browser)</p>
                <p className="text-xs text-indigo-600">
                  Open a visible browser window during test execution
                </p>
              </div>
              <button
                onClick={() => setHeadedMode(!headedMode)}
                className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                  headedMode ? 'bg-indigo-600' : 'bg-gray-300'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform shadow ${
                    headedMode ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            <div className="flex items-center gap-4 p-3 bg-gradient-to-r from-slate-50 to-gray-50 rounded-lg border border-gray-200">
              <div className="flex-1">
                <p className="text-sm font-semibold text-gray-800">Browser</p>
                <p className="text-xs text-gray-500">
                  Select which browser engine to run tests on
                </p>
              </div>
              <select
                value={browserProject}
                onChange={(e) => setBrowserProject(e.target.value)}
                className="text-sm border border-gray-300 rounded-lg px-3 py-1.5 bg-white focus:ring-2 focus:ring-indigo-500"
              >
                <option value="all">All Browsers</option>
                <option value="chromium">Chromium</option>
                <option value="firefox">Firefox</option>
                <option value="webkit">WebKit (Safari)</option>
              </select>
            </div>
          </div>
        )}

        {/* Self-Heal Toggle — only for Playwright */}
        {activeTab === 'playwright' && (
          <div className="flex items-center justify-between p-3 bg-gradient-to-r from-brand-50 to-purple-50 rounded-lg border border-brand-200">
            <div>
              <p className="text-sm font-semibold text-brand-800">Self-Healing Mode</p>
              <p className="text-xs text-brand-600">
                Auto-fix broken locators using GPT-4o Vision + DOM analysis (up to 3 retries)
              </p>
            </div>
            <button
              onClick={() => setSelfHealEnabled(!selfHealEnabled)}
              className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${
                selfHealEnabled ? 'bg-brand-600' : 'bg-gray-300'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform shadow ${
                  selfHealEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        )}

        {executing && selfHealEnabled && activeTab === 'playwright' && (
          <div className="flex items-center gap-2 text-sm text-brand-700 bg-brand-50 p-3 rounded-lg animate-pulse">
            <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            Running with self-healing enabled... AI will auto-fix broken selectors if found
          </div>
        )}
      </div>

      {/* Live Terminal — always visible during/after execution */}
      <LiveTerminal logs={terminalLogs} isRunning={executing} startTime={execStartTime} />

      {/* Healing Results */}
      {healingData && healingData.wasHealed && (
        <div className={`rounded-xl border overflow-hidden ${
          healingData.healedSuccessfully
            ? 'border-green-300 bg-green-50'
            : 'border-amber-300 bg-amber-50'
        }`}>
          <div className={`px-6 py-4 ${
            healingData.healedSuccessfully ? 'bg-green-100' : 'bg-amber-100'
          }`}>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-gray-800">
                {healingData.healedSuccessfully ? '🩹 Self-Healed Successfully' : '⚠️ Healing Attempted'}
              </h2>
              <span className="text-xs px-2 py-1 bg-white rounded-full text-gray-600">
                {healingData.totalAttempts} attempt{healingData.totalAttempts > 1 ? 's' : ''}
              </span>
            </div>
          </div>

          <div className="p-6 space-y-3">
            {healingData.history.map((heal, i) => (
              <div key={i} className="bg-white rounded-lg p-4 border border-gray-200">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-xs font-bold text-gray-500">Attempt {heal.attempt}</span>
                  {heal.confidence && (
                    <span className={`text-xs px-2 py-0.5 rounded-full ${
                      heal.confidence >= 0.8 ? 'bg-green-100 text-green-700' : 'bg-yellow-100 text-yellow-700'
                    }`}>
                      {(heal.confidence * 100).toFixed(0)}% confidence
                    </span>
                  )}
                  {heal.strategy && (
                    <span className="text-xs px-2 py-0.5 bg-brand-100 text-brand-700 rounded-full">
                      {heal.strategy}
                    </span>
                  )}
                </div>

                {heal.failedSelector && (
                  <div className="space-y-1">
                    <div className="flex items-start gap-2">
                      <span className="text-red-500 text-xs font-mono mt-0.5">✗</span>
                      <div>
                        <p className="text-xs text-gray-500">Failed selector:</p>
                        <code className="text-xs text-red-600 bg-red-50 px-2 py-0.5 rounded">{heal.failedSelector}</code>
                      </div>
                    </div>
                    {heal.newSelector && (
                      <div className="flex items-start gap-2">
                        <span className="text-green-500 text-xs font-mono mt-0.5">✓</span>
                        <div>
                          <p className="text-xs text-gray-500">Fixed to:</p>
                          <code className="text-xs text-green-600 bg-green-50 px-2 py-0.5 rounded">{heal.newSelector}</code>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {heal.error && (
                  <p className="text-xs text-red-600 mt-1">Heal error: {heal.error}</p>
                )}
              </div>
            ))}

            {healingData.healedSuccessfully && (
              <p className="text-sm text-green-700 font-medium">
                Script was patched and saved to disk. Future runs will use the corrected selectors.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Execution Results */}
      {state.executionResults && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className={`px-6 py-4 ${state.executionResults.status === 'passed' ? 'bg-green-50' : 'bg-red-50'}`}>
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-gray-800">
                {state.executionResults.status === 'passed' ? '✅' : '❌'} Execution Results
              </h2>
              <span className="text-sm text-gray-500">{state.executionResults.duration}ms</span>
            </div>
          </div>

          <div className="p-6 grid grid-cols-3 gap-4">
            <div className="text-center p-3 bg-green-50 rounded-lg">
              <p className="text-2xl font-bold text-green-700">{state.executionResults.passed || 0}</p>
              <p className="text-xs text-green-600">Passed</p>
            </div>
            <div className="text-center p-3 bg-red-50 rounded-lg">
              <p className="text-2xl font-bold text-red-700">{state.executionResults.failed || 0}</p>
              <p className="text-xs text-red-600">Failed</p>
            </div>
            <div className="text-center p-3 bg-gray-50 rounded-lg">
              <p className="text-2xl font-bold text-gray-700">{state.executionResults.skipped || 0}</p>
              <p className="text-xs text-gray-600">Skipped</p>
            </div>
          </div>

          {/* Errors */}
          {state.executionResults.errors?.length > 0 && (
            <div className="px-6 pb-6">
              <h3 className="font-medium text-red-700 mb-2">Errors</h3>
              {state.executionResults.errors.map((err, i) => (
                <pre key={i} className="text-xs bg-red-50 text-red-800 p-3 rounded overflow-x-auto mb-2">
                  {err.message}
                </pre>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Scheduled Runs & Healing History */}
      {activeTab === 'playwright' && frameworks.length > 0 && (
        <SchedulePanel framework={selectedFramework} frameworks={frameworks} />
      )}

    </div>
  );
};

// ─── Schedule & Healing History Panel ─────────────────────────────
const SchedulePanel = ({ framework, frameworks }) => {
  const [schedules, setSchedules] = useState([]);
  const [healingStats, setHealingStats] = useState(null);
  const [healingRecords, setHealingRecords] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [cleanupDays, setCleanupDays] = useState(7);
  const [newSchedule, setNewSchedule] = useState({
    framework: framework,
    testFile: '',
    intervalMinutes: 1440,
    selfHeal: true,
    maxRetries: 3,
    enabled: true
  });

  useEffect(() => {
    setNewSchedule(prev => ({ ...prev, framework }));
  }, [framework]);

  useEffect(() => {
    loadSchedules();
    loadHealingHistory();
  }, [framework]);

  const loadSchedules = async () => {
    try {
      const res = await frameworkService.listSchedules();
      setSchedules(res.data.data || []);
    } catch { /* silently fail */ }
    setLoading(false);
  };

  const loadHealingHistory = async () => {
    try {
      const res = await frameworkService.getHealingHistory(framework);
      setHealingStats(res.data.data?.stats || null);
      setHealingRecords(res.data.data?.records || []);
    } catch { /* silently fail */ }
  };

  const handleCreateSchedule = async () => {
    try {
      await frameworkService.upsertSchedule(newSchedule);
      loadSchedules();
    } catch (err) {
      console.error('Failed to create schedule:', err);
    }
  };

  const handleDeleteSchedule = async (id) => {
    try {
      await frameworkService.deleteSchedule(id);
      loadSchedules();
    } catch (err) {
      console.error('Failed to delete schedule:', err);
    }
  };

  const handleTriggerNow = async (id) => {
    try {
      await frameworkService.triggerSchedule(id);
      setTimeout(loadSchedules, 2000);
    } catch (err) {
      console.error('Failed to trigger schedule:', err);
    }
  };

  const handleToggle = async (schedule) => {
    try {
      await frameworkService.upsertSchedule({ ...schedule, enabled: !schedule.enabled });
      loadSchedules();
    } catch (err) {
      console.error('Failed to toggle schedule:', err);
    }
  };

  const handleCleanupGenerated = async () => {
    try {
      const res = await frameworkService.cleanupGeneratedTests(framework, cleanupDays);
      const info = res.data?.data;
      alert(`Generated cleanup done. Deleted: ${info?.deleted ?? 0}, Kept: ${info?.kept ?? 0}`);
    } catch (err) {
      console.error('Failed to cleanup generated tests:', err);
      alert('Failed to cleanup generated tests');
    }
  };

  const intervalOptions = [
    { label: 'Every 30 min', value: 30 },
    { label: 'Every hour', value: 60 },
    { label: 'Every 6 hours', value: 360 },
    { label: 'Every 12 hours', value: 720 },
    { label: 'Daily', value: 1440 },
    { label: 'Weekly', value: 10080 }
  ];

  return (
    <div className="space-y-4">
      {/* Healing History Stats */}
      {healingStats && healingStats.total > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-semibold text-gray-800">📊 Healing History</h2>
            <button
              onClick={() => setShowHistory(!showHistory)}
              className="text-xs text-brand-600 hover:text-brand-800"
            >
              {showHistory ? 'Hide details' : 'Show details'}
            </button>
          </div>
          <div className="grid grid-cols-4 gap-3 text-center">
            <div className="p-2 bg-gray-50 rounded-lg">
              <p className="text-lg font-bold text-gray-700">{healingStats.total}</p>
              <p className="text-xs text-gray-500">Total Heals</p>
            </div>
            <div className="p-2 bg-green-50 rounded-lg">
              <p className="text-lg font-bold text-green-700">{healingStats.successful}</p>
              <p className="text-xs text-green-600">Successful</p>
            </div>
            <div className="p-2 bg-red-50 rounded-lg">
              <p className="text-lg font-bold text-red-700">{healingStats.failed}</p>
              <p className="text-xs text-red-600">Failed</p>
            </div>
            <div className="p-2 bg-blue-50 rounded-lg">
              <p className="text-lg font-bold text-blue-700">
                {healingStats.total > 0 ? ((healingStats.successful / healingStats.total) * 100).toFixed(0) : 0}%
              </p>
              <p className="text-xs text-blue-600">Success Rate</p>
            </div>
          </div>
          {showHistory && healingRecords.length > 0 && (
            <div className="mt-4 space-y-2 max-h-60 overflow-y-auto">
              {healingRecords.slice().reverse().map((r, i) => (
                <div key={i} className={`text-xs p-2 rounded border ${r.success ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-mono">{r.oldSelector?.substring(0, 40)}...</span>
                    <span className="text-gray-500">{new Date(r.timestamp).toLocaleString()}</span>
                  </div>
                  {r.newSelector && <span className="text-green-700">→ {r.newSelector.substring(0, 40)}</span>}
                  {r.confidence && <span className="ml-2 text-gray-500">({(r.confidence * 100).toFixed(0)}%)</span>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Schedule Management */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="font-semibold text-gray-800 mb-4">📅 Scheduled Test Runs</h2>
        <div className="mb-4 p-3 rounded-lg border border-amber-200 bg-amber-50 flex items-end gap-3">
          <div>
            <label className="text-xs text-gray-600">Cleanup generated tests older than (days)</label>
            <input
              type="number"
              min="0"
              value={cleanupDays}
              onChange={(e) => setCleanupDays(parseInt(e.target.value || '0', 10))}
              className="w-28 text-sm border border-gray-300 rounded px-2 py-1 mt-1 bg-white"
            />
          </div>
          <button
            onClick={handleCleanupGenerated}
            className="px-3 py-1.5 bg-amber-600 text-white text-sm rounded hover:bg-amber-700 transition-colors"
          >
            Cleanup `tests/generated`
          </button>
        </div>

        {/* Existing schedules */}
        {schedules.length > 0 && (
          <div className="space-y-2 mb-4">
            {schedules.map((s) => (
              <div key={s.id} className={`flex items-center justify-between p-3 rounded-lg border ${s.enabled ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-800">{s.framework}</span>
                    {s.testFile && <span className="text-xs font-mono text-gray-500">/ {s.testFile}</span>}
                    <span className={`text-xs px-2 py-0.5 rounded-full ${s.enabled ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                      {s.enabled ? 'Active' : 'Paused'}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 mt-1">
                    <span className="text-xs text-gray-500">
                      Every {intervalOptions.find(o => o.value === s.intervalMinutes)?.label.replace('Every ', '') || `${s.intervalMinutes}m`}
                    </span>
                    {s.selfHeal && <span className="text-xs text-brand-600">🩹 Self-heal</span>}
                    {s.lastStatus && (
                      <span className={`text-xs ${s.lastStatus === 'passed' ? 'text-green-600' : s.lastStatus === 'failed' ? 'text-red-600' : 'text-gray-500'}`}>
                        Last: {s.lastStatus}
                      </span>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button onClick={() => handleTriggerNow(s.id)} className="text-xs px-2 py-1 bg-blue-100 text-blue-700 rounded hover:bg-blue-200" title="Run now">▶</button>
                  <button onClick={() => handleToggle(s)} className="text-xs px-2 py-1 bg-gray-100 text-gray-700 rounded hover:bg-gray-200" title="Toggle">
                    {s.enabled ? '⏸' : '▶'}
                  </button>
                  <button onClick={() => handleDeleteSchedule(s.id)} className="text-xs px-2 py-1 bg-red-100 text-red-700 rounded hover:bg-red-200" title="Delete">✕</button>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Add new schedule */}
        <div className="border border-dashed border-gray-300 rounded-lg p-4">
          <p className="text-sm font-medium text-gray-700 mb-3">Add Scheduled Run</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-gray-500">Framework</label>
              <select
                value={newSchedule.framework}
                onChange={e => setNewSchedule(prev => ({ ...prev, framework: e.target.value }))}
                className="w-full text-sm border border-gray-200 rounded px-2 py-1.5 mt-1"
              >
                {frameworks.map(fw => <option key={fw.name} value={fw.name}>{fw.name}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500">Interval</label>
              <select
                value={newSchedule.intervalMinutes}
                onChange={e => setNewSchedule(prev => ({ ...prev, intervalMinutes: parseInt(e.target.value) }))}
                className="w-full text-sm border border-gray-200 rounded px-2 py-1.5 mt-1"
              >
                {intervalOptions.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs text-gray-500">Test File (blank = all)</label>
              <input
                type="text"
                value={newSchedule.testFile}
                onChange={e => setNewSchedule(prev => ({ ...prev, testFile: e.target.value }))}
                placeholder="e.g. CreateAccount.spec.ts"
                className="w-full text-sm border border-gray-200 rounded px-2 py-1.5 mt-1"
              />
            </div>
            <div className="flex items-end gap-3">
              <label className="flex items-center gap-2 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={newSchedule.selfHeal}
                  onChange={e => setNewSchedule(prev => ({ ...prev, selfHeal: e.target.checked }))}
                  className="rounded border-gray-300"
                />
                Self-heal
              </label>
              <button
                onClick={handleCreateSchedule}
                className="px-4 py-1.5 bg-brand-600 text-white text-sm rounded hover:bg-brand-700 transition-colors"
              >
                + Add
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default TestExecution;
