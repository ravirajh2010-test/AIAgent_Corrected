/**
 * Page Crawler Service
 * Crawls a web application to collect DOM, accessibility tree, and screenshots
 * for AI-powered selector generation and workflow detection.
 */

const { chromium } = require('playwright');
const path = require('path');
const fs = require('fs');

class PageCrawler {
  constructor() {
    this.browser = null;
    this.context = null;
    this.crawledPages = [];
    this.visitedUrls = new Set();
    this.screenshotDir = path.join(__dirname, '../../../uploads/screenshots');
  }

  /**
   * Crawl a URL and collect page intelligence
   * @param {string} url - The starting URL to crawl
   * @param {object} options - Crawl options
   * @returns {object} Page intelligence data
   */
  async crawlPage(url, options = {}) {
    // Auto-prepend https:// if no protocol specified
    if (url && !/^https?:\/\//i.test(url)) {
      url = 'https://' + url;
    }

    const {
      maxDepth = 1,
      headless = true,
      waitForSelector = null,
      auth = null,
      clickBeforeCapture = null,
      viewport = { width: 1280, height: 720 }
    } = options;

    if (!fs.existsSync(this.screenshotDir)) {
      fs.mkdirSync(this.screenshotDir, { recursive: true });
    }

    try {
      this.browser = await chromium.launch({ headless });
      this.context = await this.browser.newContext({ viewport });
      const page = await this.context.newPage();

      // Capture the login page DOM before authentication so locator generation
      // can include username/password/login controls as well.
      if (auth?.type === 'form' && auth?.loginUrl) {
        const loginUrl = /^https?:\/\//i.test(auth.loginUrl) ? auth.loginUrl : `https://${auth.loginUrl}`;
        try {
          const preAuthPageData = await this._collectPageIntelligence(page, loginUrl, waitForSelector, null);
          this.crawledPages.push(preAuthPageData);
          this.visitedUrls.add(loginUrl);
        } catch (err) {
          console.log('[PageCrawler] Pre-auth capture skipped:', err.message);
        }
      }

      // Handle authentication if provided
      if (auth) {
        await this._handleAuth(page, auth);
      }

      // Crawl starting page
      const pageData = await this._collectPageIntelligence(page, url, waitForSelector, clickBeforeCapture);
      this.crawledPages.push(pageData);
      this.visitedUrls.add(url);

      // Crawl linked pages if depth > 0
      if (maxDepth > 0) {
        const links = pageData.navigation.links.filter(
          link => !this.visitedUrls.has(link.href) && this._isSameOrigin(url, link.href)
        );

        for (const link of links.slice(0, 10)) { // Limit to 10 subpages
          try {
            const subPageData = await this._collectPageIntelligence(page, link.href, null);
            this.crawledPages.push(subPageData);
            this.visitedUrls.add(link.href);
          } catch {
            // Skip pages that fail to load
          }
        }
      }

      return {
        startUrl: url,
        pages: this.crawledPages,
        totalPages: this.crawledPages.length,
        timestamp: new Date().toISOString()
      };
    } finally {
      await this._cleanup();
    }
  }

  /**
   * Collect all intelligence from a single page
   * @private
   */
  async _collectPageIntelligence(page, url, waitForSelector, clickBeforeCapture = null) {
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 });

    if (waitForSelector) {
      await page.waitForSelector(waitForSelector, { timeout: 10000 });
    }

    // Execute pre-capture click actions (e.g. open a modal/form)
    if (clickBeforeCapture) {
      const clicks = Array.isArray(clickBeforeCapture) ? clickBeforeCapture : [clickBeforeCapture];
      for (const clickTarget of clicks) {
        const selector = typeof clickTarget === 'string' ? clickTarget : clickTarget.selector;
        const waitAfter = typeof clickTarget === 'object' ? clickTarget.waitAfter : null;
        try {
          console.log('[PageCrawler] Pre-capture click:', selector);
          // Try exact selector first, then text-based match
          let locator = page.locator(selector);
          const count = await locator.count();
          if (count === 0) {
            // Try as button/link text match
            locator = page.getByRole('button', { name: selector }).or(
              page.getByRole('link', { name: selector })
            ).or(page.getByText(selector, { exact: false }));
          }
          await locator.first().click({ timeout: 10000 });
          // Wait for content to appear after click
          if (waitAfter) {
            await page.waitForSelector(waitAfter, { state: 'visible', timeout: 10000 });
          } else {
            await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {});
            await page.waitForTimeout(1000); // Brief wait for animations/modals
          }
        } catch (err) {
          console.log('[PageCrawler] Pre-capture click failed for', selector, ':', err.message);
        }
      }
    }

    // Collect all data in parallel
    const [accessibilityTree, interactiveElements, screenshot, pageMetadata] = await Promise.all([
      this._getAccessibilityTree(page),
      this._getInteractiveElements(page),
      this._takeScreenshot(page, url),
      this._getPageMetadata(page)
    ]);

    // Detect navigation links and form areas
    const navigation = await this._detectNavigation(page);
    const forms = await this._detectForms(page);

    return {
      url,
      title: pageMetadata.title,
      metadata: pageMetadata,
      accessibilityTree,
      interactiveElements,
      screenshot, // { path, base64 }
      navigation,
      forms,
      timestamp: new Date().toISOString()
    };
  }

  /**
   * Get the accessibility tree — the best structured data for AI selector inference
   * @private
   */
  async _getAccessibilityTree(page) {
    try {
      const snapshot = await page.accessibility.snapshot();
      return this._flattenAccessibilityTree(snapshot);
    } catch {
      return [];
    }
  }

  /**
   * Flatten the nested accessibility tree into a flat list with paths
   * @private
   */
  _flattenAccessibilityTree(node, path = '', results = []) {
    if (!node) return results;

    const entry = {
      role: node.role,
      name: node.name || '',
      value: node.value || '',
      description: node.description || '',
      path,
      focused: node.focused || false,
      disabled: node.disabled || false,
      checked: node.checked,
      level: node.level
    };

    // Only keep meaningful nodes (skip generic containers)
    if (node.role !== 'none' && node.role !== 'generic') {
      results.push(entry);
    }

    if (node.children) {
      node.children.forEach((child, i) => {
        this._flattenAccessibilityTree(child, `${path}/${node.role}[${i}]`, results);
      });
    }

    return results;
  }

  /**
   * Extract interactive elements with their attributes — focused DOM, not full HTML
   * @private
   */
  async _getInteractiveElements(page) {
    return page.evaluate(() => {
      const selectors = [
        'a[href]',
        'button',
        'input',
        'select',
        'textarea',
        '[role="button"]',
        '[role="link"]',
        '[role="tab"]',
        '[role="menuitem"]',
        '[role="checkbox"]',
        '[role="radio"]',
        '[onclick]',
        '[data-testid]'
      ];

      const elements = document.querySelectorAll(selectors.join(','));
      return Array.from(elements).map(el => {
        const rect = el.getBoundingClientRect();
        return {
          tag: el.tagName.toLowerCase(),
          type: el.type || null,
          id: el.id || null,
          name: el.name || null,
          className: el.className || null,
          text: (el.textContent || '').trim().substring(0, 100),
          placeholder: el.placeholder || null,
          href: el.href || null,
          ariaLabel: el.getAttribute('aria-label'),
          ariaRole: el.getAttribute('role'),
          dataTestId: el.getAttribute('data-testid'),
          value: el.value || null,
          disabled: el.disabled,
          visible: rect.width > 0 && rect.height > 0,
          boundingBox: {
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            width: Math.round(rect.width),
            height: Math.round(rect.height)
          },
          // Outer HTML truncated for context
          outerHtml: el.outerHTML.substring(0, 300)
        };
      }).filter(el => el.visible); // Only visible elements
    });
  }

  /**
   * Take a full-page screenshot and return both file path and base64
   * @private
   */
  async _takeScreenshot(page, url) {
    const filename = `page_${Date.now()}_${url.replace(/[^a-z0-9]/gi, '_').substring(0, 50)}.png`;
    const filepath = path.join(this.screenshotDir, filename);

    const buffer = await page.screenshot({ fullPage: true });
    fs.writeFileSync(filepath, buffer);

    return {
      path: filepath,
      filename,
      base64: buffer.toString('base64'),
      mimeType: 'image/png'
    };
  }

  /**
   * Get page metadata
   * @private
   */
  async _getPageMetadata(page) {
    return page.evaluate(() => ({
      title: document.title,
      url: window.location.href,
      description: document.querySelector('meta[name="description"]')?.content || '',
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        scrollHeight: document.documentElement.scrollHeight
      }
    }));
  }

  /**
   * Detect navigation links and menu structures
   * @private
   */
  async _detectNavigation(page) {
    return page.evaluate(() => {
      const navElements = document.querySelectorAll('nav a, [role="navigation"] a, header a, .sidebar a');
      const links = Array.from(navElements).map(a => ({
        text: (a.textContent || '').trim(),
        href: a.href,
        ariaLabel: a.getAttribute('aria-label')
      })).filter(l => l.href && l.text);

      // Deduplicate
      const seen = new Set();
      return {
        links: links.filter(l => {
          if (seen.has(l.href)) return false;
          seen.add(l.href);
          return true;
        })
      };
    });
  }

  /**
   * Detect forms and their fields
   * @private
   */
  async _detectForms(page) {
    return page.evaluate(() => {
      const forms = document.querySelectorAll('form');
      return Array.from(forms).map((form, i) => ({
        index: i,
        action: form.action,
        method: form.method,
        fields: Array.from(form.querySelectorAll('input, select, textarea')).map(field => ({
          tag: field.tagName.toLowerCase(),
          type: field.type || null,
          name: field.name || null,
          id: field.id || null,
          placeholder: field.placeholder || null,
          required: field.required,
          label: field.labels?.[0]?.textContent?.trim() || null,
          ariaLabel: field.getAttribute('aria-label')
        })),
        submitButton: (() => {
          const btn = form.querySelector('button[type="submit"], input[type="submit"]');
          return btn ? { text: (btn.textContent || btn.value || '').trim(), tag: btn.tagName.toLowerCase() } : null;
        })()
      }));
    });
  }

  /**
   * Handle authentication before crawling
   * @private
   */
  async _handleAuth(page, auth) {
    if (auth.type === 'basic') {
      await this.context.setHTTPCredentials({ username: auth.username, password: auth.password });
    } else if (auth.type === 'cookie') {
      await this.context.addCookies(auth.cookies);
    } else if (auth.type === 'token') {
      await this.context.addInitScript(`localStorage.setItem('${auth.tokenKey || 'token'}', '${auth.token}')`);
    } else if (auth.type === 'form') {
      // Form-based login: navigate to login URL, fill credentials, submit
      let loginUrl = auth.loginUrl;
      if (!loginUrl) throw new Error('auth.loginUrl is required for form-based auth');

      // Sanitize loginUrl — ensure it has a protocol
      if (!/^https?:\/\//i.test(loginUrl)) {
        loginUrl = 'https://' + loginUrl;
      }

      await page.goto(loginUrl, { waitUntil: 'networkidle', timeout: 30000 });

      // Wait for the login form to render. If no password field appears,
      // look for a login link on the page and click it (SPA-friendly).
      let hasLoginForm = false;
      try {
        await page.waitForSelector('input[type="password"]', { state: 'visible', timeout: 8000 });
        hasLoginForm = true;
      } catch {
        // No password field — maybe the URL showed a landing page instead
        // Try to find and click a login link directly (avoids URL resolution issues in SPAs)
        console.log('[PageCrawler] No login form found at', loginUrl, '— looking for login link...');
        const loginLocator = page.locator('a[href*="/login"], a[href*="/signin"], a[href*="/sign-in"], a[href*="/auth"]')
          .or(page.getByRole('link', { name: /log\s?in|sign\s?in/i }));
        const count = await loginLocator.count();

        if (count > 0) {
          console.log('[PageCrawler] Found login link — clicking...');
          await loginLocator.first().click();
          await page.waitForLoadState('networkidle', { timeout: 15000 });
          try {
            await page.waitForSelector('input[type="password"]', { state: 'visible', timeout: 10000 });
            hasLoginForm = true;
          } catch {
            // Still no form
          }
        }

        if (!hasLoginForm) {
          throw new Error(`No login form found at "${loginUrl}" or any linked login page. The page may not have a standard login form. Provide the exact login page URL (e.g. https://yoursite.com/login).`);
        }
      }

      // Dynamically discover the username and password fields from the actual DOM
      const fields = await page.evaluate(() => {
        const inputs = Array.from(document.querySelectorAll('input'));
        const visible = inputs.filter(el => {
          const rect = el.getBoundingClientRect();
          const style = window.getComputedStyle(el);
          return rect.width > 0 && rect.height > 0 && !el.disabled
            && style.display !== 'none' && style.visibility !== 'hidden';
        });

        // Find password field — the most reliable anchor
        const pwdField = visible.find(el => el.type === 'password');

        // Find username field — any visible non-password, non-hidden, non-submit input
        const skipTypes = new Set(['password', 'hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'image', 'reset']);
        const textInputs = visible.filter(el => !skipTypes.has(el.type));

        // Pick the text input closest before the password field, or the first one
        let userField = textInputs[0] || null;
        if (pwdField && textInputs.length > 1) {
          const pwdIdx = inputs.indexOf(pwdField);
          const before = textInputs.filter(el => inputs.indexOf(el) < pwdIdx);
          if (before.length > 0) userField = before[before.length - 1];
        }

        // Find submit button
        const submitBtn = document.querySelector(
          'button[type="submit"], input[type="submit"]'
        ) || document.querySelector('button');

        // Build unique CSS selectors for each field
        const buildSelector = (el) => {
          if (!el) return null;
          if (el.id) return `#${el.id}`;
          if (el.name) return `${el.tagName.toLowerCase()}[name="${el.name}"]`;
          // For type-based, be specific to avoid conflicts
          if (el.type === 'password') return 'input[type="password"]';
          if (el.type === 'email') return 'input[type="email"]';
          if (el.placeholder) return `${el.tagName.toLowerCase()}[placeholder="${el.placeholder}"]`;
          if (el.type) return `${el.tagName.toLowerCase()}[type="${el.type}"]`;
          return null;
        };

        return {
          username: buildSelector(userField),
          password: buildSelector(pwdField),
          submit: buildSelector(submitBtn),
          debug: {
            totalInputs: inputs.length,
            visibleInputs: visible.length,
            textInputs: textInputs.length,
            foundPwd: !!pwdField,
            types: visible.map(el => el.type || 'no-type')
          }
        };
      });

      console.log('[PageCrawler] Login form discovery:', JSON.stringify(fields.debug));

      // Fill username
      const userSel = auth.usernameSelector || fields.username;
      if (!userSel) throw new Error(`Could not find username input field on login page. Debug: ${JSON.stringify(fields.debug)}`);
      await page.locator(userSel).first().fill(auth.username);

      // Fill password
      const pwdSel = auth.passwordSelector || fields.password;
      if (!pwdSel) throw new Error('Could not find password input field on login page');
      await page.locator(pwdSel).first().fill(auth.password);

      // Click submit
      const submitSel = auth.submitSelector || fields.submit;
      if (submitSel) {
        await page.locator(submitSel).first().click();
      } else {
        // Fallback: press Enter in the password field
        await page.locator(pwdSel).first().press('Enter');
      }

      // Wait for navigation after login
      await page.waitForLoadState('networkidle', { timeout: 15000 });

      // Optional: wait for a post-login selector to confirm login succeeded
      if (auth.waitAfterLogin) {
        await page.waitForSelector(auth.waitAfterLogin, { timeout: 10000 });
      }
    }
  }

  /**
   * Check if URL is same origin as base URL
   * @private
   */
  _isSameOrigin(baseUrl, targetUrl) {
    try {
      return new URL(baseUrl).origin === new URL(targetUrl).origin;
    } catch {
      return false;
    }
  }

  async _cleanup() {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
      this.context = null;
    }
    this.crawledPages = [];
    this.visitedUrls.clear();
  }
}

module.exports = PageCrawler;
