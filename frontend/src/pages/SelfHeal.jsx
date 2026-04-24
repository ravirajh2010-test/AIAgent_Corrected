import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { healingService } from '../services/api';

const SelfHeal = () => {
  const { state, dispatch } = useApp();
  const [failedSelector, setFailedSelector] = useState('');
  const [domSnapshot, setDomSnapshot] = useState('');
  const [failureLog, setFailureLog] = useState('');
  const [scriptPath, setScriptPath] = useState('');
  const [healing, setHealing] = useState(false);
  const [activeTab, setActiveTab] = useState('suggest');
  const [importedFrom, setImportedFrom] = useState(null);

  // Auto-import from execution failures
  useEffect(() => {
    if (!state.unhealedFailure) return;

    const f = state.unhealedFailure;

    // Build failure log from errors
    const errorLines = (f.errors || []).map(e => e.message || String(e)).join('\n\n');
    const logLines = (f.logs || [])
      .filter(l => l.level === 'error' || l.level === 'warning')
      .map(l => `[${l.level}] ${l.text}`)
      .join('\n');
    const fullLog = [errorLines, logLines].filter(Boolean).join('\n---\n');

    if (fullLog) setFailureLog(fullLog);

    // Import DOM snapshot
    if (f.domSnapshot) {
      setDomSnapshot(JSON.stringify(f.domSnapshot, null, 2));
    }

    // Import script path
    if (f.scriptPath) setScriptPath(f.scriptPath);

    // Extract failed selector from first error
    const firstError = f.errors?.[0]?.message || '';
    const selectorPatterns = [
      /locator\(['"](.+?)['"]\)/,
      /page\.\w+\(['"](.+?)['"]\)/,
      /waiting for locator\(['"](.+?)['"]\)/,
      /getByRole\(['"](\w+)['"],?\s*\{[^}]*name:\s*['"](.+?)['"]/,
      /getByText\(['"](.+?)['"]\)/,
      /getByTestId\(['"](.+?)['"]\)/,
      /getByLabel\(['"](.+?)['"]\)/
    ];
    for (const pattern of selectorPatterns) {
      const match = firstError.match(pattern);
      if (match) {
        const selector = pattern.source.includes('getByRole') && match[2]
          ? `getByRole('${match[1]}', { name: '${match[2]}' })`
          : match[1];
        setFailedSelector(selector);
        break;
      }
    }

    setImportedFrom({
      timestamp: f.timestamp,
      healingAttempted: f.healing?.wasHealed || false,
      totalAttempts: f.healing?.totalAttempts || 0,
      history: f.healing?.history || []
    });

    // Switch to the right tab based on what data we have
    setActiveTab(f.domSnapshot ? 'suggest' : 'analyze');
  }, [state.unhealedFailure]);

  const handleSuggestLocators = async () => {
    if (!failedSelector.trim() || !domSnapshot.trim()) return;

    setHealing(true);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      const response = await healingService.suggestLocators(failedSelector, domSnapshot, failureLog);
      dispatch({ type: 'SET_HEALING_SUGGESTIONS', payload: response.data.data });
    } catch (error) {
      const msg = error.response?.data?.error;
      dispatch({ type: 'SET_ERROR', payload: typeof msg === 'string' ? msg : msg?.message || 'Healing failed' });
    } finally {
      setHealing(false);
    }
  };

  const handleAnalyzeFailure = async () => {
    if (!failureLog.trim()) return;

    setHealing(true);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      const response = await healingService.analyzeFailure(failureLog, null, domSnapshot);
      dispatch({ type: 'SET_HEALING_SUGGESTIONS', payload: response.data.data });
    } catch (error) {
      const msg = error.response?.data?.error;
      dispatch({ type: 'SET_ERROR', payload: typeof msg === 'string' ? msg : msg?.message || 'Analysis failed' });
    } finally {
      setHealing(false);
    }
  };

  const handleApplyFix = async (selector) => {
    if (!scriptPath || !failedSelector) return;
    try {
      await healingService.applyFix(scriptPath, failedSelector, selector);
      dispatch({ type: 'CLEAR_UNHEALED_FAILURE' });
      setImportedFrom(null);
    } catch (error) {
      const msg = error.response?.data?.error;
      dispatch({ type: 'SET_ERROR', payload: typeof msg === 'string' ? msg : msg?.message || 'Apply fix failed' });
    }
  };

  const handleDismissImport = () => {
    dispatch({ type: 'CLEAR_UNHEALED_FAILURE' });
    setImportedFrom(null);
    setFailureLog('');
    setDomSnapshot('');
    setFailedSelector('');
    setScriptPath('');
    dispatch({ type: 'SET_HEALING_SUGGESTIONS', payload: null });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Self-Heal</h1>
        <p className="text-gray-500 mt-1">Detect failed selectors and get AI-suggested fixes</p>
      </div>

      {/* Auto-Import Banner */}
      {importedFrom && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4">
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-3">
              <span className="text-xl mt-0.5">⚠️</span>
              <div>
                <p className="font-semibold text-amber-800 text-sm">Unhealed Failure Imported from Execution</p>
                <p className="text-xs text-amber-700 mt-0.5">
                  Self-healing was attempted during execution ({importedFrom.totalAttempts} attempt{importedFrom.totalAttempts !== 1 ? 's' : ''}) but the test still failed.
                  Failure log, DOM snapshot, and failed selector have been auto-imported below.
                </p>
                {importedFrom.history.length > 0 && (
                  <div className="mt-2 space-y-1">
                    {importedFrom.history.map((h, i) => (
                      <div key={i} className="text-xs text-amber-600">
                        Attempt {h.attempt}: <code className="bg-amber-100 px-1 rounded">{h.failedSelector}</code>
                        {h.newSelector && <> → <code className="bg-amber-100 px-1 rounded">{h.newSelector}</code> ({h.strategy}, {((h.confidence || 0) * 100).toFixed(0)}%)</>}
                        {h.error && <span className="text-red-600"> — {h.error}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <button onClick={handleDismissImport} className="text-amber-500 hover:text-amber-700 text-lg">✕</button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-gray-200">
        <button
          onClick={() => setActiveTab('suggest')}
          className={`px-5 py-3 text-sm font-medium transition-colors ${
            activeTab === 'suggest' ? 'border-b-2 border-brand-600 text-brand-700' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          🔧 Suggest Locators
        </button>
        <button
          onClick={() => setActiveTab('analyze')}
          className={`px-5 py-3 text-sm font-medium transition-colors ${
            activeTab === 'analyze' ? 'border-b-2 border-brand-600 text-brand-700' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          🔍 Analyze Failure
        </button>
      </div>

      {/* Suggest Locators Tab */}
      {activeTab === 'suggest' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                Failed Selector
                {importedFrom && failedSelector && <span className="text-xs text-amber-600 ml-2">(auto-imported)</span>}
              </label>
              <input
                type="text"
                value={failedSelector}
                onChange={(e) => setFailedSelector(e.target.value)}
                placeholder="e.g. #login-btn, .submit-form, //button[@id='next']"
                className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent font-mono"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium text-gray-700">
                  DOM Snapshot
                  {importedFrom && domSnapshot && <span className="text-xs text-amber-600 ml-2">(auto-imported)</span>}
                </label>
                {domSnapshot && (
                  <span className="text-xs text-gray-400">
                    {domSnapshot.length > 1000 ? `${(domSnapshot.length / 1024).toFixed(1)} KB` : `${domSnapshot.length} chars`}
                  </span>
                )}
              </div>
              <textarea
                value={domSnapshot}
                onChange={(e) => setDomSnapshot(e.target.value)}
                placeholder="Paste DOM HTML / JSON here (auto-imported from execution failures)..."
                className="w-full h-32 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent resize-none font-mono"
              />
            </div>
            {scriptPath && (
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">
                  Script Path <span className="text-xs text-gray-400">(for applying fix)</span>
                </label>
                <input
                  type="text"
                  value={scriptPath}
                  onChange={(e) => setScriptPath(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent font-mono text-gray-600"
                />
              </div>
            )}
            <button
              onClick={handleSuggestLocators}
              disabled={healing || !failedSelector.trim() || !domSnapshot.trim()}
              className="w-full py-3 bg-brand-600 text-white rounded-xl hover:bg-brand-700 disabled:opacity-50 font-semibold"
            >
              {healing ? '⏳ Analyzing...' : '🔧 Suggest Alternative Locators'}
            </button>
          </div>
        </div>
      )}

      {/* Analyze Failure Tab */}
      {activeTab === 'analyze' && (
        <div className="space-y-4">
          <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium text-gray-700">
                  Failure Log
                  {importedFrom && failureLog && <span className="text-xs text-amber-600 ml-2">(auto-imported)</span>}
                </label>
                {failureLog && (
                  <span className="text-xs text-gray-400">{failureLog.split('\n').length} lines</span>
                )}
              </div>
              <textarea
                value={failureLog}
                onChange={(e) => setFailureLog(e.target.value)}
                placeholder="Failure log (auto-imported from execution or paste manually)..."
                className="w-full h-40 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent resize-none font-mono"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-sm font-medium text-gray-700">
                  DOM Snapshot
                  {importedFrom && domSnapshot && <span className="text-xs text-amber-600 ml-2">(auto-imported)</span>}
                </label>
              </div>
              <textarea
                value={domSnapshot}
                onChange={(e) => setDomSnapshot(e.target.value)}
                placeholder="DOM snapshot (auto-imported from execution or paste manually)..."
                className="w-full h-24 px-3 py-2 text-sm border border-gray-300 rounded-lg focus:ring-2 focus:ring-brand-500 focus:border-transparent resize-none font-mono"
              />
            </div>
            <button
              onClick={handleAnalyzeFailure}
              disabled={healing || !failureLog.trim()}
              className="w-full py-3 bg-brand-600 text-white rounded-xl hover:bg-brand-700 disabled:opacity-50 font-semibold"
            >
              {healing ? '⏳ Analyzing...' : '🔍 Analyze Failure'}
            </button>
          </div>
        </div>
      )}

      {/* Results */}
      {state.healingSuggestions && (
        <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
          <h2 className="font-semibold text-gray-800">Results</h2>

          {/* Alternative Locators */}
          {state.healingSuggestions.alternatives?.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-brand-700 mb-2">Alternative Selectors</h3>
              <div className="space-y-2">
                {state.healingSuggestions.alternatives.map((alt, i) => (
                  <div key={i} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                    <div className="min-w-0 flex-1">
                      <code className="text-sm font-mono text-brand-700 break-all">{alt.selector}</code>
                      <p className="text-xs text-gray-500 mt-0.5">{alt.strategy} — {alt.reason}</p>
                    </div>
                    <div className="flex items-center gap-2 ml-3 shrink-0">
                      <span className={`text-xs px-2 py-0.5 rounded-full ${
                        alt.confidence >= 0.8 ? 'bg-green-100 text-green-700' : 'bg-brand-100 text-brand-700'
                      }`}>
                        {(alt.confidence * 100).toFixed(0)}%
                      </span>
                      <button
                        onClick={() => navigator.clipboard.writeText(alt.selector)}
                        className="text-xs px-2 py-1 bg-gray-200 rounded hover:bg-gray-300"
                      >
                        Copy
                      </button>
                      {scriptPath && failedSelector && (
                        <button
                          onClick={() => handleApplyFix(alt.selector)}
                          className="text-xs px-2 py-1 bg-green-600 text-white rounded hover:bg-green-700"
                        >
                          Apply
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Analysis Results */}
          {state.healingSuggestions.analysis && (
            <div className="space-y-2">
              <div className="p-3 bg-red-50 rounded-lg">
                <span className="text-sm font-semibold text-red-700">Failure Type:</span>
                <span className="text-sm text-red-600 ml-2">{state.healingSuggestions.analysis.failureType}</span>
              </div>
              <div className="p-3 bg-amber-50 rounded-lg">
                <span className="text-sm font-semibold text-amber-700">Root Cause:</span>
                <span className="text-sm text-amber-600 ml-2">{state.healingSuggestions.analysis.rootCause}</span>
              </div>
              {state.healingSuggestions.analysis.failedSelector && (
                <div className="p-3 bg-gray-50 rounded-lg">
                  <span className="text-sm font-semibold text-gray-700">Detected Selector:</span>
                  <code className="text-sm text-brand-600 ml-2">{state.healingSuggestions.analysis.failedSelector}</code>
                </div>
              )}
            </div>
          )}

          {/* Locator suggestions from analysis */}
          {state.healingSuggestions.analysis?.locatorSuggestions?.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-brand-700 mb-2">Suggested Locators from Analysis</h3>
              <div className="space-y-2">
                {state.healingSuggestions.analysis.locatorSuggestions.map((alt, i) => (
                  <div key={i} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                    <div className="min-w-0 flex-1">
                      <code className="text-sm font-mono text-brand-700 break-all">{alt.selector}</code>
                      <p className="text-xs text-gray-500 mt-0.5">{alt.strategy} — {alt.reason}</p>
                    </div>
                    <div className="flex items-center gap-2 ml-3 shrink-0">
                      <span className="text-xs px-2 py-0.5 bg-brand-100 text-brand-700 rounded-full">
                        {(alt.confidence * 100).toFixed(0)}%
                      </span>
                      <button
                        onClick={() => navigator.clipboard.writeText(alt.selector)}
                        className="text-xs px-2 py-1 bg-gray-200 rounded hover:bg-gray-300"
                      >
                        Copy
                      </button>
                      {scriptPath && (
                        <button
                          onClick={() => handleApplyFix(alt.selector)}
                          className="text-xs px-2 py-1 bg-green-600 text-white rounded hover:bg-green-700"
                        >
                          Apply
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recommendations */}
          {state.healingSuggestions.recommendations?.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-gray-800 mb-2">Recommendations</h3>
              <ul className="space-y-1">
                {state.healingSuggestions.recommendations.map((rec, i) => (
                  <li key={i} className="text-sm text-gray-600 flex items-start gap-2">
                    <span className="text-brand-500 mt-0.5">→</span> {rec}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SelfHeal;
