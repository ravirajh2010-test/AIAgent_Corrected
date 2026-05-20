/**
 * Prepare crawl screenshots for Azure OpenAI vision (data URLs).
 * Cached / saved crawls often store only { path, filename } — reload base64 from disk.
 */

const fs = require('fs');
const path = require('path');

const SCREENSHOT_DIR = path.join(__dirname, '../../uploads/screenshots');

function resolveScreenshotPath(screenshot) {
  if (!screenshot) return null;
  if (screenshot.path && fs.existsSync(screenshot.path)) {
    return screenshot.path;
  }
  if (screenshot.filename) {
    const byFilename = path.join(SCREENSHOT_DIR, screenshot.filename);
    if (fs.existsSync(byFilename)) return byFilename;
  }
  return null;
}

/**
 * @returns {{ path, filename, mimeType, base64 } | null}
 */
function ensureScreenshotForVision(screenshot) {
  if (!screenshot) return null;

  const mimeType =
    screenshot.mimeType && String(screenshot.mimeType).includes('/')
      ? screenshot.mimeType
      : 'image/png';

  if (screenshot.base64 && String(screenshot.base64).length > 0) {
    return {
      path: screenshot.path || null,
      filename: screenshot.filename || null,
      mimeType,
      base64: screenshot.base64
    };
  }

  const filePath = resolveScreenshotPath(screenshot);
  if (!filePath) return null;

  try {
    const buffer = fs.readFileSync(filePath);
    return {
      path: filePath,
      filename: screenshot.filename || path.basename(filePath),
      mimeType,
      base64: buffer.toString('base64')
    };
  } catch (err) {
    console.warn('[screenshotForVision] Failed to read screenshot:', filePath, err.message);
    return null;
  }
}

/** @returns {string | null} data:image/png;base64,... */
function screenshotToDataUrl(screenshot) {
  const ready = ensureScreenshotForVision(screenshot);
  if (!ready?.base64) return null;
  return `data:${ready.mimeType};base64,${ready.base64}`;
}

module.exports = {
  SCREENSHOT_DIR,
  resolveScreenshotPath,
  ensureScreenshotForVision,
  screenshotToDataUrl
};
