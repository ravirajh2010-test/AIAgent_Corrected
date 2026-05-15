/**
 * Azure OpenAI configuration helpers (exclusive backend for LLM + RAG embeddings).
 */

function _truthy(name) {
  const v = process.env[name];
  return typeof v === 'string' && v.trim().length > 0;
}

function normalizeAzureEndpoint(url) {
  if (!url || typeof url !== 'string') return '';
  return url.trim().replace(/\/$/, '');
}

function isAzureOpenAIConfigured() {
  return _truthy('AZURE_OPENAI_API_KEY') && _truthy('AZURE_OPENAI_ENDPOINT') && _truthy('AZURE_OPENAI_CHAT_DEPLOYMENT');
}

/** RAG embeddings (separate deployment from chat, e.g. text-embedding-3-small). */
function isAzureEmbeddingsConfigured() {
  return _truthy('AZURE_OPENAI_API_KEY') && _truthy('AZURE_OPENAI_ENDPOINT') && _truthy('AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT');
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
  isAzureOpenAIConfigured,
  isAzureEmbeddingsConfigured,
  listAzureChatDeployments,
  resolveLlmProvider,
  isRagIndexingAvailable
};
