import { useState, useCallback } from 'react';
import { useApp } from '../context/AppContext';
import { documentService } from '../services/api';

const DocumentUpload = () => {
  const { state, dispatch } = useApp();
  const [uploading, setUploading] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  const handleUpload = async (file) => {
    if (!file) return;

    const allowed = ['xlsx', 'xls', 'docx', 'pdf'];
    const ext = file.name.split('.').pop().toLowerCase();
    if (!allowed.includes(ext)) {
      dispatch({ type: 'SET_ERROR', payload: 'Only .xlsx, .xls, .docx, .pdf files are supported' });
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('document', file);

      const response = await documentService.upload(formData);
      dispatch({ type: 'ADD_DOCUMENT', payload: { ...response.data.data, originalName: file.name } });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Upload failed' });
    } finally {
      setUploading(false);
    }
  };

  const handleParse = async (docId) => {
    setParsing(true);
    try {
      const response = await documentService.parse(docId);
      dispatch({ type: 'SET_PARSED_DOCUMENT', payload: response.data.data.parsed });
    } catch (error) {
      dispatch({ type: 'SET_ERROR', payload: error.response?.data?.error || 'Parse failed' });
    } finally {
      setParsing(false);
    }
  };

  const onDrop = useCallback((e) => {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleUpload(file);
  }, []);

  const onDragOver = (e) => { e.preventDefault(); setDragActive(true); };
  const onDragLeave = () => setDragActive(false);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Document Upload</h1>
        <p className="text-gray-500 mt-1">Upload and parse Excel, Word, PDF documents</p>
      </div>

      {/* Drop Zone */}
      <div
        onDrop={onDrop}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        className={`border-2 border-dashed rounded-xl p-12 text-center transition-colors ${
          dragActive ? 'border-brand-500 bg-brand-50' : 'border-gray-300 bg-white'
        }`}
      >
        <p className="text-4xl mb-3">📁</p>
        <p className="text-gray-600 mb-2">Drag & drop your document here</p>
        <p className="text-xs text-gray-400 mb-4">Supports: .xlsx, .xls, .docx, .pdf</p>
        <label className="px-4 py-2 bg-brand-600 text-white rounded-lg hover:bg-brand-700 cursor-pointer transition-colors">
          {uploading ? 'Uploading...' : 'Browse Files'}
          <input
            type="file"
            accept=".xlsx,.xls,.docx,.pdf"
            className="hidden"
            onChange={(e) => handleUpload(e.target.files?.[0])}
            disabled={uploading}
          />
        </label>
      </div>

      {/* Uploaded Documents */}
      {state.documents.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-200">
          <div className="px-6 py-4 border-b border-gray-200">
            <h2 className="font-semibold text-gray-800">Uploaded Documents ({state.documents.length})</h2>
          </div>
          <div className="divide-y divide-gray-100">
            {state.documents.map((doc) => (
              <div key={doc.id} className="px-6 py-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">
                    {doc.originalName?.endsWith('.pdf') ? '📕' : doc.originalName?.endsWith('.docx') ? '📘' : '📗'}
                  </span>
                  <div>
                    <p className="font-medium text-gray-800">{doc.originalName || doc.filename}</p>
                    <p className="text-xs text-gray-400">{(doc.size / 1024).toFixed(1)} KB</p>
                  </div>
                </div>
                <button
                  onClick={() => handleParse(doc.id)}
                  disabled={parsing}
                  className="px-3 py-1.5 text-sm bg-brand-600 text-white rounded-lg hover:bg-brand-700 disabled:opacity-50"
                >
                  {parsing ? 'Parsing...' : '🔍 Parse'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Parsed Output Preview */}
      {state.parsedDocument && (
        <div className="bg-white rounded-xl border border-gray-200 p-6 space-y-4">
          <h2 className="font-semibold text-gray-800">Parsed Content</h2>

          {state.parsedDocument.requirements.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-green-700 mb-2">Requirements ({state.parsedDocument.requirements.length})</h3>
              <ul className="space-y-1">
                {state.parsedDocument.requirements.map((req, i) => (
                  <li key={i} className="text-sm p-2 bg-green-50 rounded">{req.id}: {req.text}</li>
                ))}
              </ul>
            </div>
          )}

          {state.parsedDocument.testData.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-blue-700 mb-2">Test Data ({state.parsedDocument.testData.length} rows)</h3>
              <pre className="text-xs bg-blue-50 p-3 rounded overflow-x-auto">{JSON.stringify(state.parsedDocument.testData.slice(0, 5), null, 2)}</pre>
            </div>
          )}

          {state.parsedDocument.businessRules.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-amber-700 mb-2">Business Rules ({state.parsedDocument.businessRules.length})</h3>
              <ul className="space-y-1">
                {state.parsedDocument.businessRules.map((rule, i) => (
                  <li key={i} className="text-sm p-2 bg-amber-50 rounded">{rule.id}: {rule.description}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default DocumentUpload;
