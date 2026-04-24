/**
 * Validation Utilities
 */

const { SUPPORTED_FILE_TYPES, EXECUTION_TYPES, REPORT_FORMATS } = require('../config/constants');

const validateFileType = (filename) => {
  const ext = filename.split('.').pop().toLowerCase();
  return SUPPORTED_FILE_TYPES.includes(ext);
};

const validateExecutionType = (type) => {
  return Object.values(EXECUTION_TYPES).includes(type);
};

const validateReportFormat = (format) => {
  return REPORT_FORMATS.includes(format.toLowerCase());
};

const sanitizeInput = (input) => {
  if (typeof input !== 'string') return input;
  return input.replace(/[<>]/g, '');
};

module.exports = {
  validateFileType,
  validateExecutionType,
  validateReportFormat,
  sanitizeInput
};
