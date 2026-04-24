/**
 * Requirements Controller
 * Manages saving, listing, and retrieving requirements
 */

const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = path.join(__dirname, '../../data');
const REQUIREMENTS_FILE = path.join(DATA_DIR, 'requirements.json');

// Ensure data directory and file exist
const ensureDataFile = () => {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(REQUIREMENTS_FILE)) {
    fs.writeFileSync(REQUIREMENTS_FILE, JSON.stringify([], null, 2), 'utf-8');
  }
};

const readRequirements = () => {
  ensureDataFile();
  const data = fs.readFileSync(REQUIREMENTS_FILE, 'utf-8');
  return JSON.parse(data);
};

const writeRequirements = (requirements) => {
  ensureDataFile();
  fs.writeFileSync(REQUIREMENTS_FILE, JSON.stringify(requirements, null, 2), 'utf-8');
};

class RequirementsController {
  /**
   * Save a new requirement
   */
  async saveRequirement(req, res) {
    const { title, text, plan, pages } = req.body;

    if (!text) {
      return res.status(400).json({ success: false, error: 'Requirement text is required' });
    }

    try {
      const requirements = readRequirements();
      const newReq = {
        id: uuidv4(),
        title: title || text.substring(0, 60) + (text.length > 60 ? '...' : ''),
        text,
        plan: plan || null,
        pages: pages || null,
        createdAt: new Date().toISOString(),
        scripts: [] // Will store associated script IDs
      };
      requirements.push(newReq);
      writeRequirements(requirements);

      res.status(201).json({ success: true, data: newReq });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * List all saved requirements
   */
  async listRequirements(req, res) {
    try {
      const requirements = readRequirements();
      res.status(200).json({ success: true, data: requirements });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Get a single requirement by ID
   */
  async getRequirement(req, res) {
    const { id } = req.params;
    try {
      const requirements = readRequirements();
      const req_ = requirements.find(r => r.id === id);
      if (!req_) {
        return res.status(404).json({ success: false, error: 'Requirement not found' });
      }
      res.status(200).json({ success: true, data: req_ });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Delete a requirement by ID
   */
  async deleteRequirement(req, res) {
    const { id } = req.params;
    try {
      let requirements = readRequirements();
      const idx = requirements.findIndex(r => r.id === id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: 'Requirement not found' });
      }
      requirements.splice(idx, 1);
      writeRequirements(requirements);
      res.status(200).json({ success: true, message: 'Requirement deleted' });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }

  /**
   * Link a saved script to a requirement
   */
  async linkScript(req, res) {
    const { id } = req.params;
    const { scriptId } = req.body;
    try {
      const requirements = readRequirements();
      const reqIdx = requirements.findIndex(r => r.id === id);
      if (reqIdx === -1) {
        return res.status(404).json({ success: false, error: 'Requirement not found' });
      }
      if (!requirements[reqIdx].scripts.includes(scriptId)) {
        requirements[reqIdx].scripts.push(scriptId);
      }
      writeRequirements(requirements);
      res.status(200).json({ success: true, data: requirements[reqIdx] });
    } catch (error) {
      res.status(500).json({ success: false, error: error.message });
    }
  }
}

module.exports = RequirementsController;
