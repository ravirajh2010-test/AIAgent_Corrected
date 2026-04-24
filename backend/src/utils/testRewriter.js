/**
 * Rewrite a generated Playwright test so it complies with the POM_Nov25
 * framework conventions:
 *  - This framework is ESM ("type": "module"); all relative imports MUST end with .js.
 *  - Tests import { test } from "../utility/customFixtures.js".
 *  - `expect` stays imported from "@playwright/test".
 *  - `locators` is imported from "../pages/locators.js".
 *  - Page object imports live under ../pages/<file>.js.
 *
 * The frameworkContext argument is optional; if provided it is used to decide
 * which relative page-object imports must have the .js suffix appended.
 */
function rewriteFrameworkImports(content, frameworkContext) {
  if (!content || typeof content !== 'string') return content;

  let updated = content;

  updated = updated.replace(/^```[a-zA-Z]*\s*/m, '').replace(/```\s*$/m, '').trim();

  const knownPageFiles = new Set(
    Object.keys(frameworkContext?.existingPages || {}).map((f) => f.replace(/\.ts$/, ''))
  );

  // Split `import { test, expect, ... } from "@playwright/test"` so that
  // `test` is sourced from customFixtures while everything else stays on
  // @playwright/test.
  updated = updated.replace(
    /import\s*\{([^}]*)\}\s*from\s*["']@playwright\/test["'];?/g,
    (full, inner) => {
      const names = inner
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean);
      const keepInPlaywright = names.filter((n) => n !== 'test');
      const hasTest = names.includes('test');
      const lines = [];
      if (keepInPlaywright.length > 0) {
        lines.push(`import { ${keepInPlaywright.join(', ')} } from "@playwright/test";`);
      }
      if (hasTest) {
        lines.push(`import { test } from "../utility/customFixtures.js";`);
      }
      return lines.join('\n');
    }
  );

  // Normalize locators import regardless of what the model wrote.
  updated = updated.replace(
    /import\s*\{\s*locators\s*\}\s*from\s*["'][^"']+["'];?/g,
    'import { locators } from "../pages/locators.js";'
  );

  // Ensure customFixtures import uses .js suffix.
  updated = updated.replace(
    /from\s*["'](\.\.\/utility\/customFixtures)(?!\.js)["']/g,
    'from "$1.js"'
  );

  // Append .js to relative imports that point at a known page file.
  updated = updated.replace(
    /from\s*["'](\.\.\/pages\/([^"']+?))(?!\.js)["']/g,
    (full, fullPath, fileBase) => {
      if (knownPageFiles.size > 0 && !knownPageFiles.has(fileBase)) return full;
      return `from "${fullPath}.js"`;
    }
  );

  // Inject locators import if referenced but missing.
  if (/\blocators\s*\./.test(updated) && !/from\s*["']\.\.\/pages\/locators\.js["']/.test(updated)) {
    const lines = updated.split('\n');
    const lastImportIdx = lines.reduce((acc, line, idx) => (line.trim().startsWith('import ') ? idx : acc), -1);
    const insertAt = lastImportIdx === -1 ? 0 : lastImportIdx + 1;
    lines.splice(insertAt, 0, 'import { locators } from "../pages/locators.js";');
    updated = lines.join('\n');
  }

  // Inject test import from customFixtures if fixtures are destructured but import missing.
  if (/test\s*\(\s*["'][^"']+["'],\s*async\s*\(\s*\{\s*[a-z]{1,4}[,}\s]/.test(updated)
      && !/from\s*["']\.\.\/utility\/customFixtures\.js["']/.test(updated)) {
    const lines = updated.split('\n');
    const lastImportIdx = lines.reduce((acc, line, idx) => (line.trim().startsWith('import ') ? idx : acc), -1);
    const insertAt = lastImportIdx === -1 ? 0 : lastImportIdx + 1;
    lines.splice(insertAt, 0, 'import { test } from "../utility/customFixtures.js";');
    updated = lines.join('\n');
  }

  return updated;
}

/**
 * Strip references to locator keys that don't exist in the framework's locators.ts.
 * Instead of a TypeScript error at `locators.xxx`, swap to a safe placeholder and
 * add a TODO comment so the developer knows exactly which key is missing.
 */
function stripUnknownLocatorReferences(content, availableKeys) {
  if (!content || !Array.isArray(availableKeys) || availableKeys.length === 0) return content;
  const known = new Set(availableKeys);
  const missing = new Set();

  let updated = content.replace(/locators\.([A-Za-z0-9_]+)/g, (full, key) => {
    if (known.has(key)) return full;
    missing.add(key);
    return `/* TODO: add "${key}" to locators.ts */ locators.${availableKeys[0]}`;
  });

  if (missing.size > 0) {
    updated = `// NOTE: The following locator keys were referenced but missing in locators.ts:\n// ${[...missing].join(', ')}\n// Save these from the Plan Automation tab and re-run.\n${updated}`;
  }
  return updated;
}

module.exports = {
  rewriteFrameworkImports,
  stripUnknownLocatorReferences
};
