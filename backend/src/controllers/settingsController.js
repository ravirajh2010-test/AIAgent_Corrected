/**
 * Settings Controller
 * Persists application settings (ADO config, etc.) to a local JSON file.
 *
 * The ADO Personal Access Token is encrypted at rest with AES-256-GCM. The
 * encryption key is derived from:
 *   1. `process.env.AIAGENT_SECRET` — preferred (set once, portable across reinstalls), OR
 *   2. a per-install key generated once and stored alongside `settings.json`
 *      (`.settings-key`, mode 0600).
 *
 * If an older plaintext `settings.json` is found, it is transparently migrated
 * on the next read/write.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SETTINGS_FILE = path.join(__dirname, '../../data/settings.json');
const KEY_FILE = path.join(path.dirname(SETTINGS_FILE), '.settings-key');
const ENC_PREFIX = 'enc:v1:';

class SettingsController {
  constructor() {
    const dir = path.dirname(SETTINGS_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this._migratePlaintextIfNeeded();
  }

  /**
   * If `settings.json` was written by an older build with a plaintext PAT,
   * encrypt it now so it never sits unprotected on disk.
   */
  _migratePlaintextIfNeeded() {
    try {
      if (!fs.existsSync(SETTINGS_FILE)) return;
      const raw = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
      if (raw?.ado?.pat && !this._isEncrypted(raw.ado.pat)) {
        raw.ado.pat = this._encrypt(raw.ado.pat);
        const tmp = `${SETTINGS_FILE}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(raw, null, 2), 'utf-8');
        fs.renameSync(tmp, SETTINGS_FILE);
        try { fs.chmodSync(SETTINGS_FILE, 0o600); } catch {}
        console.log('[settings] Migrated plaintext ADO PAT to encrypted storage.');
      }
    } catch (err) {
      console.warn('[settings] Plaintext migration skipped:', err.message);
    }
  }

  _getSecretKey() {
    // Derive a 32-byte key. Prefer env var, fall back to file-based key.
    const fromEnv = process.env.AIAGENT_SECRET && String(process.env.AIAGENT_SECRET).trim();
    let seed;
    if (fromEnv) {
      seed = fromEnv;
    } else {
      if (!fs.existsSync(KEY_FILE)) {
        const generated = crypto.randomBytes(48).toString('hex');
        fs.writeFileSync(KEY_FILE, generated, { encoding: 'utf-8', mode: 0o600 });
        try { fs.chmodSync(KEY_FILE, 0o600); } catch {}
      }
      seed = fs.readFileSync(KEY_FILE, 'utf-8').trim();
    }
    return crypto.createHash('sha256').update(`aiagent:${seed}`).digest();
  }

  _encrypt(plaintext) {
    if (plaintext == null || plaintext === '') return '';
    const key = this._getSecretKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    const payload = Buffer.concat([iv, tag, enc]).toString('base64');
    return `${ENC_PREFIX}${payload}`;
  }

  _decrypt(value) {
    if (typeof value !== 'string' || !value.startsWith(ENC_PREFIX)) return value || '';
    try {
      const raw = Buffer.from(value.slice(ENC_PREFIX.length), 'base64');
      const iv = raw.slice(0, 12);
      const tag = raw.slice(12, 28);
      const ciphertext = raw.slice(28);
      const key = this._getSecretKey();
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const dec = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return dec.toString('utf-8');
    } catch (err) {
      console.warn('[settings] Failed to decrypt stored secret:', err.message);
      return '';
    }
  }

  _isEncrypted(value) {
    return typeof value === 'string' && value.startsWith(ENC_PREFIX);
  }

  _readSettingsRaw() {
    try {
      if (fs.existsSync(SETTINGS_FILE)) {
        return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf-8'));
      }
    } catch {}
    return {};
  }

  _readSettings() {
    const raw = this._readSettingsRaw();
    // Decrypt sensitive fields for internal consumers.
    const out = { ...raw };
    if (out.ado?.pat) {
      out.ado = { ...out.ado, pat: this._decrypt(out.ado.pat) };
    }
    return out;
  }

  _writeSettings(settings) {
    // Always store PAT encrypted.
    const toWrite = { ...settings };
    if (toWrite.ado?.pat) {
      toWrite.ado = {
        ...toWrite.ado,
        pat: this._isEncrypted(toWrite.ado.pat) ? toWrite.ado.pat : this._encrypt(toWrite.ado.pat)
      };
    }
    const tmp = `${SETTINGS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(toWrite, null, 2), 'utf-8');
    fs.renameSync(tmp, SETTINGS_FILE);
    try { fs.chmodSync(SETTINGS_FILE, 0o600); } catch {}
  }

  /** GET /api/settings — return all saved settings (PAT masked) */
  async getSettings(req, res) {
    const raw = this._readSettingsRaw();

    const masked = { ...raw };
    if (masked.ado?.pat) {
      masked.ado = {
        ...masked.ado,
        pat: '',           // never ship PAT (encrypted or plain) to the client
        patConfigured: true
      };
    } else if (masked.ado) {
      masked.ado = { ...masked.ado, patConfigured: false };
    }

    res.json({ success: true, data: masked });
  }

  /** PUT /api/settings — update settings (merges with existing) */
  async updateSettings(req, res) {
    const incoming = req.body;

    if (!incoming || typeof incoming !== 'object') {
      return res.status(400).json({ success: false, error: 'Request body must be a JSON object' });
    }

    const existingEncrypted = this._readSettingsRaw(); // PATs still encrypted here
    const merged = { ...existingEncrypted };

    for (const [key, value] of Object.entries(incoming)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        merged[key] = { ...(merged[key] || {}), ...value };
      } else {
        merged[key] = value;
      }
    }

    // Preserve the previously-stored (encrypted) PAT if the client didn't supply a new one.
    if (
      incoming.ado &&
      Object.prototype.hasOwnProperty.call(incoming.ado, 'pat') === false &&
      existingEncrypted.ado?.pat
    ) {
      merged.ado.pat = existingEncrypted.ado.pat;
    }

    // If client sent an empty PAT, clear the stored one.
    if (incoming.ado && incoming.ado.pat === '') {
      delete merged.ado.pat;
    }

    this._writeSettings(merged);
    res.json({ success: true, message: 'Settings saved' });
  }

  /**
   * GET /api/settings/ado (internal) — return ADO config with PAT decrypted.
   * Used by ADOController to run authenticated requests.
   */
  getAdoConfig() {
    const settings = this._readSettings();
    return settings.ado || null;
  }

  /** DELETE /api/settings/ado — remove saved ADO config */
  async clearAdoSettings(req, res) {
    const existing = this._readSettingsRaw();
    if (existing.ado) delete existing.ado;
    this._writeSettings(existing);
    res.json({ success: true, message: 'ADO settings cleared' });
  }

  /** POST /api/settings/ado/test — test ADO connection */
  async testAdoConnection(req, res) {
    let { organization, project, pat, apiVersion } = req.body || {};

    // Allow testing with the already-saved (encrypted) PAT when the client
    // doesn't re-enter it (i.e. user just saved and wants to verify).
    if (!pat) {
      const saved = this.getAdoConfig();
      if (saved?.pat) {
        pat = saved.pat;
        organization = organization || saved.organization;
        project = project || saved.project;
        apiVersion = apiVersion || saved.apiVersion;
      }
    }

    if (!organization || !project || !pat) {
      return res.status(400).json({
        success: false,
        error: 'organization, project, and pat are all required'
      });
    }

    try {
      const ADOService = require('../services/ado/adoService');
      const svc = new ADOService({ organization, project, pat, apiVersion });
      const stories = await svc.getUserStories();
      res.json({
        success: true,
        message: 'Connected to Azure DevOps successfully',
        data: { storiesCount: stories.length }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: `Connection failed: ${error.message}`
      });
    }
  }

  /**
   * GET /api/settings/capabilities
   * Which backend AI features are configured (no secrets or hostnames).
   */
  getCapabilities(req, res) {
    const llmProvider = require('../services/llm/llmProvider');
    res.json({
      success: true,
      data: {
        /** Playwright DOM capture always available when the server runs. */
        domCrawl: true,
        azureChatConfigured: llmProvider.isAzureOpenAIConfigured(),
        azureEmbeddingsConfigured: llmProvider.isAzureEmbeddingsConfigured(),
        ragIndexingAvailable: llmProvider.isRagIndexingAvailable()
      }
    });
  }
}

module.exports = SettingsController;
