/**
 * Application Constants
 */

const LLM_MODELS = {
  PLANNING: process.env.GPT4O_MODEL || 'gpt-4o',
  GENERATION: process.env.GPT41_MODEL || 'gpt-4-turbo',
  ANALYSIS: process.env.GPT4O_MINI_MODEL || 'gpt-4o-mini'
};

const SUPPORTED_FILE_TYPES = ['xlsx', 'xls', 'docx', 'pdf'];

const EXECUTION_TYPES = {
  PLAYWRIGHT: 'playwright',
  API: 'api',
  PERFORMANCE: 'performance'
};

const JOB_STATUSES = {
  PENDING: 'pending',
  PROCESSING: 'processing',
  RUNNING: 'running',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled'
};

const REPORT_FORMATS = ['html', 'json', 'markdown'];

const SELECTOR_STRATEGIES = ['css', 'xpath', 'text', 'role', 'testId'];

module.exports = {
  LLM_MODELS,
  SUPPORTED_FILE_TYPES,
  EXECUTION_TYPES,
  JOB_STATUSES,
  REPORT_FORMATS,
  SELECTOR_STRATEGIES
};
