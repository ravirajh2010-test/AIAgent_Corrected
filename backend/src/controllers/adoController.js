/**
 * ADO Controller
 * Reads ADO credentials from saved settings (or env vars as fallback)
 */

const ADOService = require('../services/ado/adoService');
const SettingsController = require('./settingsController');

class ADOController {
  constructor() {
    this._settings = new SettingsController();
  }

  /**
   * Create an ADOService instance using saved settings (refreshed each request)
   */
  _getService() {
    const adoConfig = this._settings.getAdoConfig();
    return new ADOService(adoConfig || undefined);
  }

  /**
   * Get user stories
   */
  async getUserStories(req, res) {
    let service;
    try {
      service = this._getService();
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: `ADO not configured: ${error.message}`
      });
    }

    try {
      const types = req.query.types
        ? String(req.query.types).split(',').map((t) => t.trim()).filter(Boolean)
        : undefined;
      const stories = await service.getUserStories({ types });

      res.status(200).json({
        success: true,
        data: {
          count: stories.length,
          stories
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Get user story details
   */
  async getUserStoryDetails(req, res) {
    const { id } = req.params;

    let service;
    try {
      service = this._getService();
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: `ADO not configured: ${error.message}`
      });
    }

    try {
      const story = await service.getUserStoryDetails(id);

      res.status(200).json({
        success: true,
        data: story
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * Get attachments
   */
  async getAttachments(req, res) {
    const { id } = req.params;

    let service;
    try {
      service = this._getService();
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: `ADO not configured: ${error.message}`
      });
    }

    try {
      const attachments = await service.getWorkItemAttachments(id);

      res.status(200).json({
        success: true,
        data: {
          count: attachments.length,
          attachments
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: error.message
      });
    }
  }

  /**
   * GET /api/ado/status — returns whether saved credentials are usable.
   * Non-destructive: never throws. Frontend calls this on app load to
   * determine if the user is "already connected" without re-entering a PAT.
   */
  async getStatus(req, res) {
    const config = this._settings.getAdoConfig();
    const configured = !!(config && config.organization && config.project && config.pat);

    if (!configured) {
      return res.status(200).json({
        success: true,
        data: { configured: false, connected: false }
      });
    }

    try {
      const svc = new ADOService(config);
      const stories = await svc.getUserStories();
      return res.status(200).json({
        success: true,
        data: {
          configured: true,
          connected: true,
          organization: config.organization,
          project: config.project,
          apiVersion: config.apiVersion || '7.0',
          workItemCount: stories.length
        }
      });
    } catch (error) {
      return res.status(200).json({
        success: true,
        data: {
          configured: true,
          connected: false,
          organization: config.organization,
          project: config.project,
          apiVersion: config.apiVersion || '7.0',
          error: error.message
        }
      });
    }
  }

  /**
   * Test connection
   */
  async testConnection(req, res) {
    let service;
    try {
      service = this._getService();
    } catch (error) {
      return res.status(400).json({
        success: false,
        error: `ADO not configured: ${error.message}`
      });
    }

    try {
      const stories = await service.getUserStories();
      res.status(200).json({
        success: true,
        message: 'Connected to ADO successfully',
        data: {
          storiesCount: stories.length
        }
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        error: `Connection test failed: ${error.message}`
      });
    }
  }
}

module.exports = ADOController;
