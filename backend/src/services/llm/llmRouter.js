/**
 * LLM Router Service
 * Azure OpenAI only (chat, JSON, vision). Heuristic fallbacks when env is not configured.
 */

const { AzureOpenAI } = require('openai');
const llmProvider = require('./llmProvider');

class LLMRouter {
  constructor() {
    this._azureClient = null;
    this.provider = llmProvider.resolveLlmProvider();
    const deps = llmProvider.listAzureChatDeployments();
    const primary = deps[0] || (process.env.AZURE_OPENAI_CHAT_DEPLOYMENT || '').trim();
    this.models = { planning: primary, generation: primary, analysis: primary };
  }

  /** Which Azure chat deployment to call for a request (supports multi-deployment env). */
  _resolveChatDeployment(model) {
    const deps = llmProvider.listAzureChatDeployments();
    if (!deps.length) return (process.env.AZURE_OPENAI_CHAT_DEPLOYMENT || '').trim();
    if (model && deps.includes(model)) return model;
    if (model === 'azure-openai' && deps[0]) return deps[0];
    return deps[0];
  }

  /** Return Azure chat deployments for the script-generation model picker. */
  static getAvailableModels() {
    if (!llmProvider.isAzureOpenAIConfigured()) return [];
    return llmProvider.listAzureChatDeployments().map((dep) => ({
      id: dep,
      label: `Azure OpenAI (${dep})`,
      description: 'Chat deployment in your Azure OpenAI resource',
      category: 'azure',
      quality: 'Org deployment',
      costMultiplier: '—',
      approxPerCall: '—'
    }));
  }

  /**
   * Strip markdown code fences and surrounding explanatory text from LLM output.
   * Extracts the largest code block if fenced, otherwise returns cleaned content.
   */
  static stripMarkdownFences(content) {
    if (!content || typeof content !== 'string') return content;

    // Match fenced code blocks: ```lang\n...code...\n```
    const fenceRegex = /```(?:typescript|javascript|ts|js)?\s*\n([\s\S]*?)```/g;
    const blocks = [];
    let match;
    while ((match = fenceRegex.exec(content)) !== null) {
      blocks.push(match[1].trim());
    }

    if (blocks.length > 0) {
      // Return the largest code block (most likely the full script)
      return blocks.reduce((a, b) => a.length >= b.length ? a : b);
    }

    // No fences found — strip common markdown artifacts
    let cleaned = content;
    // Remove lines that are markdown headings
    cleaned = cleaned.replace(/^#{1,6}\s+.*$/gm, '');
    // Remove lines that are just ```
    cleaned = cleaned.replace(/^```.*$/gm, '');
    // Trim leading/trailing whitespace
    cleaned = cleaned.trim();

    return cleaned;
  }

  /** True when Azure OpenAI chat is configured (name kept for callers). */
  _hasOpenAI() {
    return this.provider !== null;
  }

  _getAzureClient() {
    if (!this._azureClient) {
      if (!llmProvider.isAzureOpenAIConfigured()) {
        throw new Error('Azure OpenAI not configured. Set AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_CHAT_DEPLOYMENT.');
      }
      this._azureClient = new AzureOpenAI({
        endpoint: llmProvider.normalizeAzureEndpoint(process.env.AZURE_OPENAI_ENDPOINT),
        apiKey: process.env.AZURE_OPENAI_API_KEY,
        apiVersion: process.env.AZURE_OPENAI_API_VERSION || process.env.OPENAI_API_VERSION || '2024-10-21'
      });
    }
    return this._azureClient;
  }

  /**
   * Single-turn chat. Used by self-healing and other callers.
   */
  async completeChat({ system, user, maxTokens = 512, temperature = 0.2 }) {
    if (this.provider !== 'azure') {
      throw new Error('Azure OpenAI is not configured. Set AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_CHAT_DEPLOYMENT.');
    }
    const client = this._getAzureClient();
    const deployment = this._resolveChatDeployment(this.models.planning);
    const completion = await client.chat.completions.create({
      model: deployment,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      max_tokens: maxTokens,
      temperature
    });
    return (completion.choices[0]?.message?.content || '').trim();
  }

  /**
   * Plan automation strategy based on requirements
   */
  async planAutomation(requirements, testData, businessRules) {
    if (!this._hasOpenAI()) return this._heuristicPlan(requirements, testData, businessRules);
    try {
      return await this._callLLM(
        this.models.planning,
        'PLAN AUTOMATION TEST STRATEGY',
        `
        Requirements:
        ${JSON.stringify(requirements, null, 2)}

        Test Data Available:
        ${JSON.stringify(testData, null, 2)}

        Business Rules:
        ${JSON.stringify(businessRules, null, 2)}

        Create a detailed automation test plan including:
        1. Test scenarios (BDD format)
        2. Locator patterns needed
        3. Test execution order
        4. Data requirements
        5. Risk assessment
      `
      );
    } catch (error) {
      console.warn(`[LLM] Falling back to heuristic for planning: ${error.message}`);
      return this._heuristicPlan(requirements, testData, businessRules);
    }
  }

  /**
   * Identify pages/screens involved in the given requirements.
   * Returns structured JSON listing each page with its purpose, URL, and key elements.
   */
  async identifyPages(requirements) {
    if (!this._hasOpenAI()) return this._heuristicIdentifyPages(requirements);
    const result = await this._callLLM(
      this.models.planning,
      'IDENTIFY PAGES',
      `
You are an expert QA automation architect. Analyze the following requirements and identify ALL the distinct web pages/screens that a user would navigate through to complete the described test cases.

Requirements:
${JSON.stringify(requirements, null, 2)}

For each page, provide:
- name: A short PascalCase name for the page (e.g. "LoginPage", "DashboardPage")
- title: Human-readable title (e.g. "Login Page")
- description: One-line purpose of the page in this flow
- url: Expected URL path or pattern (e.g. "/login", "/dashboard")
- keyElements: Array of key interactive elements on this page relevant to the requirements (e.g. "Username input", "Password input", "Login button")
- actions: Array of user actions performed on this page (e.g. "Enter credentials", "Click login")

RESPOND WITH VALID JSON ONLY in this exact format:
{
  "pages": [
    {
      "name": "LoginPage",
      "title": "Login Page",
      "description": "User enters credentials to authenticate",
      "url": "/login",
      "keyElements": ["Username input", "Password input", "Login button"],
      "actions": ["Enter username", "Enter password", "Click login"]
    }
  ],
  "flow": ["LoginPage -> DashboardPage"],
  "totalPages": 2
}
      `,
      2000
    );

    // Try to parse JSON from the LLM response
    try {
      const jsonMatch = result.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        result.parsed = JSON.parse(jsonMatch[0]);
      }
    } catch {
      // If parsing fails, content is still available as raw text
    }

    return result;
  }

  /**
   * Generate a Page Object class from an identified page definition (no crawl data needed).
   * Uses the framework context to match existing patterns.
   *
   * @param {object} pageDef - Page definition from identifyPages: { name, title, description, url, keyElements, actions }
   * @param {object} frameworkContext - Existing framework files for pattern matching
   */
  async generatePageFromDefinition(pageDef, frameworkContext) {
    if (!this._hasOpenAI()) return this._heuristicPageFromDefinition(pageDef, frameworkContext);

    let frameworkInfo = '';
    if (frameworkContext) {
      frameworkInfo = `
EXISTING FRAMEWORK PATTERN (follow this exactly):

LOCATORS FILE (pages/locators.ts):
${frameworkContext.locators || 'No locators file'}

BASE CLASS (utility/playwrightWrapper.ts):
${frameworkContext.wrapper || 'No wrapper'}

CUSTOM FIXTURES (utility/customFixtures.ts):
${frameworkContext.fixtures || 'No fixtures'}

EXAMPLE PAGE OBJECTS (follow this pattern):
${Object.entries(frameworkContext.existingPages || {}).map(([name, content]) => `--- ${name} ---\n${content}`).join('\n\n')}
`;
    }

    const result = await this._callLLM(
      this.models.generation,
      'GENERATE PAGE FROM DEFINITION',
      `
You are generating a Page Object Model (POM) page class for a Playwright TypeScript framework.

PAGE DEFINITION:
- Class Name: ${pageDef.name}
- Title: ${pageDef.title}
- Description: ${pageDef.description}
- URL: ${pageDef.url}
- Key Elements: ${JSON.stringify(pageDef.keyElements)}
- Actions: ${JSON.stringify(pageDef.actions)}

${frameworkInfo}

INSTRUCTIONS:
1. Generate a TypeScript page class following the EXACT pattern of the existing framework.
2. The class MUST extend the same parent class used by existing pages (e.g., PWWrapper).
3. Add locators to the "locators" field in the JSON response — these get merged into locators.ts.
4. CRITICAL — In the "pageContent" code, NEVER hardcode selectors like page.locator('#username'). Instead, ALWAYS import and reference selectors from the locators object: locators.EmailInput, locators.PasswordInput, etc. Look at the EXAMPLE PAGE OBJECTS — they all use locators.XXX for every selector, never inline strings.
5. Each method should represent a user action from the "Actions" list.
6. Use the "Key Elements" to determine what locators are needed.
7. AVOID duplicating methods or locators that already exist in other page objects.
8. Use reasonable selector patterns (CSS, aria, data-testid) for the key elements.
9. Keep the code style consistent with the existing pages.

RESPOND IN THIS EXACT JSON FORMAT:
{
  "className": "${pageDef.name}",
  "parentClass": "PWWrapper",
  "pageContent": "<FULL TypeScript class file content with all imports, class declaration, and methods>",
  "locators": { "locatorName": "selectorValue" },
  "methods": [
    { "name": "methodName", "description": "what it does", "locator": "selector" }
  ]
}
`,
      3000
    );

    // Parse JSON from response
    try {
      const jsonMatch = result.content.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        result.parsed = JSON.parse(jsonMatch[0]);
      }
    } catch {
      // raw content fallback
    }

    return result;
  }

  /**
   * Generate test scripts (Playwright, API, Performance)
   */
  async generateScript(scriptType, requirements, testData, context, modelOverride) {
    if (!this._hasOpenAI()) return this._heuristicScript(scriptType, requirements, testData, context);
    const model = modelOverride || this.models.generation;
    const result = await this._callLLM(
      model,
      `GENERATE ${scriptType.toUpperCase()} SCRIPT`,
      `
        Script Type: ${scriptType}
        Context: ${context}

        Requirements:
        ${JSON.stringify(requirements, null, 2)}

        Test Data:
        ${JSON.stringify(testData, null, 2)}

        Generate production-ready ${scriptType} test code:
        - ${scriptType === 'playwright' ? 'Use page objects pattern. Import locators from a centralized locators file and reference them as locators.XXX — NEVER hardcode selector strings like page.locator("#username") or page.locator("input[name=email]") in the test.' : ''}
        - ${scriptType === 'api' ? 'Use collection structure' : ''}
        - ${scriptType === 'performance' ? 'Use k6 thresholds' : ''}
        - Include error handling
        - Add detailed comments
        - Make it maintainable and scalable

        CRITICAL: Return ONLY the executable code. Do NOT include:
        - Markdown formatting (no \`\`\`typescript or \`\`\` fences)
        - Explanatory text, headings, or instructions
        - Project structure descriptions
        - Installation commands
        - Multiple file suggestions — return a single executable test file
        The entire response must be valid, runnable ${scriptType === 'playwright' ? 'TypeScript' : 'JavaScript'} code that can be saved directly as a test file.
      `
    );

    // Strip any markdown fences or explanatory text the LLM may have included
    result.content = LLMRouter.stripMarkdownFences(result.content);
    return result;
  }

  /**
   * Analyze test results and generate insights
   */
  async analyzeResults(executionResults, logs, metrics) {
    if (!this._hasOpenAI()) return this._heuristicAnalysis(executionResults, logs, metrics);
    return this._callLLM(
      this.models.analysis,
      'ANALYZE TEST RESULTS',
      `
        Execution Results:
        ${JSON.stringify(executionResults, null, 2)}

        Test Logs:
        ${JSON.stringify(logs, null, 2)}

        Performance Metrics:
        ${JSON.stringify(metrics, null, 2)}

        Provide analysis including:
        1. Pass/fail summary
        2. Root cause analysis for failures
        3. Performance insights
        4. Recommendations for improvement
        5. Flakiness assessment
      `
    );
  }

  /**
   * Analyze page screenshot + DOM to detect selectors and workflows
   * Uses Azure OpenAI chat deployment (vision-capable model) for multimodal understanding
   *
   * @param {object} pageData - Output from PageCrawler._collectPageIntelligence
   * @param {string} pageData.screenshot.base64 - Base64-encoded PNG screenshot
   * @param {Array}  pageData.interactiveElements - DOM elements with attributes & bounding boxes
   * @param {Array}  pageData.accessibilityTree - Flattened accessibility nodes
   * @param {Array}  pageData.forms - Detected form structures
   * @param {string} [intent] - Optional: what the user wants to test (e.g. "login flow")
   */
  async analyzePageForSelectors(pageData, intent = '') {
    if (!this._hasOpenAI()) return this._heuristicPageAnalysis(pageData, intent);
    const { interactiveElements, accessibilityTree, forms, screenshot } = pageData;

    // Build the structured DOM context (text portion of the prompt)
    const domContext = JSON.stringify({
      interactiveElements: interactiveElements.slice(0, 50), // Cap to keep under token limit
      accessibilityTree: accessibilityTree.slice(0, 80),
      forms
    }, null, 2);

    const textPrompt = `
You are analyzing a web page to generate Playwright selectors and detect the user workflow.

PAGE URL: ${pageData.url}
PAGE TITLE: ${pageData.title}

${intent ? `USER INTENT: ${intent}` : ''}

INTERACTIVE ELEMENTS (DOM):
${domContext}

INSTRUCTIONS:
1. Look at the screenshot to understand the visual layout and purpose of each element.
2. Cross-reference with the DOM data to pick the most stable Playwright locator for each element.
3. Detect the primary user workflow (step-by-step actions a user would take).

RESPOND IN THIS EXACT JSON FORMAT:
{
  "pagePurpose": "Brief description of what this page does",
  "workflow": [
    { "step": 1, "action": "click|fill|select|navigate", "target": "element description", "selector": "playwright locator", "data": "test data if fill" }
  ],
  "selectors": [
    { "element": "description", "preferred": "best playwright locator", "fallback": "backup locator", "strategy": "testId|role|text|css", "confidence": 0.95 }
  ],
  "formFlows": [
    { "formName": "name", "fields": [{ "label": "field", "selector": "locator", "type": "text|email|password|select", "testData": "suggested value" }], "submitSelector": "locator" }
  ],
  "navigationMap": ["page1 -> page2 via element"]
}`;

    // Build multimodal message with image + text
    const messages = [
      {
        role: 'system',
        content: 'You are an expert QA automation engineer who analyzes web pages visually and structurally to produce reliable Playwright test selectors and workflow steps. Always prefer data-testid > aria-label > role > text > CSS selectors in that priority order. Return valid JSON only.'
      },
      {
        role: 'user',
        content: [
          {
            type: 'image_url',
            image_url: {
              url: `data:${screenshot.mimeType};base64,${screenshot.base64}`,
              detail: 'high'
            }
          },
          {
            type: 'text',
            text: textPrompt
          }
        ]
      }
    ];

    return this._callVision(this.models.planning, 'ANALYZE PAGE SELECTORS & WORKFLOW', messages);
  }

  /**
   * Analyze multiple pages to detect full application workflow
   *
   * @param {Array} pagesData - Array of page intelligence from PageCrawler
   * @param {string} [intent] - What the user wants to automate
   */
  async detectApplicationWorkflow(pagesData, intent = '') {
    if (!this._hasOpenAI()) return this._heuristicWorkflowDetection(pagesData, intent);
    // Build a summary of all pages (screenshots + condensed DOM)
    const pagesSummary = pagesData.map(p => ({
      url: p.url,
      title: p.title,
      elementCount: p.interactiveElements.length,
      formCount: p.forms.length,
      navLinks: p.navigation.links.map(l => l.text).slice(0, 10)
    }));

    // Use the first page's screenshot for visual context
    const mainScreenshot = pagesData[0]?.screenshot;

    const textPrompt = `
You are analyzing a multi-page web application to detect the end-to-end user workflows.

APPLICATION PAGES:
${JSON.stringify(pagesSummary, null, 2)}

${intent ? `AUTOMATION GOAL: ${intent}` : 'Detect all primary user workflows.'}

For each detected workflow, provide:
1. Workflow name and description
2. Step-by-step page transitions
3. Key selectors needed at each step
4. Test data requirements
5. Assertions to validate each step

RESPOND IN THIS EXACT JSON FORMAT:
{
  "applicationName": "name",
  "workflows": [
    {
      "name": "workflow name",
      "description": "what it tests",
      "priority": "high|medium|low",
      "steps": [
        { "page": "url", "action": "description", "selector": "playwright locator", "assertion": "what to verify" }
      ],
      "testData": { "field": "value" }
    }
  ]
}`;

    const messages = [
      {
        role: 'system',
        content: 'You are an expert QA architect who designs end-to-end test workflows for web applications. Return valid JSON only.'
      },
      {
        role: 'user',
        content: mainScreenshot ? [
          {
            type: 'image_url',
            image_url: {
              url: `data:${mainScreenshot.mimeType};base64,${mainScreenshot.base64}`,
              detail: 'high'
            }
          },
          { type: 'text', text: textPrompt }
        ] : textPrompt
      }
    ];

    return this._callVision(this.models.planning, 'DETECT APPLICATION WORKFLOWS', messages);
  }

  /**
   * Generate a POM Page Object class from crawled page data,
   * following the framework's existing pattern (PWWrapper inheritance, locators.ts, etc.)
   *
   * @param {object} pageData - Output from PageCrawler._collectPageIntelligence
   * @param {string} pageName - Desired class name (e.g., "AccountPage")
   * @param {string} intent - What actions this page supports
   * @param {object} frameworkContext - Existing framework files for pattern matching
   */
  async generatePageObject(pageData, pageName, intent, frameworkContext) {
    if (!this._hasOpenAI()) return this._heuristicPageObject(pageData, pageName, intent, frameworkContext);

    const { interactiveElements, accessibilityTree, forms, screenshot } = pageData;

    const domContext = JSON.stringify({
      interactiveElements: interactiveElements.slice(0, 50),
      accessibilityTree: accessibilityTree.slice(0, 80),
      forms
    }, null, 2);

    let frameworkInfo = '';
    if (frameworkContext) {
      frameworkInfo = `
EXISTING FRAMEWORK PATTERN (follow this exactly):

LOCATORS FILE (pages/locators.ts):
${frameworkContext.locators || 'No locators file'}

BASE CLASS (utility/playwrightWrapper.ts):
${frameworkContext.wrapper || 'No wrapper'}

CUSTOM FIXTURES (utility/customFixtures.ts):
${frameworkContext.fixtures || 'No fixtures'}

EXAMPLE PAGE OBJECTS (follow this pattern):
${Object.entries(frameworkContext.existingPages || {}).map(([name, content]) => `--- ${name} ---\n${content}`).join('\n\n')}

EXAMPLE TESTS (follow this pattern):
${Object.entries(frameworkContext.existingTests || {}).map(([name, content]) => `--- ${name} ---\n${content}`).join('\n\n')}`;
    }

    const textPrompt = `
You are generating a Page Object Model (POM) page class for a Playwright TypeScript framework.

PAGE URL: ${pageData.url}
PAGE TITLE: ${pageData.title}
PAGE CLASS NAME: ${pageName}
${intent ? `INTENT: ${intent}` : ''}

INTERACTIVE ELEMENTS (DOM):
${domContext}

${frameworkInfo}

INSTRUCTIONS:
1. Analyze the screenshot and DOM to identify all interactive elements on this page.
2. Generate a TypeScript page class following the EXACT pattern of the existing framework.
3. The class should extend the appropriate parent class (following the inheritance chain).
4. Add locators to the "locators" field in the JSON response — these get merged into locators.ts.
5. CRITICAL — In the "pageContent" code, NEVER hardcode selectors like page.locator('#username'). Instead, ALWAYS reference selectors from the imported locators object: locators.EmailInput, locators.PasswordInput, etc. Look at the EXAMPLE PAGE OBJECTS — they use locators.XXX for every selector.
6. Each method should represent a user action on this page.
7. CRITICAL — AVOID DUPLICATING methods or locators that ALREADY EXIST in other page objects in the framework:
   - Check the EXISTING PAGE OBJECTS provided above.
   - If a method like clickLogin(), clickContactUs(), fillUsername(), etc. already exists in another page (e.g., LoginPage), do NOT add it to this new page.
   - Only add methods for elements/actions that are UNIQUE to this page and not covered by existing pages.
8. Consider the PAGE CLASS NAME — it indicates the page's purpose:
   - A "WelcomePage" or "DashboardPage" should contain post-login actions (navigation links, dashboard widgets, etc.), NOT login form actions.
   - If the crawled DOM shows a login form but the page name suggests a post-login page, it likely means the URL redirected to login because authentication is needed. In that case, generate ONLY a navigation/placeholder class with a comment noting the page requires authentication to crawl properly.
9. If the page name and the crawled DOM clearly don't match (e.g., name says "Welcome" but DOM shows a login form), set a flag: "domMismatch": true in your response.

RESPOND IN THIS EXACT JSON FORMAT:
{
  "className": "PageClassName",
  "parentClass": "ParentClassName",
  "importStatement": "import { ParentClass } from './parentFile';",
  "pageContent": "<REPLACE THIS with the FULL generated TypeScript class file content including all import statements, the class declaration, and all methods. This must be complete, valid TypeScript code — NOT a placeholder or comment.>",
  "locators": { "locatorName": "selector value" },
  "methods": [
    { "name": "methodName", "description": "what it does", "locator": "selector" }
  ],
  "domMismatch": false,
  "domMismatchReason": ""
}`;

    const messages = [
      {
        role: 'system',
        content: 'You are an expert Playwright automation engineer. Generate Page Object Model classes that follow the exact pattern of the existing framework. Use the same coding style, inheritance, and locator management approach. CRITICAL: Page class methods must reference selectors via the imported locators object (e.g., locators.EmailInput) — NEVER hardcode selector strings like page.locator(\"#username\") inside methods. Return valid JSON only. The "pageContent" field must contain the COMPLETE TypeScript file content with all imports (including locators), the class declaration extending the correct parent, and all method implementations. Never return a placeholder comment — always generate the actual code.'
      },
      {
        role: 'user',
        content: screenshot ? [
          { type: 'image_url', image_url: { url: `data:${screenshot.mimeType};base64,${screenshot.base64}`, detail: 'high' } },
          { type: 'text', text: textPrompt }
        ] : textPrompt
      }
    ];

    return this._callVision(this.models.planning, 'GENERATE PAGE OBJECT', messages);
  }

  /**
   * Generate a framework-aware test spec from requirements,
   * using the framework's custom fixtures, page objects, and patterns.
   *
   * @param {string} requirements - Test requirements text
   * @param {object} frameworkContext - Existing framework files
   * @param {string} testName - Name for the test
   */
  async generateFrameworkTest(requirements, frameworkContext, testName) {
    if (!this._hasOpenAI()) return this._heuristicFrameworkTest(requirements, frameworkContext, testName);

    let frameworkInfo = '';
    if (frameworkContext) {
      const healingBlock = frameworkContext.healingLessons
        ? `

PRIOR SELF-HEAL & TEST-RUN RECTIFICATIONS (same framework — you MUST respect these when choosing flows and locators):
${frameworkContext.healingLessons}
`
        : '';

      frameworkInfo = `
EXISTING FRAMEWORK STRUCTURE (this is the single source of truth — do not invent a different architecture):

CUSTOM FIXTURES (utility/customFixtures.ts):
${frameworkContext.fixtures || 'No fixtures'}

BASE CLASS (utility/playwrightWrapper.ts):
${frameworkContext.wrapper || 'No wrapper'}

AVAILABLE PAGE OBJECTS:
${Object.entries(frameworkContext.existingPages || {}).map(([name, content]) => `--- ${name} ---\n${content}`).join('\n\n')}

EXISTING TESTS (copy the SAME style: imports, path depth, fixture names, credentials/dotenv, test structure):
${Object.entries(frameworkContext.existingTests || {}).map(([name, content]) => `--- ${name} ---\n${content}`).join('\n\n')}

LOCATORS:
${frameworkContext.locators || 'No locators file'}${healingBlock}`;
    }

    const prompt = `
Generate a Playwright test spec file (.spec.ts) for the following requirements.

TEST NAME: ${testName || 'Generated Test'}
REQUIREMENTS:
${requirements}

${frameworkInfo}

CRITICAL RULES (this framework is ESM — "type": "module" — so ALL relative imports MUST end with ".js"):
1. Import { test } from "../utility/customFixtures.js" (NOT from @playwright/test).
2. Import { expect } from "@playwright/test" ONLY if assertions are needed.
3. Import locators with: import { locators } from "../pages/locators.js";
4. Use ONLY the custom fixtures declared in customFixtures.ts (e.g. lop, wp, hp, lp, clp, vp) as destructured test parameters — same names and order style as EXISTING TESTS.
5. Use ONLY the page-object methods that actually exist on the page classes shown above. Do NOT invent methods or constructor patterns not present in those files.
6. Do NOT use raw page.locator(...) in the spec; call page-object methods only. Locators belong inside page objects, not duplicated in specs.
7. Do NOT wrap the entire test body in try/catch — let Playwright surface errors.
8. NEVER reference locators keys that are not present in the LOCATORS section. If something is missing, add a TODO comment instead of guessing.
9. Treat EXISTING TESTS as a template: same folder-relative paths, same dotenv path pattern if present, same credential loading pattern, same test.describe/test structure unless the repo uses a single test block — mirror it exactly.
10. If new page objects are needed, list them under "newPageObjectsNeeded" but still generate the test using ONLY existing fixtures/methods where possible.
11. NO new frameworks, no alternate import roots, no mixing CommonJS require(), no @playwright/test as test source.
12. Continue the suite as the next natural test file: naming, describe titles, and step granularity should match sibling specs.
13. If PRIOR SELF-HEAL block lists old => new selectors, generate steps that would succeed with the NEW selector pattern (via existing page methods / locators), not the obsolete OLD selector.
14. When requirements are ambiguous, prefer the smallest change that extends existing coverage using existing page objects.
15. Output must be drop-in runnable in this repo without manual import fixes.

RESPOND IN THIS EXACT JSON FORMAT:
{
  "testContent": "// Full TypeScript test file content",
  "filename": "TestName.spec.ts",
  "description": "What this test verifies",
  "usedFixtures": ["lop", "wp", "hp"],
  "usedPageObjects": ["LoginPage", "WelcomePage", "HomePage"],
  "newPageObjectsNeeded": ["PageName: description of what methods are needed"]
}`;

    return this._callLLM(this.models.generation, 'GENERATE FRAMEWORK TEST', prompt, 4000);
  }

  // ─── Heuristic fallbacks for framework methods ───────────────

  _heuristicPageObject(pageData, pageName, intent, frameworkContext) {
    const { interactiveElements = [], forms = [], url, title } = pageData;

    // Determine parent class from framework context
    let parentClass = 'PWWrapper';
    let importStatement = 'import { PWWrapper } from "../utility/playwrightWrapper";';

    if (frameworkContext?.existingPages) {
      const pageFiles = Object.keys(frameworkContext.existingPages);
      if (pageFiles.length > 0) {
        // Get last page in chain as parent
        const lastPage = pageFiles[pageFiles.length - 1];
        const lastContent = frameworkContext.existingPages[lastPage];
        const classMatch = lastContent.match(/export class (\w+)/);
        if (classMatch) {
          parentClass = classMatch[1];
          const importFile = lastPage.replace(/\.ts$/, '');
          importStatement = `import { ${parentClass} } from "./${importFile}";`;
        }
      }
    }

    // Generate locators
    const locators = {};
    const methods = [];

    for (const el of interactiveElements.slice(0, 15)) {
      const best = this._bestSelector(el);
      const name = (el.text || el.ariaLabel || el.placeholder || el.name || el.id || '').replace(/[^a-zA-Z0-9]/g, '');
      if (!name) continue;

      const locKey = name.charAt(0).toLowerCase() + name.slice(1);
      locators[locKey] = best.selector;

      const action = (el.tag === 'INPUT' || el.tag === 'TEXTAREA') ? 'fill' : 'click';
      const methodName = action === 'fill'
        ? `enter${name.charAt(0).toUpperCase() + name.slice(1)}`
        : `click${name.charAt(0).toUpperCase() + name.slice(1)}`;

      methods.push({ name: methodName, description: `${action} on ${el.text || el.tag}`, locator: best.selector });
    }

    // Build page content
    const methodsCode = methods.map(m => {
      if (m.name.startsWith('enter')) {
        return `    async ${m.name}(value: string){\n        await this.lppage.locator(locators.${Object.keys(locators).find(k => locators[k] === m.locator) || ''}).fill(value)\n    }`;
      }
      return `    async ${m.name}(){\n        await this.lppage.locator(locators.${Object.keys(locators).find(k => locators[k] === m.locator) || ''}).click()\n    }`;
    }).join('\n\n');

    const pageContent = `${importStatement}\nimport { locators } from "./locators";\n\n\nexport class ${pageName} extends ${parentClass}{\n\n${methodsCode}\n}\n`;

    const parsed = {
      className: pageName,
      parentClass,
      importStatement,
      pageContent,
      locators,
      methods
    };

    return this._makeResult('GENERATE PAGE OBJECT (heuristic)', parsed, parsed);
  }

  _heuristicFrameworkTest(requirements, frameworkContext, testName) {
    const safeName = (testName || 'GeneratedTest').replace(/[^a-zA-Z0-9]/g, '');

    // Determine available fixtures from framework context
    let fixtureParams = 'lop';
    let fixtureList = ['lop'];
    let usedPages = ['LoginPage'];

    if (frameworkContext?.fixtures) {
      const fixtureMatches = frameworkContext.fixtures.match(/(\w+)\s*:\s*async\(\{page\}/g);
      if (fixtureMatches) {
        fixtureList = fixtureMatches.map(m => m.split(':')[0].trim());
        fixtureParams = fixtureList.join(',');
      }
    }

    const testContent = `import { test } from "../utility/customFixtures";
import dotenv from "dotenv"
import credentials from "../Data/login.json"

dotenv.config({path:"Data/prod.env"})

test(\`${testName || 'Generated Test'}\`,async ({${fixtureParams}}) => {

// Requirements: ${requirements.slice(0, 200)}

await lop.loadurl(process.env.BaseUrl as string)
await lop.enterCredentials(credentials[0].Username,credentials[0].Password)
await lop.clickLogin()

// TODO: Add steps based on requirements
// Available fixtures: ${fixtureList.join(', ')}
    
})`;

    const parsed = {
      testContent,
      filename: `${safeName}.spec.ts`,
      description: `Test for: ${requirements.slice(0, 100)}`,
      usedFixtures: fixtureList,
      usedPageObjects: usedPages,
      newPageObjectsNeeded: []
    };

    return this._makeResult('GENERATE FRAMEWORK TEST (heuristic)', parsed, parsed);
  }

  /**
   * Vision-capable LLM call (multimodal messages with images)
   * @private
   */
  async _callVision(model, task, messages, maxTokens = 4000) {
    const maxRetries = 3;
    let lastError;

    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        if (this.provider !== 'azure') {
          throw new Error('Azure OpenAI is not configured (AZURE_OPENAI_* env vars).');
        }
        const client = this._getAzureClient();
        const deployment = this._resolveChatDeployment(model);
        const completion = await client.chat.completions.create({
          model: deployment,
          messages,
          max_tokens: maxTokens,
          temperature: 0.3
        });
        const content = (completion.choices[0]?.message?.content || '').trim();
        let parsed;
        try {
          const jsonMatch = content.match(/\{[\s\S]*\}/);
          if (jsonMatch) parsed = JSON.parse(jsonMatch[0]);
        } catch {
          parsed = null;
        }
        const u = completion.usage || {};
        return {
          success: true,
          model: deployment,
          task,
          content,
          parsed,
          usage: {
            promptTokens: u.prompt_tokens || 0,
            completionTokens: u.completion_tokens || 0,
            totalTokens: u.total_tokens || 0
          },
          timestamp: new Date().toISOString()
        };
      } catch (error) {
        lastError = error;
        if (attempt < maxRetries - 1) {
          await new Promise(resolve => setTimeout(resolve, Math.pow(2, attempt) * 1000));
        }
      }
    }

    throw new Error(`Vision LLM call failed after ${maxRetries} retries: ${lastError.message}`);
  }

  /**
   * Low-level LLM call with retry logic
   * @private
   */
  async _callLLM(model, task, prompt, maxTokens = 4000) {
    const maxRetries = 3;
    let lastError;

    // Try primary model first
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      try {
        console.log(`[LLM] Attempt ${attempt + 1}/${maxRetries} - Model: ${model}, Task: ${task}`);
        
        const result = await this._tryTextGeneration(model, prompt, maxTokens);
        return result;
      } catch (error) {
        lastError = error;
        console.error(`[LLM] Error on attempt ${attempt + 1}: ${error.message}`);
        if (attempt < maxRetries - 1) {
          const delay = Math.pow(2, attempt) * 1000;
          console.log(`[LLM] Retrying in ${delay}ms...`);
          await new Promise(resolve => setTimeout(resolve, delay));
        }
      }
    }

    throw new Error(`LLM call failed after ${maxRetries} retries: ${lastError.message}`);
  }

  /**
   * Attempt text generation with a specific model
   * @private
   */
  async _tryTextGeneration(model, prompt, maxTokens) {
    if (this.provider !== 'azure') {
      throw new Error('Azure OpenAI is not configured. Set AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_CHAT_DEPLOYMENT.');
    }
    const deployment = this._resolveChatDeployment(model);
    const client = this._getAzureClient();
    const completion = await client.chat.completions.create({
      model: deployment,
      messages: [
        {
          role: 'system',
          content: 'You are an expert QA automation engineer. Provide detailed, production-ready solutions. Follow instructions precisely.'
        },
        { role: 'user', content: prompt }
      ],
      max_tokens: Math.min(maxTokens, 8192),
      temperature: 0.7
    });
    const text = (completion.choices[0]?.message?.content || '').trim();
    const u = completion.usage || {};
    return {
      success: true,
      model: deployment,
      task: 'TEXT_GENERATION',
      content: text,
      usage: {
        promptTokens: u.prompt_tokens || 0,
        completionTokens: u.completion_tokens || 0,
        totalTokens: u.total_tokens || 0
      },
      timestamp: new Date().toISOString()
    };
  }

  // ─── Heuristic fallbacks (no Azure OpenAI configured) ────────────────────

  _makeResult(task, content, parsed) {
    return {
      success: true,
      model: 'heuristic',
      task,
      content: typeof content === 'string' ? content : JSON.stringify(content, null, 2),
      parsed: parsed || (typeof content === 'object' ? content : null),
      usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      timestamp: new Date().toISOString(),
      fallback: true
    };
  }

  /** Generate best Playwright selector for an element */
  _bestSelector(el) {
    if (el.dataTestId) return { selector: `[data-testid="${el.dataTestId}"]`, strategy: 'testId', confidence: 0.95 };
    if (el.ariaLabel) return { selector: `getByRole('${el.role || el.tag}', { name: '${el.ariaLabel}' })`, strategy: 'role+name', confidence: 0.9 };
    if (el.role && el.text) return { selector: `getByRole('${el.role}', { name: '${el.text.slice(0, 40)}' })`, strategy: 'role+text', confidence: 0.85 };
    if (el.placeholder) return { selector: `getByPlaceholder('${el.placeholder}')`, strategy: 'placeholder', confidence: 0.85 };
    if (el.text && el.tag === 'A') return { selector: `getByRole('link', { name: '${el.text.slice(0, 40)}' })`, strategy: 'link-text', confidence: 0.85 };
    if (el.text && (el.tag === 'BUTTON' || el.type === 'submit')) return { selector: `getByRole('button', { name: '${el.text.slice(0, 40)}' })`, strategy: 'button-text', confidence: 0.85 };
    if (el.id) return { selector: `#${el.id}`, strategy: 'id', confidence: 0.8 };
    if (el.name) return { selector: `[name="${el.name}"]`, strategy: 'name-attr', confidence: 0.75 };
    if (el.className) {
      const cls = el.className.split(/\s+/).filter(c => !c.match(/^(hover|focus|active|disabled|sm:|md:|lg:)/)).slice(0, 2).join('.');
      if (cls) return { selector: `${el.tag?.toLowerCase() || 'div'}.${cls}`, strategy: 'css-class', confidence: 0.5 };
    }
    return { selector: `${el.tag?.toLowerCase() || '*'}`, strategy: 'tag', confidence: 0.3 };
  }

  _heuristicPageAnalysis(pageData, intent) {
    const { interactiveElements = [], forms = [], url, title } = pageData;

    // Generate selectors for all interactive elements
    const selectors = interactiveElements.slice(0, 50).map(el => {
      const best = this._bestSelector(el);
      return {
        element: el.text || el.ariaLabel || el.placeholder || el.tag,
        preferred: best.selector,
        fallback: el.id ? `#${el.id}` : (el.name ? `[name="${el.name}"]` : `${el.tag?.toLowerCase()}`),
        strategy: best.strategy,
        confidence: best.confidence
      };
    });

    // Detect form flows
    const formFlows = forms.map((form, i) => ({
      formName: form.action || form.id || `form-${i + 1}`,
      fields: (form.fields || []).map(f => {
        const sel = this._bestSelector(f);
        return {
          label: f.label || f.placeholder || f.name || f.type,
          selector: sel.selector,
          type: f.type || 'text',
          testData: f.type === 'email' ? 'test@example.com' : f.type === 'password' ? 'Test@1234' : `test-${f.name || 'value'}`
        };
      }),
      submitSelector: form.submitButton ? this._bestSelector(form.submitButton).selector : 'button[type="submit"]'
    }));

    // Infer workflow from elements
    const workflow = [];
    let step = 1;
    for (const form of forms) {
      for (const f of (form.fields || [])) {
        workflow.push({ step: step++, action: 'fill', target: f.label || f.name || f.type, selector: this._bestSelector(f).selector, data: f.type === 'email' ? 'test@example.com' : 'test-value' });
      }
      if (form.submitButton) {
        workflow.push({ step: step++, action: 'click', target: 'Submit', selector: this._bestSelector(form.submitButton).selector });
      }
    }
    // Add clickable non-form elements
    for (const el of interactiveElements.filter(e => e.tag === 'A' || e.tag === 'BUTTON').slice(0, 5)) {
      if (!workflow.find(w => w.selector === this._bestSelector(el).selector)) {
        workflow.push({ step: step++, action: 'click', target: el.text || el.ariaLabel || el.tag, selector: this._bestSelector(el).selector });
      }
    }

    const parsed = {
      pagePurpose: `Page at ${url} - ${title || 'Untitled'}. Contains ${interactiveElements.length} interactive elements and ${forms.length} form(s).`,
      workflow,
      selectors,
      formFlows,
      navigationMap: interactiveElements.filter(e => e.tag === 'A' && e.href).slice(0, 10).map(e => `${title} -> ${e.text || e.href} via link`),
      _note: 'Generated by heuristic analysis (no LLM configured). Set AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_CHAT_DEPLOYMENT for AI-powered analysis.'
    };

    return this._makeResult('ANALYZE PAGE SELECTORS & WORKFLOW (heuristic)', parsed, parsed);
  }

  _heuristicWorkflowDetection(pagesData, intent) {
    const workflows = [];

    // Build a linear workflow from all crawled pages
    const steps = pagesData.map((p, i) => ({
      page: p.url,
      action: i === 0 ? 'Navigate to starting page' : `Navigate to ${p.title || p.url}`,
      selector: i === 0 ? '' : `getByRole('link', { name: '${p.title || 'link'}' })`,
      assertion: `expect(page).toHaveURL('${p.url}')`
    }));

    workflows.push({
      name: intent || 'Main Navigation Flow',
      description: `Navigate across ${pagesData.length} discovered page(s)`,
      priority: 'high',
      steps,
      testData: {}
    });

    // Per-page form workflows
    for (const page of pagesData) {
      if (page.forms?.length > 0) {
        for (const form of page.forms) {
          const formSteps = (form.fields || []).map((f, j) => ({
            page: page.url,
            action: `Fill ${f.label || f.name || f.type}`,
            selector: this._bestSelector(f).selector,
            assertion: ''
          }));
          if (form.submitButton) {
            formSteps.push({ page: page.url, action: 'Submit form', selector: this._bestSelector(form.submitButton).selector, assertion: '' });
          }
          workflows.push({
            name: `Form: ${form.id || form.action || page.title}`,
            description: `Fill and submit form on ${page.title || page.url}`,
            priority: 'medium',
            steps: formSteps,
            testData: {}
          });
        }
      }
    }

    const parsed = {
      applicationName: pagesData[0]?.title || 'Web Application',
      workflows,
      _note: 'Generated by heuristic analysis (no LLM configured). Set AZURE_OPENAI_API_KEY, AZURE_OPENAI_ENDPOINT, and AZURE_OPENAI_CHAT_DEPLOYMENT for AI-powered analysis.'
    };

    return this._makeResult('DETECT APPLICATION WORKFLOWS (heuristic)', parsed, parsed);
  }

  _heuristicPageFromDefinition(pageDef, frameworkContext) {
    const className = pageDef.name || 'GeneratedPage';
    const parentClass = 'PWWrapper';
    const camelName = className.charAt(0).toLowerCase() + className.slice(1);

    // Generate locators from key elements
    const locators = {};
    (pageDef.keyElements || []).forEach((el, i) => {
      const key = el.replace(/[^a-zA-Z0-9]/g, '').replace(/^./, c => c.toLowerCase());
      locators[key] = `[data-testid="${key}"]`;
    });

    // Generate methods from actions
    const methods = (pageDef.actions || []).map(action => {
      const name = action.replace(/[^a-zA-Z0-9 ]/g, '').split(' ').map((w, i) =>
        i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
      ).join('');
      return { name, description: action, locator: '' };
    });

    const methodsCode = methods.map(m =>
      `    async ${m.name}(){\n        // TODO: implement ${m.description}\n    }`
    ).join('\n\n');

    const pageContent = `import { Page } from "@playwright/test"
import { locators } from "./locators"
import { ${parentClass} } from "../utility/playwrightWrapper";

export class ${className} extends ${parentClass} {

    async loadurl(url: string){
        await this.lppage.goto(url)
    }

${methodsCode}
}`;

    const parsed = {
      className,
      parentClass,
      pageContent,
      locators,
      methods
    };

    return this._makeResult('GENERATE PAGE FROM DEFINITION (heuristic)', parsed, parsed);
  }

  _heuristicPlan(requirements, testData, businessRules) {
    const reqText = typeof requirements === 'string' ? requirements : JSON.stringify(requirements);
    const content = `## Automation Test Plan (Heuristic)

**Requirements:** ${reqText.slice(0, 200)}

### Test Scenarios
1. Verify page loads successfully
2. Verify all form fields accept valid input
3. Verify form submission works
4. Verify error handling for invalid input
5. Verify navigation between pages

### Locator Strategy Priority
1. data-testid attributes
2. ARIA roles + names
3. Placeholder text
4. CSS selectors

### Risk Assessment
- Selector stability: Medium (use data-testid for reliability)
- Flakiness risk: Low-Medium (add proper waits)

_Note: This is a heuristic plan. Set Azure OpenAI environment variables for AI-powered planning._`;

    return this._makeResult('PLAN AUTOMATION TEST STRATEGY (heuristic)', content, null);
  }

  _heuristicIdentifyPages(requirements) {
    const reqText = typeof requirements === 'string' ? requirements : JSON.stringify(requirements);
    const text = reqText.toLowerCase();
    const pages = [];

    if (text.includes('login') || text.includes('credentials') || text.includes('username') || text.includes('password')) {
      pages.push({ name: 'LoginPage', title: 'Login Page', description: 'User enters credentials to authenticate', url: '/login', keyElements: ['Username input', 'Password input', 'Login button'], actions: ['Enter username', 'Enter password', 'Click login'] });
    }
    if (text.includes('dashboard') || text.includes('home')) {
      pages.push({ name: 'DashboardPage', title: 'Dashboard Page', description: 'Main landing page after login', url: '/dashboard', keyElements: ['Navigation menu', 'Welcome message'], actions: ['Verify dashboard loads'] });
    }
    if (text.includes('register') || text.includes('sign up') || text.includes('create account')) {
      pages.push({ name: 'RegisterPage', title: 'Registration Page', description: 'New user registration form', url: '/register', keyElements: ['Name input', 'Email input', 'Password input', 'Submit button'], actions: ['Fill registration form', 'Submit'] });
    }
    if (text.includes('profile') || text.includes('account')) {
      pages.push({ name: 'ProfilePage', title: 'Profile Page', description: 'User profile/account settings', url: '/profile', keyElements: ['Profile form', 'Save button'], actions: ['View profile', 'Update profile'] });
    }
    if (text.includes('search') || text.includes('filter')) {
      pages.push({ name: 'SearchPage', title: 'Search Page', description: 'Search and filter content', url: '/search', keyElements: ['Search input', 'Filter controls', 'Results list'], actions: ['Enter search query', 'Apply filters'] });
    }

    if (pages.length === 0) {
      pages.push({ name: 'MainPage', title: 'Main Page', description: 'Primary application page', url: '/', keyElements: ['Navigation', 'Content area'], actions: ['Navigate', 'Interact'] });
    }

    const parsed = {
      pages,
      flow: pages.map(p => p.name).join(' -> '),
      totalPages: pages.length
    };

    return this._makeResult('IDENTIFY PAGES (heuristic)', parsed, parsed);
  }

  _heuristicScript(scriptType, requirements, testData, context) {
    const reqText = typeof requirements === 'string' ? requirements : JSON.stringify(requirements);
    let script = '';

    if (scriptType === 'playwright') {
      script = `const { test, expect } = require('@playwright/test');

// Heuristic-generated Playwright test
// Requirements: ${reqText.slice(0, 100)}
// Set Azure OpenAI env vars for AI-generated scripts

test.describe('Automated Tests', () => {
  test('should load page and verify title', async ({ page }) => {
    await page.goto('${context || 'http://localhost:3000'}');
    await expect(page).toHaveTitle(/.+/);
  });

  test('should verify interactive elements are visible', async ({ page }) => {
    await page.goto('${context || 'http://localhost:3000'}');
    // Add specific element checks based on your page
    const body = page.locator('body');
    await expect(body).toBeVisible();
  });
});`;
    } else if (scriptType === 'api') {
      script = `const { test, expect } = require('@playwright/test');

// Heuristic-generated API test
test.describe('API Tests', () => {
  test('GET request', async ({ request }) => {
    const response = await request.get('${context || '/api/health'}');
    expect(response.ok()).toBeTruthy();
  });
});`;
    } else {
      script = `// Performance test placeholder
// Install k6 CLI and run: k6 run this-script.js
import http from 'k6/http';
import { check } from 'k6';

export const options = { vus: 10, duration: '30s' };

export default function() {
  const res = http.get('${context || 'http://localhost:3000'}');
  check(res, { 'status is 200': (r) => r.status === 200 });
}`;
    }

    return this._makeResult(`GENERATE ${scriptType.toUpperCase()} SCRIPT (heuristic)`, script, null);
  }

  _heuristicAnalysis(executionResults, logs, metrics) {
    const results = executionResults || {};
    const passed = results.passed || 0;
    const failed = results.failed || 0;
    const total = passed + failed;
    const errorLogs = (logs || []).filter(l => l.level === 'error' || (typeof l === 'string' && l.toLowerCase().includes('error')));

    const content = `## Test Results Analysis (Heuristic)

**Summary:** ${passed}/${total} passed, ${failed} failed

### Failures
${errorLogs.length > 0 ? errorLogs.map(l => `- ${typeof l === 'string' ? l : l.text || l.message}`).join('\n') : 'No error logs found.'}

### Recommendations
${failed > 0 ? '- Review failed test selectors — they may need updating\n- Check if the application UI has changed\n- Add explicit waits for dynamic content' : '- All tests passed. Consider adding more edge cases.'}

_Note: Heuristic analysis. Set Azure OpenAI environment variables for AI-powered insights._`;

    return this._makeResult('ANALYZE TEST RESULTS (heuristic)', content, null);
  }
}

module.exports = LLMRouter;
