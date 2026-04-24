import { useState, useEffect } from 'react';
import { useApp } from '../context/AppContext';
import { reportService, frameworkService } from '../services/api';

const Reports = () => {
  const { state, dispatch } = useApp();
  const [generating, setGenerating] = useState(false);
  const [format, setFormat] = useState('html');
  const [frameworks, setFrameworks] = useState([]);
  const [selectedFramework, setSelectedFramework] = useState('');
  const [reportMeta, setReportMeta] = useState(null);
  const [showReport, setShowReport] = useState(false);
  const [loadingReport, setLoadingReport] = useState(false);

  useEffect(() => {
    loadFrameworks();
  }, []);

  useEffect(() => {
    if (selectedFramework) {
      loadReportMeta(selectedFramework);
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

  const loadReportMeta = async (name) => {
    setLoadingReport(true);
    setShowReport(false);
    try {
      const response = await frameworkService.getReport(name);
      setReportMeta(response.data.data);
    } catch {
      setReportMeta(null);
    } finally {
      setLoadingReport(false);
    }
  };

  const handleGenerate = async () => {
    if (!state.executionResults) {
      dispatch({ type: 'SET_ERROR', payload: 'No execution results available. Run tests first.' });
      return;
    }

    setGenerating(true);
    dispatch({ type: 'SET_ERROR', payload: null });

    try {
      const response = await reportService.generate(state.executionResults, format);
      const reportData = response.data.data;

      // Fetch the full report
      const fullReport = await reportService.getReport(reportData.reportId);
      dispatch({ type: 'SET_ACTIVE_REPORT', payload: fullReport.data.data });

      // Add to list
      dispatch({ type: 'SET_REPORTS', payload: [...state.reports, fullReport.data.data] });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Report generation failed' });
    } finally {
      setGenerating(false);
    }
  };

  const downloadReport = () => {
    if (!state.activeReport) return;

    const blob = new Blob([state.activeReport.content], {
      type: state.activeReport.format === 'html' ? 'text/html' : 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = state.activeReport.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Reports</h1>
          <p className="text-gray-500 mt-1">Generate and view test execution reports</p>
        </div>
      </div>

      {/* Generate Controls */}
      <div className="bg-white rounded-xl border border-gray-200 p-6">
        <h2 className="font-semibold text-gray-800 mb-4">Generate Report</h2>
        <div className="flex items-end gap-4">
          <div className="flex-1">
            <label className="block text-sm font-medium text-gray-700 mb-1">Format</label>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm focus:ring-2 focus:ring-brand-500"
            >
              <option value="html">HTML Report</option>
              <option value="json">JSON Report</option>
              <option value="markdown">Markdown Report</option>
            </select>
          </div>
          <button
            onClick={handleGenerate}
            disabled={generating || !state.executionResults}
            className="px-6 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50 font-medium"
          >
            {generating ? '⏳ Generating...' : '📈 Generate Report'}
          </button>
        </div>
        {!state.executionResults && (
          <p className="text-xs text-amber-600 mt-2">Run tests first to generate a report.</p>
        )}
      </div>

      {/* Report Preview */}
      {state.activeReport && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-gray-800">Report Preview</h2>
              <p className="text-xs text-gray-400">{state.activeReport.filename}</p>
            </div>
            <button
              onClick={downloadReport}
              className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 text-sm"
            >
              ⬇️ Download
            </button>
          </div>

          {state.activeReport.format === 'html' ? (
            <iframe
              srcDoc={state.activeReport.content}
              className="w-full h-[600px] border-0"
              title="Report Preview"
              sandbox="allow-same-origin"
            />
          ) : (
            <pre className="p-6 text-sm overflow-auto max-h-[600px] bg-gray-50">
              {state.activeReport.content}
            </pre>
          )}
        </div>
      )}

      {/* Playwright Framework Report */}
      {frameworks.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-200 flex items-center justify-between">
            <div>
              <h2 className="font-semibold text-gray-800">🎭 Playwright Framework Report</h2>
              <p className="text-xs text-gray-400 mt-0.5">View the HTML report generated by Playwright test runner</p>
            </div>
            <div className="flex items-center gap-3">
              <select
                value={selectedFramework}
                onChange={(e) => setSelectedFramework(e.target.value)}
                className="text-sm border border-gray-200 rounded-lg px-2 py-1"
              >
                {frameworks.map(fw => (
                  <option key={fw.name} value={fw.name}>{fw.name}</option>
                ))}
              </select>
              <button
                onClick={() => loadReportMeta(selectedFramework)}
                className="px-3 py-1 text-sm text-brand-600 hover:text-brand-700 border border-brand-200 rounded-lg hover:bg-brand-50"
              >
                🔄 Refresh
              </button>
            </div>
          </div>

          {loadingReport ? (
            <div className="p-6 text-center text-sm text-gray-400">Loading report info...</div>
          ) : !reportMeta ? (
            <div className="p-6 text-center">
              <p className="text-sm text-gray-400">No report available. Run framework tests first from the Execute tab.</p>
            </div>
          ) : (
            <div>
              <div className="px-6 py-3 bg-gray-50 flex items-center justify-between">
                <div className="flex items-center gap-4">
                  <span className="text-xs text-gray-500">
                    Last run: {new Date(reportMeta.lastModified).toLocaleString()}
                  </span>
                  <span className="text-xs text-gray-400">
                    {(reportMeta.size / 1024).toFixed(1)} KB
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setShowReport(!showReport)}
                    className="px-4 py-1.5 text-sm bg-indigo-600 text-white rounded-lg hover:bg-indigo-700 font-medium"
                  >
                    {showReport ? '🔽 Hide Report' : '📊 View Report'}
                  </button>
                  <a
                    href={frameworkService.getReportUrl(selectedFramework)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-4 py-1.5 text-sm bg-gray-600 text-white rounded-lg hover:bg-gray-700 font-medium"
                  >
                    ↗ Open in New Tab
                  </a>
                </div>
              </div>
              {showReport && (
                <iframe
                  src={frameworkService.getReportUrl(selectedFramework)}
                  className="w-full border-0"
                  style={{ height: '700px' }}
                  title="Playwright Report"
                />
              )}
            </div>
          )}
        </div>
      )}

      {/* Report History */}
      {state.reports.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="px-6 py-4 border-b border-gray-200">
            <h2 className="font-semibold text-gray-800">Report History ({state.reports.length})</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {state.reports.map((report, i) => (
              <div
                key={i}
                onClick={() => dispatch({ type: 'SET_ACTIVE_REPORT', payload: report })}
                className={`px-6 py-4 cursor-pointer hover:bg-gray-50 flex items-center justify-between ${
                  state.activeReport?.id === report.id ? 'bg-brand-50' : ''
                }`}
              >
                <div>
                  <p className="font-medium text-gray-800 text-sm">{report.filename}</p>
                  <p className="text-xs text-gray-400">{report.format?.toUpperCase()}</p>
                </div>
                <span className="text-xs text-gray-400">
                  {new Date(report.createdAt).toLocaleString()}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default Reports;
