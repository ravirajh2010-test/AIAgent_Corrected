import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { adoService, settingsService } from '../services/api';

const Settings = () => {
  const { dispatch } = useApp();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [saved, setSaved] = useState(false);
  const [clearing, setClearing] = useState(false);

  const [adoForm, setAdoForm] = useState({
    organization: '',
    project: '',
    pat: '',
    apiVersion: '7.0'
  });

  // True when the server already has a PAT on file (so the user doesn't need to re-enter it).
  const [patOnFile, setPatOnFile] = useState(false);

  // Live connection status
  const [status, setStatus] = useState({ configured: false, connected: false, checking: true, workItemCount: 0, error: null });

  useEffect(() => {
    loadSettings();
    refreshStatus();
  }, []);

  const loadSettings = async () => {
    try {
      const response = await settingsService.get();
      const data = response.data.data;
      if (data?.ado) {
        setAdoForm(prev => ({
          ...prev,
          organization: data.ado.organization || '',
          project: data.ado.project || '',
          apiVersion: data.ado.apiVersion || '7.0',
          pat: '' // never populate PAT input from server
        }));
        setPatOnFile(!!data.ado.patConfigured);
      }
    } catch {
      // No settings saved yet — that's ok
    } finally {
      setLoading(false);
    }
  };

  const refreshStatus = async () => {
    setStatus(s => ({ ...s, checking: true }));
    try {
      const response = await adoService.getStatus();
      const data = response.data.data || {};
      setStatus({
        configured: !!data.configured,
        connected: !!data.connected,
        workItemCount: data.workItemCount ?? 0,
        error: data.error || null,
        checking: false
      });
      dispatch({ type: 'SET_ADO_CONNECTED', payload: !!data.connected });
    } catch (err) {
      setStatus({
        configured: false,
        connected: false,
        workItemCount: 0,
        error: err.response?.data?.error || err.message,
        checking: false
      });
    }
  };

  const handleAdoChange = (field, value) => {
    setAdoForm(prev => ({ ...prev, [field]: value }));
    setSaved(false);
    setTestResult(null);
    if (field === 'pat' && value) setPatOnFile(false);
  };

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    try {
      const payload = {
        ado: {
          organization: adoForm.organization,
          project: adoForm.project,
          apiVersion: adoForm.apiVersion
        }
      };
      // Only send PAT if the user typed a new one. The server preserves the existing one otherwise.
      if (adoForm.pat && adoForm.pat.trim()) {
        payload.ado.pat = adoForm.pat.trim();
      }
      await settingsService.update(payload);
      setSaved(true);
      setAdoForm(prev => ({ ...prev, pat: '' }));
      setPatOnFile(true);
      setTimeout(() => setSaved(false), 3000);
      refreshStatus();
    } catch (error) {
      const msg = error.response?.data?.error || error.message;
      dispatch({ type: 'SET_ERROR', payload: `Failed to save settings: ${msg}` });
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const body = {
        organization: adoForm.organization,
        project: adoForm.project,
        apiVersion: adoForm.apiVersion
      };
      if (adoForm.pat && adoForm.pat.trim()) {
        body.pat = adoForm.pat.trim();
      }
      // If PAT is not supplied but is on file, the server will use the stored one.
      const response = await settingsService.testAdoConnection(body);
      setTestResult({
        success: true,
        message: `Connected! Found ${response.data.data.storiesCount} work items (User Stories, Issues, Tasks, Bugs, PBIs, Features).`
      });
      dispatch({ type: 'SET_ADO_CONNECTED', payload: true });
      refreshStatus();
    } catch (error) {
      const msg = error.response?.data?.error || error.message;
      setTestResult({ success: false, message: msg });
      dispatch({ type: 'SET_ADO_CONNECTED', payload: false });
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!window.confirm('Remove saved ADO credentials from this machine?')) return;
    setClearing(true);
    try {
      await settingsService.clearAdoSettings();
      setAdoForm({ organization: '', project: '', pat: '', apiVersion: '7.0' });
      setPatOnFile(false);
      setTestResult(null);
      dispatch({ type: 'SET_ADO_CONNECTED', payload: false });
      dispatch({ type: 'SET_USER_STORIES', payload: [] });
      refreshStatus();
    } catch (error) {
      const msg = error.response?.data?.error || error.message;
      dispatch({ type: 'SET_ERROR', payload: `Failed to disconnect: ${msg}` });
    } finally {
      setClearing(false);
    }
  };

  // Allow saving once the two non-secret fields are filled AND either the user
  // typed a new PAT or one is already on file.
  const canSave = adoForm.organization.trim() && adoForm.project.trim() && (adoForm.pat.trim() || patOnFile);
  const canTest = canSave;

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-brand-600" />
      </div>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Settings</h1>
        <p className="text-gray-500 mt-1">Configure integrations and platform preferences</p>
      </div>

      {/* ADO Configuration */}
      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-gray-200">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-2xl">🔗</span>
              <div>
                <h2 className="font-semibold text-gray-800">Azure DevOps</h2>
                <p className="text-xs text-gray-500">Saved credentials are encrypted at rest and auto-reconnect on every app load.</p>
              </div>
            </div>
            <ConnectionBadge status={status} />
          </div>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Organization</label>
            <input
              type="text"
              value={adoForm.organization}
              onChange={(e) => handleAdoChange('organization', e.target.value)}
              placeholder="e.g. my-company"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            />
            <p className="text-xs text-gray-400 mt-1">
              Slug only (e.g. <strong>ravirajh2010</strong>), not the full URL. The server will also accept a pasted URL like <code>https://dev.azure.com/your-org</code>.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Project</label>
            <input
              type="text"
              value={adoForm.project}
              onChange={(e) => handleAdoChange('project', e.target.value)}
              placeholder="e.g. MyProject"
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent"
            />
            <p className="text-xs text-gray-400 mt-1">
              Project name only (e.g. <strong>AutomationWPAC</strong>). Do not append <code>/_workitems</code> or other path suffixes.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1 flex items-center justify-between">
              <span>Personal Access Token (PAT)</span>
              {patOnFile && (
                <span className="text-xs font-normal text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                  ✓ PAT saved — leave blank to keep
                </span>
              )}
            </label>
            <input
              type="password"
              value={adoForm.pat}
              onChange={(e) => handleAdoChange('pat', e.target.value)}
              placeholder={patOnFile ? 'Leave blank to keep saved PAT, or paste a new one to replace it' : 'Paste your Azure DevOps PAT here'}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent font-mono"
            />
            <p className="text-xs text-gray-400 mt-1">
              Generate from ADO → User Settings → Personal Access Tokens. Needs <strong>Work Items (Read)</strong> scope.
              Saved PATs are encrypted with AES-256-GCM on disk.
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">API Version</label>
            <select
              value={adoForm.apiVersion}
              onChange={(e) => handleAdoChange('apiVersion', e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500 focus:border-transparent bg-white"
            >
              <option value="7.0">7.0 (Latest)</option>
              <option value="6.0">6.0</option>
              <option value="5.1">5.1</option>
            </select>
          </div>

          {testResult && (
            <div className={`p-3 rounded-lg text-sm ${
              testResult.success
                ? 'bg-green-50 text-green-700 border border-green-200'
                : 'bg-red-50 text-red-700 border border-red-200'
            }`}>
              {testResult.success ? '✅' : '❌'} {testResult.message}
            </div>
          )}

          <div className="flex items-center gap-3 pt-2 flex-wrap">
            <button
              onClick={handleSave}
              disabled={saving || !canSave}
              className="px-5 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50 font-medium transition-colors text-sm"
            >
              {saving ? 'Saving...' : saved ? '✓ Saved!' : 'Save Settings'}
            </button>
            <button
              onClick={handleTestConnection}
              disabled={testing || !canTest}
              className="px-5 py-2 bg-white border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50 font-medium transition-colors text-sm"
            >
              {testing ? 'Testing...' : '🔌 Test Connection'}
            </button>
            {patOnFile && (
              <button
                onClick={handleDisconnect}
                disabled={clearing}
                className="ml-auto px-4 py-2 text-red-600 border border-red-200 rounded-lg hover:bg-red-50 disabled:opacity-50 text-sm"
              >
                {clearing ? 'Removing...' : 'Disconnect & Remove PAT'}
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
        <div className="px-6 py-4 bg-gradient-to-r from-sky-50 to-indigo-50 border-b border-gray-200">
          <div className="flex items-center gap-3">
            <span className="text-2xl">☁️</span>
            <div>
              <h2 className="font-semibold text-gray-800">Azure OpenAI</h2>
              <p className="text-xs text-gray-500">LLM and embeddings are configured only via backend environment variables</p>
            </div>
          </div>
        </div>
        <div className="p-6 text-sm text-gray-600 space-y-2">
          <p>
            Set <code className="bg-gray-100 px-1 py-0.5 rounded text-xs">AZURE_OPENAI_API_KEY</code>,{' '}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-xs">AZURE_OPENAI_ENDPOINT</code>, and{' '}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-xs">AZURE_OPENAI_CHAT_DEPLOYMENT</code> for chat and vision.
          </p>
          <p>
            For crawl / RAG locator search, add{' '}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-xs">AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT</code>{' '}
            (e.g. text-embedding-3-small). Optional:{' '}
            <code className="bg-gray-100 px-1 py-0.5 rounded text-xs">AZURE_OPENAI_CHAT_DEPLOYMENTS</code>{' '}
            as a comma-separated list if you want multiple chat deployments in the script generator.
          </p>
        </div>
      </div>
    </div>
  );
};

const ConnectionBadge = ({ status }) => {
  if (status.checking) {
    return (
      <span className="text-xs px-3 py-1 rounded-full bg-gray-100 text-gray-500 border border-gray-200">
        Checking…
      </span>
    );
  }
  if (status.connected) {
    return (
      <span className="text-xs px-3 py-1 rounded-full bg-emerald-100 text-emerald-700 border border-emerald-200">
        ● Connected
      </span>
    );
  }
  if (status.configured) {
    return (
      <span
        className="text-xs px-3 py-1 rounded-full bg-amber-100 text-amber-700 border border-amber-200"
        title={status.error || 'Saved credentials could not be verified.'}
      >
        ● Saved — not reachable
      </span>
    );
  }
  return (
    <span className="text-xs px-3 py-1 rounded-full bg-gray-100 text-gray-500 border border-gray-200">
      Not configured
    </span>
  );
};

export default Settings;
