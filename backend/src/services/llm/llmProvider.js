/**
 * Azure OpenAI configuration helpers (exclusive backend for LLM + RAG embeddings).
 */

function _readEnvTrim(name) {
  const v = process.env[name];
  if (typeof v !== 'string') return '';
  return v.trim().replace(/^\uFEFF/, '');
}

function _truthy(name) {
  return _readEnvTrim(name).length > 0;
}

/** Strip BOM/whitespace; optional outer quotes; trailing slashes; accidental `/openai` (SDK adds `/openai` itself). */
function normalizeAzureEndpoint(url) {
  if (!url || typeof url !== 'string') return '';
  let u = url.trim().replace(/^\uFEFF/, '');
  if ((u.startsWith('"') && u.endsWith('"')) || (u.startsWith("'") && u.endsWith("'"))) {
    u = u.slice(1, -1).trim();
  }
  u = u.replace(/\/$/, '');
  u = u.replace(/\/openai\/?$/i, '');
  return u.replace(/\/$/, '');
}

/** Trim BOM/spaces and a single pair of wrapping quotes (common .env paste mistake). */
function normalizeAzureApiKey(key) {
  if (!key || typeof key !== 'string') return '';
  let k = key.trim().replace(/^\uFEFF/, '');
  if ((k.startsWith('"') && k.endsWith('"')) || (k.startsWith("'") && k.endsWith("'"))) {
    k = k.slice(1, -1).trim();
  }
  return k;
}

function getAzureOpenAiApiKey() {
  return normalizeAzureApiKey(_readEnvTrim('AZURE_OPENAI_API_KEY'));
}

/** Use when embeddings live on a different key (rare); otherwise same as chat key. */
function getAzureEmbeddingsApiKey() {
  const alt = normalizeAzureApiKey(_readEnvTrim('AZURE_OPENAI_EMBEDDINGS_API_KEY'));
  return alt || getAzureOpenAiApiKey();
}

function getAzureOpenAiEndpoint() {
  return normalizeAzureEndpoint(_readEnvTrim('AZURE_OPENAI_ENDPOINT'));
}

/** Optional: Foundry / multi-resource setups where embeddings hostname differs from chat. */
function getAzureEmbeddingsEndpoint() {
  const alt = normalizeAzureEndpoint(_readEnvTrim('AZURE_OPENAI_EMBEDDINGS_ENDPOINT'));
  return alt || getAzureOpenAiEndpoint();
}

function isAzureOpenAIConfigured() {
  return (
    getAzureOpenAiApiKey().length > 0 &&
    getAzureOpenAiEndpoint().length > 0 &&
    _truthy('AZURE_OPENAI_CHAT_DEPLOYMENT')
  );
}

/** Embeddings deployment name (Azure “deployment”, not only base model name). */
function getAzureEmbeddingsDeploymentName() {
  return _readEnvTrim('AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT') || _readEnvTrim('AZURE_OPENAI_EMBEDDING_DEPLOYMENT');
}

/** RAG embeddings (separate deployment from chat, e.g. text-embedding-3-small). */
function isAzureEmbeddingsConfigured() {
  return (
    getAzureEmbeddingsApiKey().length > 0 &&
    getAzureEmbeddingsEndpoint().length > 0 &&
    getAzureEmbeddingsDeploymentName().length > 0
  );
}

/**
 * Chat deployment names for routing and the model picker.
 * Use AZURE_OPENAI_CHAT_DEPLOYMENTS=dep1,dep2 or a single AZURE_OPENAI_CHAT_DEPLOYMENT.
 */
function listAzureChatDeployments() {
  const multi = process.env.AZURE_OPENAI_CHAT_DEPLOYMENTS;
  if (multi && multi.trim()) {
    return multi.split(',').map((s) => s.trim()).filter(Boolean);
  }
  const one = process.env.AZURE_OPENAI_CHAT_DEPLOYMENT;
  return one && one.trim() ? [one.trim()] : [];
}

/** Chat / vision: Azure only. */
function resolveLlmProvider() {
  return isAzureOpenAIConfigured() ? 'azure' : null;
}

/** DOM RAG index build / query (requires embeddings deployment). */
function isRagIndexingAvailable() {
  return isAzureEmbeddingsConfigured();
}

module.exports = {
  normalizeAzureEndpoint,
  getAzureOpenAiApiKey,
  getAzureEmbeddingsApiKey,
  getAzureOpenAiEndpoint,
  getAzureEmbeddingsEndpoint,
  getAzureEmbeddingsDeploymentName,
  isAzureOpenAIConfigured,
  isAzureEmbeddingsConfigured,
  listAzureChatDeployments,
  resolveLlmProvider,
  isRagIndexingAvailable
};
