import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3001/api';

const apiClient = axios.create({
  baseURL: API_URL,
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor
apiClient.interceptors.request.use(
  config => {
    const token = localStorage.getItem('authToken');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  error => Promise.reject(error)
);

// Response interceptor
apiClient.interceptors.response.use(
  response => response,
  error => {
    if (error.response?.status === 401) {
      localStorage.removeItem('authToken');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// ADO Service
export const adoService = {
  getUserStories: (types) => apiClient.get('/ado/user-stories', { params: types?.length ? { types: types.join(',') } : undefined }),
  getUserStory: (id) => apiClient.get(`/ado/user-stories/${id}`),
  getAttachments: (id) => apiClient.get(`/ado/user-stories/${id}/attachments`),
  testConnection: () => apiClient.post('/ado/connect'),
  getStatus: () => apiClient.get('/ado/status')
};

// Document Service
export const documentService = {
  upload: (formData) => apiClient.post('/documents/upload', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  }),
  parse: (documentId) => apiClient.post('/documents/parse', { documentId }),
  preview: (documentId) => apiClient.post('/documents/preview', { documentId }),
  getHistory: () => apiClient.get('/documents/history')
};

// Automation Service
export const automationService = {
  planAutomation: (requirements, testData, businessRules) =>
    apiClient.post('/automation/plan', { requirements, testData, businessRules }),
  generateScripts: (scriptTypes, requirements, testData, context, model, options, frameworkName) =>
    apiClient.post('/automation/generate-scripts', { scriptTypes, requirements, testData, context, model, options, frameworkName }),
  generateScript: (type, requirements, testData, context) =>
    apiClient.post(`/automation/generate-script/${type}`, { requirements, testData, context }),
  getJobStatus: (jobId) => apiClient.get(`/automation/status/${jobId}`),
  saveScript: (scriptType, scriptContent, requirementId) =>
    apiClient.post('/automation/save-script', { scriptType, scriptContent, requirementId }),
  listScripts: () => apiClient.get('/automation/scripts'),
  generatePageFromPlan: (page, frameworkName) =>
    apiClient.post('/automation/generate-page-from-plan', { page, frameworkName }, { timeout: 120000 })
};

export const orchestrationService = {
  run: (payload) => apiClient.post('/orchestration/run', payload, { timeout: 600000 })
};

// Requirements Service
export const requirementsService = {
  save: (text, title, plan, pages) =>
    apiClient.post('/requirements', { text, title, plan, pages }),
  list: () => apiClient.get('/requirements'),
  get: (id) => apiClient.get(`/requirements/${id}`),
  delete: (id) => apiClient.delete(`/requirements/${id}`)
};

// Execution Service
export const executionService = {
  executePlaywright: (scriptPath, config) =>
    apiClient.post('/execution/playwright', { scriptPath, config }),
  executePlaywrightResilient: (scriptPath, config) =>
    apiClient.post('/execution/playwright/resilient', { scriptPath, config }, { timeout: 300000 }),
  executeAPI: (collectionPath, environment) =>
    apiClient.post('/execution/api', { collectionPath, environment }),
  executePerformance: (k6ScriptPath) =>
    apiClient.post('/execution/performance', { k6ScriptPath }),
  getResults: (executionId) => apiClient.get(`/execution/${executionId}/results`),
  getLogs: (executionId) => apiClient.get(`/execution/${executionId}/logs`),
  cancel: (executionId) => apiClient.post(`/execution/${executionId}/cancel`)
};

// Healing Service
export const healingService = {
  suggestLocators: (failedSelector, domSnapshot, elementDescription) =>
    apiClient.post('/healing/suggest-locators', { failedSelector, domSnapshot, elementDescription }),
  analyzeFailure: (failureLog, screenshot, domSnapshot) =>
    apiClient.post('/healing/analyze-failure', { failureLog, screenshot, domSnapshot }),
  applyFix: (scriptPath, originalSelector, newSelector) =>
    apiClient.post('/healing/apply-fix', { scriptPath, originalSelector, newSelector })
};

// Report Service
export const reportService = {
  generate: (executionResults, format = 'html') =>
    apiClient.post('/reports/generate', { executionResults, format }),
  getReport: (reportId) => apiClient.get(`/reports/${reportId}`),
  downloadReport: (reportId, format) => apiClient.get(`/reports/${reportId}/download/${format}`),
  listReports: (limit = 10, offset = 0) =>
    apiClient.get('/reports/list', { params: { limit, offset } })
};

// Crawl / Page Intelligence Service
export const crawlService = {
  crawlPage: (url, options) =>
    apiClient.post('/crawl/page', { url, options }, { timeout: 120000 }),
  analyzeSelectors: (url, intent, options, cacheKey, pageUrl) =>
    apiClient.post('/crawl/analyze', { url, intent, options, cacheKey, pageUrl }, { timeout: 120000 }),
  detectWorkflow: (url, intent, options) =>
    apiClient.post('/crawl/workflow', { url, intent, options }, { timeout: 180000 }),
  generatePageObject: (url, pageName, intent, frameworkName, options, cacheKey) =>
    apiClient.post('/crawl/generate-page-object', { url, pageName, intent, frameworkName, options, cacheKey }, { timeout: 180000 }),
  listCache: () =>
    apiClient.get('/crawl/cache'),
  getCacheEntry: (key) =>
    apiClient.get(`/crawl/cache/${key}`),
  saveCrawl: (cacheKey, name) =>
    apiClient.post('/crawl/save', { cacheKey, name }),
  listSavedCrawls: () =>
    apiClient.get('/crawl/saved'),
  buildRagIndex: (filename) =>
    apiClient.post('/crawl/rag/index', { filename }, { timeout: 300000 }),
  queryRag: (query, options = {}) =>
    apiClient.post('/crawl/rag/query', { query, ...options }, { timeout: 120000 }),
  listRagIndexes: () =>
    apiClient.get('/crawl/rag/indexes'),
  getRagChunks: (indexFilename) =>
    apiClient.get('/crawl/rag/chunks', { params: { indexFilename } }),
  clearCache: () =>
    apiClient.delete('/crawl/cache')
};

// Framework Service
export const frameworkService = {
  listFrameworks: () => apiClient.get('/framework/list'),
  getStructure: (name) => apiClient.get(`/framework/${name}/structure`),
  saveTest: (name, filename, content, requirementId) =>
    apiClient.post(`/framework/${name}/save-test`, { filename, content, requirementId }),
  savePage: (name, pageName, className, content, locators, parentClass) =>
    apiClient.post(`/framework/${name}/save-page`, { pageName, className, content, locators, parentClass }),
  saveLocators: (name, pageName, locators) =>
    apiClient.post(`/framework/${name}/save-locators`, { pageName, locators }),
  getFileContent: (name, filename, folder) =>
    apiClient.get(`/framework/${name}/file/${filename}`, { params: { folder } }),
  getReport: (name) => apiClient.get(`/framework/${name}/report`),
  getReportUrl: (name) => `${API_URL}/framework/${name}/report/view`,
  getHealingHistory: (name) => apiClient.get(`/framework/${name}/healing-history`),
  // Schedules
  listSchedules: () => apiClient.get('/framework/schedules/list'),
  upsertSchedule: (schedule) => apiClient.post('/framework/schedules/upsert', schedule),
  deleteSchedule: (id) => apiClient.delete(`/framework/schedules/${id}`),
  triggerSchedule: (id) => apiClient.post(`/framework/schedules/${id}/trigger`),
  cleanupGeneratedTests: (name, days = 7) =>
    apiClient.post(`/framework/${name}/generated-tests/cleanup`, { days })
};

// Settings Service
export const settingsService = {
  get: () => apiClient.get('/settings'),
  update: (settings) => apiClient.put('/settings', settings),
  testAdoConnection: (adoConfig) => apiClient.post('/settings/ado/test', adoConfig),
  clearAdoSettings: () => apiClient.delete('/settings/ado'),
  getModels: () => apiClient.get('/settings/models'),
  getCapabilities: () => apiClient.get('/settings/capabilities')
};

export default apiClient;
