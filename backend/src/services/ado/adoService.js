/**
 * Azure DevOps Service
 * Handles fetching user stories, tasks, and requirements from ADO
 */

const axios = require('axios');

class ADOService {
  /**
   * @param {object} [config] - Optional config override. If not provided, uses env vars.
   * @param {string} config.organization
   * @param {string} config.project
   * @param {string} config.pat
   * @param {string} [config.apiVersion]
   */
  constructor(config) {
    const rawOrganization = config?.organization || process.env.ADO_ORGANIZATION;
    const rawProject = config?.project || process.env.ADO_PROJECT;
    this.organization = ADOService._normalizeOrganization(rawOrganization);
    this.project = ADOService._normalizeProject(rawProject);
    this.pat = config?.pat || process.env.ADO_PAT;
    this.apiVersion = config?.apiVersion || process.env.ADO_API_VERSION || '7.0';

    if (!this.organization || !this.project || !this.pat) {
      throw new Error('ADO configuration missing: ORGANIZATION, PROJECT, or PAT');
    }

    this.baseUrl = `https://dev.azure.com/${encodeURIComponent(this.organization)}/${encodeURIComponent(this.project)}/_apis`;
  }

  /**
   * Accept either the organization slug ("ravirajh2010") or the full URL
   * ("https://dev.azure.com/ravirajh2010") and extract the slug.
   */
  static _normalizeOrganization(value) {
    if (!value) return '';
    const trimmed = String(value).trim().replace(/\/+$/, '');
    const urlMatch = trimmed.match(/dev\.azure\.com\/([^/?#]+)/i);
    if (urlMatch) return urlMatch[1];
    const visualStudioMatch = trimmed.match(/^https?:\/\/([^./?#]+)\.visualstudio\.com/i);
    if (visualStudioMatch) return visualStudioMatch[1];
    // User pasted just the slug — strip any accidental slashes.
    return trimmed.replace(/^\/+/, '').split('/')[0];
  }

  /**
   * Accept "AutomationWPAC", "AutomationWPAC/_workitems",
   * "AutomationWPAC/_queries/...", or a full URL. Extract only the project name.
   */
  static _normalizeProject(value) {
    if (!value) return '';
    let project = String(value).trim();
    // If it's a URL, pull the segment right after the organization slug.
    const urlMatch = project.match(/dev\.azure\.com\/[^/]+\/([^/?#]+)/i);
    if (urlMatch) return decodeURIComponent(urlMatch[1]);
    const visualStudioMatch = project.match(/\.visualstudio\.com\/([^/?#]+)/i);
    if (visualStudioMatch) return decodeURIComponent(visualStudioMatch[1]);
    // Strip leading slashes and keep only the first segment so
    // "AutomationWPAC/_workitems" becomes "AutomationWPAC".
    project = project.replace(/^\/+/, '');
    return project.split('/')[0];
  }

  /**
   * Authenticate requests with Basic Auth
   */
  getAuthHeader() {
    const encodedPat = Buffer.from(`:${this.pat}`).toString('base64');
    return `Basic ${encodedPat}`;
  }

  /**
   * Fetch requirement-style work items from the project. By default returns
   * User Story, Issue, Product Backlog Item, Feature, Task, and Bug items so
   * that Basic, Agile, Scrum, and CMMI templates all yield something usable.
   * Callers can pass `filters.types` (array) or `filters.query` (raw WIQL) to
   * override the default filter.
   */
  async getUserStories(filters = {}) {
    try {
      const defaultTypes = filters.types && filters.types.length > 0
        ? filters.types
        : ['User Story', 'Issue', 'Product Backlog Item', 'Feature', 'Task', 'Bug'];
      const typeClause = defaultTypes.map((t) => `"${t.replace(/"/g, '')}"`).join(', ');

      const wiql = filters.query ||
        `SELECT [System.Id], [System.Title], [System.Description], [System.State], [System.WorkItemType] ` +
        `FROM workitems ` +
        `WHERE [System.TeamProject] = @project AND [System.WorkItemType] IN (${typeClause}) ` +
        `ORDER BY [System.ChangedDate] DESC`;

      const response = await axios.post(
        `${this.baseUrl}/wit/wiql?api-version=${this.apiVersion}`,
        { query: wiql },
        { headers: { Authorization: this.getAuthHeader() } }
      );

      if (!response.data.workItems || response.data.workItems.length === 0) {
        return [];
      }

      // Batch detail fetches — ADO caps at 200 ids per request.
      const ids = response.data.workItems.map((wi) => wi.id);
      const batches = [];
      for (let i = 0; i < ids.length; i += 200) batches.push(ids.slice(i, i + 200));

      const results = [];
      for (const batch of batches) {
        const detailResponse = await axios.get(
          `${this.baseUrl}/wit/workitems?ids=${batch.join(',')}&api-version=${this.apiVersion}`,
          { headers: { Authorization: this.getAuthHeader() } }
        );
        for (const item of detailResponse.data.value || []) {
          results.push({
            id: item.id,
            title: item.fields['System.Title'],
            description: item.fields['System.Description'] || '',
            acceptanceCriteria: item.fields['Microsoft.VSTS.Common.AcceptanceCriteria'] || '',
            reproSteps: item.fields['Microsoft.VSTS.TCM.ReproSteps'] || '',
            state: item.fields['System.State'],
            type: item.fields['System.WorkItemType'],
            assignedTo: item.fields['System.AssignedTo']?.displayName || 'Unassigned',
            createdDate: item.fields['System.CreatedDate'],
            changedDate: item.fields['System.ChangedDate'],
            url: item.url
          });
        }
      }
      return results;
    } catch (error) {
      const status = error.response?.status;
      const apiMsg = error.response?.data?.message || error.response?.data?.value?.Message || error.message;
      throw new Error(
        `Failed to fetch user stories (status ${status || 'n/a'}): ${apiMsg}. ` +
        `Resolved base URL: ${this.baseUrl}. ` +
        `Expected organization="${this.organization}" project="${this.project}".`
      );
    }
  }

  /**
   * Fetch specific user story with child items
   */
  async getUserStoryDetails(storyId) {
    try {
      const response = await axios.get(
        `${this.baseUrl}/wit/workitems/${storyId}?api-version=${this.apiVersion}&$expand=relations`,
        { headers: { Authorization: this.getAuthHeader() } }
      );

      const item = response.data;
      const testCases = item.relations
        ?.filter(rel => rel.rel.includes('Child') && rel.attributes.targetWorkItemType === 'Test Case')
        .map(rel => rel.url.split('/').pop()) || [];

      const description = item.fields['System.Description'] || '';
      const reproSteps = item.fields['Microsoft.VSTS.TCM.ReproSteps'] || '';
      const acceptanceCriteria = item.fields['Microsoft.VSTS.Common.AcceptanceCriteria'] || '';
      const systemInfo = item.fields['Microsoft.VSTS.TCM.SystemInfo'] || '';

      return {
        id: item.id,
        title: item.fields['System.Title'],
        type: item.fields['System.WorkItemType'],
        description: description || reproSteps,
        acceptanceCriteria,
        reproSteps,
        systemInfo,
        state: item.fields['System.State'],
        assignedTo: item.fields['System.AssignedTo']?.displayName || 'Unassigned',
        testCases: testCases,
        url: item.url
      };
    } catch (error) {
      throw new Error(`Failed to fetch work item details: ${error.message}`);
    }
  }

  /**
   * Fetch attachments/documents from work item
   */
  async getWorkItemAttachments(workItemId) {
    try {
      const response = await axios.get(
        `${this.baseUrl}/wit/workitems/${workItemId}?api-version=${this.apiVersion}`,
        { headers: { Authorization: this.getAuthHeader() } }
      );

      return (response.data.relations || [])
        .filter(rel => rel.rel === 'AttachedFile')
        .map(rel => ({
          id: rel.url.split('/').pop(),
          url: rel.url,
          name: rel.attributes.name,
          size: rel.attributes.resourceSize
        }));
    } catch (error) {
      throw new Error(`Failed to fetch attachments: ${error.message}`);
    }
  }
}

module.exports = ADOService;
