# Azure OpenAI configuration

The backend uses **only** [Azure OpenAI Service](https://learn.microsoft.com/azure/ai-services/openai/). There is no Hugging Face Inference API, no `OPENAI_API_KEY` for `api.openai.com`, and no `@huggingface/inference` dependency.

The Node client is the official [`openai`](https://www.npmjs.com/package/openai) package with **`AzureOpenAI`** (`backend/src/services/llm/llmRouter.js`, `backend/src/services/rag/domRAG.js`).

---

## Prerequisites in Azure

1. An **Azure OpenAI** resource in your subscription.
2. At least one **chat** model deployment (for text, JSON, and—if the model supports it—vision). Examples: `gpt-4o`, `gpt-4.1`, `gpt-35-turbo`.
3. A separate **embeddings** deployment for DOM RAG (e.g. `text-embedding-3-small` or `text-embedding-ada-002`). Use the **deployment name** from Azure (not necessarily the same as the model name).

---

## Environment variables

Set these in `backend/.env`. See `backend/.env.example` for a full template including ADO and server settings.

| Variable | Required | Purpose |
|----------|----------|---------|
| `AZURE_OPENAI_API_KEY` | Yes (for AI) | API key from the Azure OpenAI resource |
| `AZURE_OPENAI_ENDPOINT` | Yes | Resource endpoint, e.g. `https://your-resource.openai.azure.com` (no trailing path) |
| `AZURE_OPENAI_CHAT_DEPLOYMENT` | Yes | Deployment name used for chat / vision / JSON tasks |
| `AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT` | For RAG | Deployment name for crawl indexes and semantic locator search |
| `AZURE_OPENAI_API_VERSION` | No | Defaults to `2024-10-21`; must match a [supported REST API version](https://learn.microsoft.com/azure/ai-services/openai/reference) for your resource |
| `OPENAI_API_VERSION` | No | Alternative to `AZURE_OPENAI_API_VERSION` if your org standardizes on this name |

### Multiple chat deployments (script generator)

Optional comma-separated list; when set, it defines the model dropdown instead of a single deployment:

```env
AZURE_OPENAI_CHAT_DEPLOYMENTS=gpt-4o,gpt-35-turbo
```

If omitted, the UI uses `AZURE_OPENAI_CHAT_DEPLOYMENT` only.

---

## Features vs. configuration

| Feature | Needs |
|---------|--------|
| Planning, script generation, crawl analysis, self-healing (text) | Chat variables above |
| Screenshot / multimodal crawl or healing | A **vision-capable** chat deployment (e.g. GPT-4o) |
| Save crawl → auto RAG index, RAG query, orchestration locator hints | Chat **and** `AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT` |

If chat is configured but embeddings are not, AI text features work; RAG index build and embedding-based query will error until embeddings are configured.

---

## Troubleshooting

- **401 / 403** — Wrong or expired key; or deployment name does not exist on the resource.
- **404 on deployment** — `AZURE_OPENAI_CHAT_DEPLOYMENT` / `AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT` must match the **deployment** name in Azure OpenAI Studio, not only the base model name.
- **`api-version` errors** — Set `AZURE_OPENAI_API_VERSION` to a version your region and model support (see Microsoft docs).
- **Endpoint** — Use the resource endpoint from Azure Portal (`https://<resource>.openai.azure.com`). Do not append `/openai` manually; the SDK adds the path.

---

## Related code

| Area | File |
|------|------|
| Env validation, deployment list | `backend/src/services/llm/llmProvider.js` |
| Chat, vision, retries | `backend/src/services/llm/llmRouter.js` |
| Embeddings for RAG | `backend/src/services/rag/domRAG.js` |
| Self-healing LLM call | `backend/src/controllers/frameworkController.js` (`completeChat`) |

---

## Documentation history

Older drafts described OpenAI public API or Hugging Face. The current architecture is **Azure OpenAI only**; see `docs/ARCHITECTURE.md` for the full system picture.
