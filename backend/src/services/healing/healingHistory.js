/**
 * Healing History Service
 * Persists healing records so the agent can skip re-analysis for known selector patterns.
 * Stores as JSON file per framework in data/healing/
 */

const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../../../data/healing');

class HealingHistory {
  constructor() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
  }

  /**
   * Get the history file path for a framework
   */
  _filePath(frameworkName) {
    return path.join(DATA_DIR, `${frameworkName}.json`);
  }

  /**
   * Load all healing records for a framework
   */
  load(frameworkName) {
    const fp = this._filePath(frameworkName);
    if (!fs.existsSync(fp)) return [];
    try {
      return JSON.parse(fs.readFileSync(fp, 'utf-8'));
    } catch {
      return [];
    }
  }

  /**
   * Save healing records
   */
  _save(frameworkName, records) {
    fs.writeFileSync(this._filePath(frameworkName), JSON.stringify(records, null, 2), 'utf-8');
  }

  /**
   * Record a healing event (success or failure)
   */
  record(frameworkName, entry) {
    const records = this.load(frameworkName);
    records.push({
      ...entry,
      timestamp: new Date().toISOString()
    });
    // Keep last 200 records
    if (records.length > 200) {
      records.splice(0, records.length - 200);
    }
    this._save(frameworkName, records);
  }

  /**
   * Look up a known fix for a failed selector.
   * Returns the most recent successful fix or null.
   */
  lookupFix(frameworkName, failedSelector) {
    const records = this.load(frameworkName);
    // Search in reverse (most recent first) for a successful fix of this exact selector
    for (let i = records.length - 1; i >= 0; i--) {
      const r = records[i];
      if (r.oldSelector === failedSelector && r.success && r.newSelector) {
        return {
          newSelector: r.newSelector,
          reason: r.reason || 'Previously healed successfully',
          confidence: r.confidence || 0.9,
          fromHistory: true,
          originalTimestamp: r.timestamp
        };
      }
    }
    return null;
  }

  /**
   * Get summary stats
   */
  stats(frameworkName) {
    const records = this.load(frameworkName);
    const successful = records.filter(r => r.success);
    const failed = records.filter(r => !r.success);
    return {
      total: records.length,
      successful: successful.length,
      failed: failed.length,
      lastHealing: records.length > 0 ? records[records.length - 1].timestamp : null
    };
  }

  /**
   * Text block for LLM prompts: successful selector fixes (most recent per old selector)
   * plus a short tail of failed heals to avoid repeating bad suggestions.
   */
  buildPromptContext(frameworkName, options = {}) {
    const maxSuccess = options.maxSuccess ?? 32;
    const maxLine = options.maxLineLength ?? 240;
    const failedTail = options.failedTail ?? 8;
    const records = this.load(frameworkName);
    if (!records.length) return '';

    const lines = [];
    lines.push(
      'Past self-heal outcomes for this framework. When generating new tests: prefer patterns aligned with NEW selectors; do not reintroduce OLD selectors that were successfully replaced unless the product UI truly reverted.'
    );

    const byOld = new Map();
    for (let i = records.length - 1; i >= 0; i--) {
      const r = records[i];
      if (!r || !r.oldSelector) continue;
      if (r.success && r.newSelector && !byOld.has(r.oldSelector)) {
        byOld.set(r.oldSelector, r);
      }
    }
    let n = 0;
    for (const r of byOld.values()) {
      if (n >= maxSuccess) break;
      const oldS = String(r.oldSelector).slice(0, maxLine);
      const newS = String(r.newSelector).slice(0, maxLine);
      const reason = (r.reason || '').slice(0, 140);
      lines.push(`- OK: ${oldS}  =>  ${newS}${reason ? `  (${reason})` : ''}`);
      n++;
    }

    const failed = records.filter((r) => !r.success).slice(-failedTail);
    if (failed.length) {
      lines.push('\nRecent unsuccessful heal attempts (treat as weak signals only):');
      for (const r of failed) {
        lines.push(
          `- FAIL: old=${String(r.oldSelector || '').slice(0, maxLine)} new=${String(r.newSelector || '').slice(0, 80)} reason=${String(r.reason || '').slice(0, 120)}`
        );
      }
    }

    return lines.join('\n');
  }
}

module.exports = HealingHistory;
