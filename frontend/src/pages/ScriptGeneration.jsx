import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { automationService, requirementsService, frameworkService, settingsService, orchestrationService } from '../services/api';
import { useNavigate } from 'react-router-dom';

const scriptTypes = [
  { id: 'playwright', label: 'Playwright UI Tests', icon: '🎭' },
  { id: 'api', label: 'API Tests (Newman)', icon: '🌐' },
  { id: 'performance', label: 'k6 Performance', icon: '⚡' }
];

const ScriptGeneration = () => {
  const { state, dispatch } = useApp();
  const navigate = useNavigate();
  const [selected, setSelected] = useState([]);
  const [generating, setGenerating] = useState(false);
  const [savingScript, setSavingScript] = useState(null);
  const [context, setContext] = useState('');
  const [savedRequirements, setSavedRequirements] = useState([]);
  const [loadingReqs, setLoadingReqs] = useState(true);
  const [selectedRequirement, setSelectedRequirement] = useState(null);

  // Framework state
  const [frameworks, setFrameworks] = useState([]);
  const [selectedFramework, setSelectedFramework] = useState('');
  const [frameworkStructure, setFrameworkStructure] = useState(null);
  const [savingToFramework, setSavingToFramework] = useState(null);
  const [frameworkSaveResult, setFrameworkSaveResult] = useState(null);

  // Model selection state
  const [availableModels, setAvailableModels] = useState([]);
  const [selectedModel, setSelectedModel] = useState('');
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [runMode, setRunMode] = useState('single');
  const [sourceType, setSourceType] = useState('manual');
  const [idType, setIdType] = useState('workItemId');
  const [idValue, setIdValue] = useState('');
  const [outputMode, setOutputMode] = useState('both');
  const [domainInput, setDomainInput] = useState('');
  const [domainAllowlist, setDomainAllowlist] = useState([]);
  const [browserSelection, setBrowserSelection] = useState(['chromium', 'firefox', 'webkit']);
  const [appUrl, setAppUrl] = useState('');
  const [runningAgent, setRunningAgent] = useState(false);

  // Load saved requirements and frameworks on mount
  useEffect(() => {
    loadSavedRequirements();
    loadFrameworks();
    loadModels();
  }, []);

  // Load framework structure when selection changes
  useEffect(() => {
    if (selectedFramework) {
      loadFrameworkStructure(selectedFramework);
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

  const loadModels = async () => {
    try {
      const response = await settingsService.getModels();
      const models = response.data.data || [];
      setAvailableModels(models);
      // Default to gpt-4-turbo (current default)
      if (!selectedModel && models.length > 0) {
        setSelectedModel(models[0].id);
      }
    } catch {
      // silently fail
    }
  };

  const loadFrameworkStructure = async (name) => {
    try {
      const response = await frameworkService.getStructure(name);
      setFrameworkStructure(response.data.data);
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

  const toggleType = (type) => {
    setSelected(prev => prev.includes(type) ? prev.filter(t => t !== type) : [...prev, type]);
  };

  const handleGenerate = async () => {
    if (selected.length === 0) return;

    if (selected.includes('playwright') && !String(selectedFramework || '').trim()) {
      dispatch({
        type: 'SET_ERROR',
        payload: 'Select a framework so generated Playwright code uses your existing fixtures, page objects, and healing history.'
      });
      return;
    }

    setGenerating(true);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      // Build requirements from selected requirement or parsed document
      let requirements;
      if (selectedRequirement) {
        requirements = selectedRequirement.text.split('\n').filter(Boolean).map((text, i) => ({ id: `REQ-${i + 1}`, text }));
      } else if (state.parsedDocument?.requirements?.length > 0) {
        requirements = state.parsedDocument.requirements;
      } else {
        requirements = [];
      }

      const testData = state.parsedDocument?.testData || [];

      const response = await automationService.generateScripts(
        selected,
        requirements,
        testData,
        context,
        selectedModel || undefined,
        { runMode, sourceType, idType, idValue, outputMode, domainAllowlist, browsers: browserSelection, appUrl },
        selectedFramework || undefined
      );
      dispatch({ type: 'SET_GENERATED_SCRIPTS', payload: response.data.data.scripts });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Generation failed' });
    } finally {
      setGenerating(false);
    }
  };

  const toggleBrowser = (browser) => {
    setBrowserSelection((prev) => prev.includes(browser) ? prev.filter((b) => b !== browser) : [...prev, browser]);
  };

  const addDomain = () => {
    const trimmed = domainInput.trim().toLowerCase();
    if (!trimmed) return;
    if (!domainAllowlist.includes(trimmed)) {
      setDomainAllowlist((prev) => [...prev, trimmed]);
    }
    setDomainInput('');
  };

  const runFullAgent = async () => {
    if (!selectedFramework || !appUrl || domainAllowlist.length === 0) return;
    setRunningAgent(true);
    dispatch({ type: 'SET_ERROR', payload: null });
    try {
      const requirementText = selectedRequirement?.text || context || '';
      await orchestrationService.run({
        appUrl,
        frameworkName: selectedFramework,
        runMode,
        sourceType,
        idType,
        idValue,
        outputMode,
        domainAllowlist,
        browsers: browserSelection,
        healMaxAttempts: 4,
        manualRequirement: requirementText
      });
      dispatch({ type: 'SET_ERROR', payload: { success: true, message: 'Agent run started and completed. Check Execute/Reports.' } });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Agent run failed' });
    } finally {
      setRunningAgent(false);
    }
  };

  const handleSaveScript = async (scriptType, scriptContent) => {
    setSavingScript(scriptType);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      const requirementId = selectedRequirement?.id || null;
      const response = await automationService.saveScript(scriptType, scriptContent, requirementId);
      const { scriptPath } = response.data.data;

      // Store saved script path in context
      dispatch({ type: 'SET_SAVED_SCRIPT_PATH', payload: { scriptType, scriptPath } });
      
      // Show success message
      dispatch({ type: 'SET_ERROR', payload: { success: true, message: `✅ Script saved to: ${scriptPath}` } });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Failed to save script' });
    } finally {
      setSavingScript(null);
    }
  };

  const handleSaveToFramework = async (scriptType, scriptContent) => {
    if (!selectedFramework) return;
    setSavingToFramework(scriptType);
    setFrameworkSaveResult(null);

    try {
      const requirementId = selectedRequirement?.id || null;
      const testName = selectedRequirement?.title || `Generated_${scriptType}_${Date.now()}`;
      const filename = testName.replace(/[^a-zA-Z0-9_\-.]/g, '_') + '.spec.ts';

      const response = await frameworkService.saveTest(selectedFramework, filename, scriptContent, requirementId);
      const data = response.data.data;
      setFrameworkSaveResult({ scriptType, ...data });

      // Also set it in context for execution
      dispatch({ type: 'SET_SAVED_SCRIPT_PATH', payload: { scriptType, scriptPath: data.scriptPath } });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Failed to save to framework' });
    } finally {
      setSavingToFramework(null);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Generate Scripts</h1>
        <p className="text-gray-500 mt-1">AI-powered test script generation</p>
      </div>

      {/* Framework Selection */}
      {frameworks.length > 0 && (
        <div className="bg-blue-50 rounded-xl border border-blue-200 p-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-blue-800">🧪 Target Framework</h2>
              <p className="text-xs text-blue-600 mt-0.5">
                Generated Playwright tests will be saved into the framework&apos;s tests/ folder
              </p>
            </div>
            <select
              value={selectedFramework}
              onChange={(e) => setSelectedFramework(e.target.value)}
              className="px-3 py-2 border border-blue-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 bg-white"
            >
              {frameworks.map(fw => (
                <option key={fw.name} value={fw.name}>{fw.name}</option>
              ))}
            </select>
          </div>
          {frameworkStructure && (
            <div className="flex gap-4 mt-3 text-xs text-blue-700">
              <span>📄 {frameworkStructure.pages?.length || 0} pages</span>
              <span>🧪 {frameworkStructure.tests?.length || 0} tests</span>
              <span>🔧 {frameworkStructure.utilities?.length || 0} utilities</span>
            </div>
          )}
        </div>
      )}

      {/* Saved Requirements Selection */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="font-semibold text-gray-800 mb-3">📂 Select Requirement</h2>
        {loadingReqs ? (
          <p className="text-sm text-gray-400">Loading saved requirements...</p>
        ) : savedRequirements.length === 0 ? (
          <p className="text-sm text-gray-400">No saved requirements. Go to "Plan Automation" to save requirements first.</p>
        ) : (
          <div className="space-y-2">
            {savedRequirements.map((req) => (
              <button
                key={req.id}
                onClick={() => setSelectedRequirement(selectedRequirement?.id === req.id ? null : req)}
                className={`w-full text-left p-4 rounded-lg border-2 transition-all ${
                  selectedRequirement?.id === req.id
                    ? 'border-brand-500 bg-brand-50 shadow-md'
                    : 'border-gray-100 bg-gray-50 hover:border-gray-300'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-gray-800 truncate">{req.title}</p>
                    <p className="text-xs text-gray-500 mt-1 line-clamp-2">{req.text}</p>
                  </div>
                  <div className="flex-shrink-0 flex items-center gap-2">
                    {req.plan && <span className="text-xs text-green-600 bg-green-100 px-2 py-0.5 rounded-full">Plan</span>}
                    {req.scripts?.length > 0 && (
                      <span className="text-xs text-brand-600 bg-brand-100 px-2 py-0.5 rounded-full">{req.scripts.length} script(s)</span>
                    )}
                    <span className="text-xs text-gray-400">{new Date(req.createdAt).toLocaleDateString()}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Script Type Selection */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {scriptTypes.map((type) => (
          <button
            key={type.id}
            onClick={() => toggleType(type.id)}
            className={`p-5 rounded-xl border-2 text-left transition-all ${
              selected.includes(type.id)
                ? 'border-brand-500 bg-brand-50 shadow-md'
                : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
          >
            <span className="text-3xl">{type.icon}</span>
            <h3 className="font-semibold text-gray-800 mt-2">{type.label}</h3>
          </button>
        ))}
      </div>

      {/* Model Selection — Collapsible Dropdown */}
      {availableModels.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <button
            type="button"
            onClick={() => setModelDropdownOpen(!modelDropdownOpen)}
            className="w-full flex items-center justify-between px-5 py-3.5 hover:bg-gray-50 transition-colors"
          >
            <div className="flex items-center gap-3">
              <span className="text-lg">🤖</span>
              <div className="text-left">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-gray-800">{availableModels.find(m => m.id === selectedModel)?.label || 'Select Model'}</span>
                  {(() => {
                    const m = availableModels.find(m => m.id === selectedModel);
                    if (!m) return null;
                    return (
                      <>
                        <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                          m.quality === 'High' ? 'bg-green-100 text-green-700' :
                          m.quality === 'Medium' ? 'bg-yellow-100 text-yellow-700' :
                          'bg-gray-100 text-gray-600'
                        }`}>{m.quality}</span>
                        <span className="text-xs text-gray-400 font-mono">{m.costMultiplier}</span>
                      </>
                    );
                  })()}
                </div>
                <p className="text-xs text-gray-400 mt-0.5">
                  {availableModels.find(m => m.id === selectedModel)?.description || 'Choose an AI model'}
                </p>
              </div>
            </div>
            <svg className={`w-4 h-4 text-gray-400 transition-transform ${modelDropdownOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
            </svg>
          </button>

          {modelDropdownOpen && (
            <div className="border-t border-gray-100 px-3 py-2 bg-gray-50/50 max-h-72 overflow-y-auto">
              {availableModels.map(m => (
                <button
                  key={m.id}
                  onClick={() => { setSelectedModel(m.id); setModelDropdownOpen(false); }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm transition-all mb-1 last:mb-0 ${
                    selectedModel === m.id
                      ? 'bg-brand-50 border border-brand-300 shadow-sm'
                      : 'hover:bg-white border border-transparent hover:border-gray-200 hover:shadow-sm'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    {selectedModel === m.id
                      ? <span className="w-4 h-4 rounded-full bg-brand-600 flex items-center justify-center"><svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg></span>
                      : <span className="w-4 h-4 rounded-full border-2 border-gray-300" />
                    }
                    <span className={`font-medium ${selectedModel === m.id ? 'text-brand-700' : 'text-gray-700'}`}>{m.label}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                      m.quality === 'High' ? 'bg-green-100 text-green-700' :
                      m.quality === 'Medium' ? 'bg-yellow-100 text-yellow-700' :
                      'bg-gray-100 text-gray-500'
                    }`}>{m.quality}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="text-gray-400">{m.approxPerCall}/call</span>
                    <span className="text-gray-300 font-mono w-10 text-right">{m.costMultiplier}</span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Additional Context */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
        <h2 className="font-semibold text-gray-800">Generation Options</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <select value={runMode} onChange={(e) => setRunMode(e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
            <option value="single">Single</option>
            <option value="batch">Batch</option>
          </select>
          <select value={sourceType} onChange={(e) => setSourceType(e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
            <option value="manual">Manual</option>
            <option value="adoBoards">ADO Boards</option>
            <option value="adoTestPlans">ADO Test Plans</option>
          </select>
          <select value={idType} onChange={(e) => setIdType(e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
            <option value="workItemId">WorkItem ID</option>
            <option value="userStoryId">User Story ID</option>
          </select>
          <input value={idValue} onChange={(e) => setIdValue(e.target.value)} placeholder="WorkItem/User Story ID" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
          <select value={outputMode} onChange={(e) => setOutputMode(e.target.value)} className="px-3 py-2 border border-gray-300 rounded-lg text-sm">
            <option value="spec">Spec only</option>
            <option value="pom">POM only</option>
            <option value="both">Both</option>
          </select>
          <input value={appUrl} onChange={(e) => setAppUrl(e.target.value)} placeholder="App URL (for crawl + execution)" className="px-3 py-2 border border-gray-300 rounded-lg text-sm" />
        </div>
        <div className="space-y-2">
          <p className="text-xs text-gray-500">Allowed Domains</p>
          <div className="flex gap-2">
            <input value={domainInput} onChange={(e) => setDomainInput(e.target.value)} placeholder="example.com" className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm" />
            <button type="button" onClick={addDomain} className="px-3 py-2 bg-gray-100 rounded-lg text-sm">Add</button>
          </div>
          <div className="flex flex-wrap gap-2">
            {domainAllowlist.map((domain) => (
              <button key={domain} type="button" onClick={() => setDomainAllowlist((prev) => prev.filter((d) => d !== domain))} className="text-xs px-2 py-1 rounded-full bg-blue-100 text-blue-700">
                {domain} ×
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {['chromium', 'firefox', 'webkit'].map((browser) => (
            <button
              key={browser}
              type="button"
              onClick={() => toggleBrowser(browser)}
              className={`text-xs px-3 py-1.5 rounded-full border ${browserSelection.includes(browser) ? 'bg-brand-100 border-brand-400 text-brand-700' : 'bg-white border-gray-300 text-gray-500'}`}
            >
              {browser}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="font-semibold text-gray-800 mb-3">Additional Context (Optional)</h2>
        <textarea
          value={context}
          onChange={(e) => setContext(e.target.value)}
          placeholder="Add any extra context for the AI, e.g. base URL, auth flow, specific patterns..."
          className="w-full h-24 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent resize-none"
        />
      </div>

      {/* Generate Button */}
      <button
        onClick={handleGenerate}
        disabled={generating || selected.length === 0}
        className="w-full py-3 bg-brand-600 text-white rounded-xl hover:bg-brand-700 disabled:opacity-50 font-semibold transition-colors"
      >
        {generating ? `⏳ Generating with ${availableModels.find(m => m.id === selectedModel)?.label || 'AI'}...` : `⚡ Generate ${selected.length} Script(s)`}
      </button>
      <button
        onClick={runFullAgent}
        disabled={runningAgent || !selectedFramework || !appUrl || domainAllowlist.length === 0}
        className="w-full py-3 bg-indigo-600 text-white rounded-xl hover:bg-indigo-700 disabled:opacity-50 font-semibold transition-colors"
      >
        {runningAgent ? '⏳ Running End-to-End Agent...' : '🚀 Run End-to-End AI Agent'}
      </button>

      {/* Generated Scripts */}
      {Object.keys(state.generatedScripts).length > 0 && (
        <div className="space-y-4">
          {Object.entries(state.generatedScripts).map(([type, script]) => (
            <div key={type} className="bg-white rounded-xl border border-gray-200 overflow-hidden">
              <div className="px-6 py-3 bg-gray-800 text-white flex items-center justify-between">
                <span className="font-mono text-sm">{type}.test.js</span>
                <div className="flex gap-2">
                  <button
                    onClick={() => navigator.clipboard.writeText(script.content)}
                    className="text-xs px-2 py-1 bg-gray-700 rounded hover:bg-gray-600"
                  >
                    📋 Copy
                  </button>
                  <button
                    onClick={() => handleSaveScript(type, script.content)}
                    disabled={savingScript === type}
                    className="text-xs px-3 py-1 bg-green-600 rounded hover:bg-green-700 disabled:opacity-50 font-semibold"
                  >
                    {savingScript === type ? '💾 Saving...' : '💾 Save'}
                  </button>
                  {selectedFramework && type === 'playwright' && (
                    <button
                      onClick={() => handleSaveToFramework(type, script.content)}
                      disabled={savingToFramework === type}
                      className="text-xs px-3 py-1 bg-blue-600 rounded hover:bg-blue-700 disabled:opacity-50 font-semibold"
                    >
                      {savingToFramework === type ? '🧪 Saving...' : `🧪 Save to ${selectedFramework}`}
                    </button>
                  )}
                </div>
              </div>
              {state.savedScriptPaths?.[type] && (
                <div className="px-6 py-2 bg-green-50 border-b border-green-200 text-xs text-green-700 flex items-center gap-2">
                  <span>✅ Saved:</span>
                  <code className="bg-white px-2 py-1 rounded flex-1 overflow-hidden text-ellipsis">{state.savedScriptPaths[type]}</code>
                  <button
                    onClick={() => {
                      dispatch({ type: 'SET_SCRIPT_PATH_FOR_EXECUTION', payload: { scriptType: type, scriptPath: state.savedScriptPaths[type] } });
                      navigate('/execute');
                    }}
                    className="px-3 py-1 bg-green-600 text-white rounded hover:bg-green-700 font-semibold text-xs"
                  >
                    → Execute
                  </button>
                </div>
              )}
              {frameworkSaveResult?.scriptType === type && (
                <div className="px-6 py-2 bg-blue-50 border-b border-blue-200 text-xs text-blue-700 flex items-center gap-2">
                  <span>🧪 Saved to framework:</span>
                  <code className="bg-white px-2 py-1 rounded flex-1 overflow-hidden text-ellipsis">{frameworkSaveResult.filename}</code>
                  <button
                    onClick={() => {
                      dispatch({ type: 'SET_SCRIPT_PATH_FOR_EXECUTION', payload: { scriptType: type, scriptPath: frameworkSaveResult.scriptPath } });
                      navigate('/execute');
                    }}
                    className="px-3 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 font-semibold text-xs"
                  >
                    → Execute in Framework
                  </button>
                </div>
              )}
              <pre className="p-4 text-sm overflow-x-auto bg-gray-900 text-green-400 max-h-96">
                <code>{script.content}</code>
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default ScriptGeneration;
