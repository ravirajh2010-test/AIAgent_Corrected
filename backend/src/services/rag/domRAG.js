/**
 * DOM RAG Service
 *
 * Builds per-element vector indexes from saved crawl JSON files to enable
 * retrieval-augmented locator generation and self-healing.
 *
 * Design:
 *  - Embedding: OpenAI text-embedding-3-small
 *  - Storage:   Local JSON index per saved crawl, written alongside the crawl file
 *  - Scope:     Each interactive element = one retrievable chunk
 *  - Similarity: cosine similarity over stored vectors
 */

const fs = require('fs');
const path = require('path');
const OpenAI = require('openai');

const SAVED_CRAWLS_DIR = path.join(__dirname, '../../../data/savedCrawls');
const INDEX_DIR = path.join(__dirname, '../../../data/ragIndexes');
const EMBED_MODEL = process.env.OPENAI_EMBEDDING_MODEL || 'text-embedding-3-small';
const EMBED_BATCH = 64;

class DomRAG {
  constructor() {
    this.client = null;
  }

  _getClient() {
    if (!this.client) {
      if (!process.env.OPENAI_API_KEY) {
        throw new Error('OPENAI_API_KEY not configured — cannot build RAG index.');
      }
      this.client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
    }
    return this.client;
  }

  _ensureDirs() {
    if (!fs.existsSync(INDEX_DIR)) fs.mkdirSync(INDEX_DIR, { recursive: true });
  }

  _indexPathFor(crawlFilename) {
    const base = crawlFilename.replace(/\.json$/i, '');
    return path.join(INDEX_DIR, `${base}.index.json`);
  }

  /**
   * Convert an interactive element into a compact natural-language description
   * that captures intent for semantic search. Preserves DOM metadata for retrieval.
   */
  _describeElement(el, page) {
    const parts = [];
    if (el.tag) parts.push(`<${el.tag}>`);
    if (el.type) parts.push(`type=${el.type}`);
    if (el.ariaRole) parts.push(`role=${el.ariaRole}`);
    if (el.ariaLabel) parts.push(`aria-label="${el.ariaLabel}"`);
    if (el.placeholder) parts.push(`placeholder="${el.placeholder}"`);
    if (el.text) parts.push(`text="${String(el.text).slice(0, 80)}"`);
    if (el.name) parts.push(`name="${el.name}"`);
    if (el.id) parts.push(`id="${el.id}"`);
    if (el.dataTestId) parts.push(`data-testid="${el.dataTestId}"`);
    if (el.href) parts.push(`href="${el.href}"`);
    const pageHint = `on page "${page.title || ''}" (${page.url || ''})`;
    return `${parts.join(' ')} ${pageHint}`.trim();
  }

  /**
   * Build best-effort Playwright locator candidates for an element, ordered by
   * reliability. Self-healing picks the next one when the current locator breaks.
   */
  _locatorCandidates(el) {
    const esc = (v) => String(v || '').replace(/"/g, '\\"').trim();
    const tag = el.tag || 'div';
    const candidates = [];
    if (el.dataTestId) candidates.push({ strategy: 'testId', selector: `[data-testid="${esc(el.dataTestId)}"]` });
    if (el.id) candidates.push({ strategy: 'id', selector: `#${esc(el.id)}` });
    if (el.ariaLabel) candidates.push({ strategy: 'ariaLabel', selector: `${tag}[aria-label="${esc(el.ariaLabel)}"]` });
    if (el.name && el.type) candidates.push({ strategy: 'name+type', selector: `${tag}[name="${esc(el.name)}"][type="${esc(el.type)}"]` });
    if (el.name) candidates.push({ strategy: 'name', selector: `${tag}[name="${esc(el.name)}"]` });
    if (el.placeholder) candidates.push({ strategy: 'placeholder', selector: `${tag}[placeholder="${esc(el.placeholder)}"]` });
    if ((tag === 'button' || tag === 'a') && el.text) {
      candidates.push({ strategy: 'text', selector: `${tag}:has-text("${esc(String(el.text).slice(0, 60))}")` });
    }
    if (el.ariaRole && el.text) {
      candidates.push({ strategy: 'role+text', selector: `getByRole('${el.ariaRole}', { name: '${esc(String(el.text).slice(0, 60))}' })` });
    }
    if (el.type && !['text', 'password', 'email'].includes(String(el.type).toLowerCase())) {
      candidates.push({ strategy: 'type', selector: `${tag}[type="${esc(el.type)}"]` });
    }
    return candidates;
  }

  async _embedBatch(texts) {
    const client = this._getClient();
    const result = await client.embeddings.create({ model: EMBED_MODEL, input: texts });
    return result.data.map((d) => d.embedding);
  }

  async _embedAll(texts) {
    const vectors = [];
    for (let i = 0; i < texts.length; i += EMBED_BATCH) {
      const slice = texts.slice(i, i + EMBED_BATCH);
      const embedded = await this._embedBatch(slice);
      vectors.push(...embedded);
    }
    return vectors;
  }

  /**
   * Build (or rebuild) a per-element index for a saved crawl file.
   * @param {string} crawlFilename - filename inside data/savedCrawls
   */
  async buildIndex(crawlFilename) {
    this._ensureDirs();
    const crawlPath = path.join(SAVED_CRAWLS_DIR, crawlFilename);
    if (!fs.existsSync(crawlPath)) {
      throw new Error(`Saved crawl not found: ${crawlFilename}`);
    }
    const crawl = JSON.parse(fs.readFileSync(crawlPath, 'utf-8'));
    const pages = crawl.pages || [];

    const chunks = [];
    for (const page of pages) {
      const elements = page.interactiveElements || [];
      for (const el of elements) {
        const description = this._describeElement(el, page);
        const candidates = this._locatorCandidates(el);
        if (!candidates.length) continue;
        chunks.push({
          pageUrl: page.url,
          pageTitle: page.title,
          description,
          element: {
            tag: el.tag,
            type: el.type,
            id: el.id,
            name: el.name,
            text: el.text,
            ariaLabel: el.ariaLabel,
            ariaRole: el.ariaRole,
            placeholder: el.placeholder,
            dataTestId: el.dataTestId,
            href: el.href
          },
          candidates
        });
      }
    }

    if (chunks.length === 0) {
      const emptyIndex = {
        source: crawlFilename,
        embeddingModel: EMBED_MODEL,
        createdAt: new Date().toISOString(),
        chunks: []
      };
      fs.writeFileSync(this._indexPathFor(crawlFilename), JSON.stringify(emptyIndex, null, 2), 'utf-8');
      return { indexed: 0, filename: path.basename(this._indexPathFor(crawlFilename)) };
    }

    const embeddings = await this._embedAll(chunks.map((c) => c.description));
    const indexed = chunks.map((c, i) => ({ ...c, embedding: embeddings[i] }));

    const indexPayload = {
      source: crawlFilename,
      embeddingModel: EMBED_MODEL,
      createdAt: new Date().toISOString(),
      chunks: indexed
    };

    const indexPath = this._indexPathFor(crawlFilename);
    fs.writeFileSync(indexPath, JSON.stringify(indexPayload), 'utf-8');

    return {
      indexed: indexed.length,
      filename: path.basename(indexPath),
      path: indexPath
    };
  }

  _cosine(a, b) {
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) {
      dot += a[i] * b[i];
      na += a[i] * a[i];
      nb += b[i] * b[i];
    }
    if (!na || !nb) return 0;
    return dot / (Math.sqrt(na) * Math.sqrt(nb));
  }

  _loadIndexFile(indexFilename) {
    const p = path.join(INDEX_DIR, indexFilename);
    if (!fs.existsSync(p)) throw new Error(`Index not found: ${indexFilename}`);
    return JSON.parse(fs.readFileSync(p, 'utf-8'));
  }

  _loadAllIndexes() {
    if (!fs.existsSync(INDEX_DIR)) return [];
    return fs.readdirSync(INDEX_DIR)
      .filter((f) => f.endsWith('.index.json'))
      .map((f) => {
        try { return JSON.parse(fs.readFileSync(path.join(INDEX_DIR, f), 'utf-8')); }
        catch { return null; }
      })
      .filter(Boolean);
  }

  /**
   * Return the full per-element chunks of an index (without embeddings),
   * ready for frontend previews. Each chunk already carries the ranked Playwright
   * locator candidates produced at build time.
   */
  getIndexChunks(indexFilename) {
    const idx = this._loadIndexFile(indexFilename);
    const chunks = (idx.chunks || []).map((c) => ({
      pageUrl: c.pageUrl,
      pageTitle: c.pageTitle,
      description: c.description,
      element: c.element,
      candidates: c.candidates
    }));
    return {
      filename: indexFilename,
      source: idx.source,
      embeddingModel: idx.embeddingModel,
      createdAt: idx.createdAt,
      totalChunks: chunks.length,
      chunks
    };
  }

  listIndexes() {
    if (!fs.existsSync(INDEX_DIR)) return [];
    return fs.readdirSync(INDEX_DIR)
      .filter((f) => f.endsWith('.index.json'))
      .map((f) => {
        const full = path.join(INDEX_DIR, f);
        try {
          const j = JSON.parse(fs.readFileSync(full, 'utf-8'));
          return {
            filename: f,
            source: j.source,
            embeddingModel: j.embeddingModel,
            createdAt: j.createdAt,
            totalChunks: j.chunks?.length || 0
          };
        } catch {
          return { filename: f, error: 'corrupt' };
        }
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  /**
   * Retrieve the most relevant elements for a natural-language query.
   * @param {string} queryText
   * @param {object} options
   * @param {string} [options.indexFilename] - restrict to a single index
   * @param {number} [options.topK=5]
   * @param {string} [options.pageUrl] - prefer results from this page
   */
  async query(queryText, options = {}) {
    const { indexFilename, topK = 5, pageUrl } = options;
    const [queryVec] = await this._embedAll([queryText]);

    const indexes = indexFilename ? [this._loadIndexFile(indexFilename)] : this._loadAllIndexes();
    const scored = [];
    for (const idx of indexes) {
      for (const chunk of idx.chunks || []) {
        const score = this._cosine(queryVec, chunk.embedding);
        const pageBoost = pageUrl && chunk.pageUrl === pageUrl ? 0.05 : 0;
        scored.push({
          score: score + pageBoost,
          source: idx.source,
          pageUrl: chunk.pageUrl,
          pageTitle: chunk.pageTitle,
          description: chunk.description,
          element: chunk.element,
          candidates: chunk.candidates
        });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, topK);
  }
}

module.exports = DomRAG;
