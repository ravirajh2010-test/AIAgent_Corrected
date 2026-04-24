/**
 * Test Scheduler Service
 * Runs framework tests on a schedule with self-healing enabled.
 * Uses simple setInterval-based scheduling (no external deps needed).
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const DATA_FILE = path.join(__dirname, '../../../data/schedules.json');
const DATA_DIR = path.dirname(DATA_FILE);

class TestScheduler {
  constructor() {
    this._timers = new Map(); // scheduleId → timer handle
    this._results = new Map(); // scheduleId → last run result
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    // Restore schedules on startup
    this._restoreSchedules();
  }

  /**
   * Load saved schedules from disk
   */
  _loadSchedules() {
    if (!fs.existsSync(DATA_FILE)) return [];
    try {
      return JSON.parse(fs.readFileSync(DATA_FILE, 'utf-8'));
    } catch {
      return [];
    }
  }

  /**
   * Save schedules to disk
   */
  _saveSchedules(schedules) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(schedules, null, 2), 'utf-8');
  }

  /**
   * Restore and activate saved schedules on server startup
   */
  _restoreSchedules() {
    const schedules = this._loadSchedules();
    for (const s of schedules) {
      if (s.enabled) {
        this._activateTimer(s);
      }
    }
    if (schedules.length > 0) {
      console.log(`📅 Restored ${schedules.filter(s => s.enabled).length}/${schedules.length} scheduled test runs`);
    }
  }

  /**
   * Convert intervalMinutes to ms and start the timer
   */
  _activateTimer(schedule) {
    // Clear existing timer if any
    if (this._timers.has(schedule.id)) {
      clearInterval(this._timers.get(schedule.id));
    }

    const intervalMs = schedule.intervalMinutes * 60 * 1000;
    const timer = setInterval(() => {
      this._executeScheduledRun(schedule);
    }, intervalMs);

    this._timers.set(schedule.id, timer);
  }

  /**
   * Execute a scheduled test run by calling our own API internally
   */
  async _executeScheduledRun(schedule) {
    const now = new Date().toISOString();
    console.log(`📅 [${now}] Running scheduled test: ${schedule.framework}/${schedule.testFile || 'all'}`);

    const result = {
      startedAt: now,
      status: 'running',
      framework: schedule.framework,
      testFile: schedule.testFile
    };
    this._results.set(schedule.id, result);

    // Update last run in saved schedules
    const schedules = this._loadSchedules();
    const idx = schedules.findIndex(s => s.id === schedule.id);
    if (idx !== -1) {
      schedules[idx].lastRun = now;
      schedules[idx].lastStatus = 'running';
      this._saveSchedules(schedules);
    }

    try {
      // Fire-and-forget request to our own SSE endpoint
      const postData = JSON.stringify({
        testFile: schedule.testFile || '',
        headed: false,
        selfHeal: schedule.selfHeal !== false,
        maxRetries: schedule.maxRetries || 3
      });

      const port = process.env.PORT || 3001;
      const req = http.request({
        hostname: 'localhost',
        port,
        path: `/api/framework/${schedule.framework}/run-test`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(postData) }
      }, (res) => {
        let body = '';
        res.on('data', (chunk) => { body += chunk.toString(); });
        res.on('end', () => {
          // Parse SSE events to get final status
          const lines = body.split('\n').filter(l => l.startsWith('data: '));
          let finalStatus = 'unknown';
          for (const line of lines) {
            try {
              const evt = JSON.parse(line.substring(6));
              if (evt.type === 'done') {
                finalStatus = evt.results?.status || 'unknown';
              }
            } catch { /* skip */ }
          }
          result.status = finalStatus;
          result.finishedAt = new Date().toISOString();
          this._results.set(schedule.id, result);

          // Persist status
          const schedules2 = this._loadSchedules();
          const idx2 = schedules2.findIndex(s => s.id === schedule.id);
          if (idx2 !== -1) {
            schedules2[idx2].lastStatus = finalStatus;
            schedules2[idx2].lastFinished = result.finishedAt;
            this._saveSchedules(schedules2);
          }

          console.log(`📅 Scheduled run complete: ${schedule.framework}/${schedule.testFile || 'all'} → ${finalStatus}`);
        });
      });

      req.on('error', (err) => {
        result.status = 'error';
        result.error = err.message;
        result.finishedAt = new Date().toISOString();
        this._results.set(schedule.id, result);
        console.error(`📅 Scheduled run error: ${err.message}`);
      });

      req.write(postData);
      req.end();
    } catch (err) {
      result.status = 'error';
      result.error = err.message;
      result.finishedAt = new Date().toISOString();
      this._results.set(schedule.id, result);
    }
  }

  /**
   * Create or update a schedule
   */
  upsert(schedule) {
    const schedules = this._loadSchedules();
    const id = schedule.id || `sched_${Date.now()}`;
    const existing = schedules.findIndex(s => s.id === id);

    const entry = {
      id,
      framework: schedule.framework,
      testFile: schedule.testFile || null,
      intervalMinutes: schedule.intervalMinutes || 1440, // default: daily
      selfHeal: schedule.selfHeal !== false,
      maxRetries: schedule.maxRetries || 3,
      enabled: schedule.enabled !== false,
      createdAt: existing !== -1 ? schedules[existing].createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastRun: existing !== -1 ? schedules[existing].lastRun : null,
      lastStatus: existing !== -1 ? schedules[existing].lastStatus : null
    };

    if (existing !== -1) {
      schedules[existing] = entry;
    } else {
      schedules.push(entry);
    }

    this._saveSchedules(schedules);

    // Activate or deactivate timer
    if (entry.enabled) {
      this._activateTimer(entry);
    } else if (this._timers.has(id)) {
      clearInterval(this._timers.get(id));
      this._timers.delete(id);
    }

    return entry;
  }

  /**
   * Delete a schedule
   */
  remove(id) {
    const schedules = this._loadSchedules();
    const filtered = schedules.filter(s => s.id !== id);
    this._saveSchedules(filtered);

    if (this._timers.has(id)) {
      clearInterval(this._timers.get(id));
      this._timers.delete(id);
    }
    this._results.delete(id);
    return filtered;
  }

  /**
   * List all schedules with status
   */
  list() {
    const schedules = this._loadSchedules();
    return schedules.map(s => ({
      ...s,
      active: this._timers.has(s.id),
      lastResult: this._results.get(s.id) || null
    }));
  }

  /**
   * Trigger a schedule immediately (run now)
   */
  triggerNow(id) {
    const schedules = this._loadSchedules();
    const schedule = schedules.find(s => s.id === id);
    if (!schedule) throw new Error(`Schedule ${id} not found`);
    this._executeScheduledRun(schedule);
    return { triggered: true, id };
  }

  /**
   * Get healing history stats for a framework
   */
  getHealingStats(frameworkName) {
    const HealingHistory = require('../services/healing/healingHistory');
    const history = new HealingHistory();
    return history.stats(frameworkName);
  }
}

// Singleton
let _instance = null;
function getScheduler() {
  if (!_instance) _instance = new TestScheduler();
  return _instance;
}

module.exports = { TestScheduler, getScheduler };
