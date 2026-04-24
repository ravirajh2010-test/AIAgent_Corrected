const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '../../../data');
const ORCHESTRATION_FILE = path.join(DATA_DIR, 'orchestrations.json');
const AUDIT_FILE = path.join(DATA_DIR, 'auditTrail.json');

class OrchestrationStore {
  constructor() {
    this._ensure();
  }

  _ensure() {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(ORCHESTRATION_FILE)) fs.writeFileSync(ORCHESTRATION_FILE, '[]', 'utf-8');
    if (!fs.existsSync(AUDIT_FILE)) fs.writeFileSync(AUDIT_FILE, '[]', 'utf-8');
  }

  _read(filePath) {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
  }

  _writeAtomic(filePath, payload) {
    const tmp = `${filePath}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf-8');
    fs.renameSync(tmp, filePath);
  }

  create(record) {
    const data = this._read(ORCHESTRATION_FILE);
    data.push(record);
    this._writeAtomic(ORCHESTRATION_FILE, data);
    return record;
  }

  update(id, patch) {
    const data = this._read(ORCHESTRATION_FILE);
    const index = data.findIndex((item) => item.id === id);
    if (index === -1) return null;
    data[index] = { ...data[index], ...patch, updatedAt: new Date().toISOString() };
    this._writeAtomic(ORCHESTRATION_FILE, data);
    return data[index];
  }

  addAudit(entry) {
    const data = this._read(AUDIT_FILE);
    data.push(entry);
    this._writeAtomic(AUDIT_FILE, data);
    return entry;
  }
}

module.exports = OrchestrationStore;
