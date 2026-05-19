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
| `AZURE_OPENAI_EMBEDDING_DEPLOYMENT` | No | Same as above (singular **Embedding**); supported as an alias if your `.env` uses that name |
| `AZURE_OPENAI_EMBEDDINGS_ENDPOINT` | No | If embeddings are on a different host than chat (rare), set this; otherwise `AZURE_OPENAI_ENDPOINT` is used |
| `AZURE_OPENAI_EMBEDDINGS_API_KEY` | No | If set, used for embeddings only; otherwise `AZURE_OPENAI_API_KEY` |
| `AZURE_OPENAI_EMBEDDINGS_API_VERSION` | No | Overrides `AZURE_OPENAI_API_VERSION` / `OPENAI_API_VERSION` **only** for embedding requests |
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
- **401 on crawl / reindex (“Failed to embed texts”)** — The key must belong to the **same** hostname you set in `AZURE_OPENAI_ENDPOINT` (or `AZURE_OPENAI_EMBEDDINGS_ENDPOINT`). For **Microsoft Foundry** (`https://<resource>.services.ai.azure.com`), copy **Key 1** or **Key 2** from that resource’s **Keys and Endpoint** (or the key shown on the deployment) and paste into `AZURE_OPENAI_API_KEY` with **no** extra spaces or duplicate quotes. **Restart the backend** after changing `.env`. If you pasted the endpoint with a trailing `/openai`, remove it — the SDK adds `/openai` itself (double `/openai` breaks auth). If chat works but embeddings still 401, try `AZURE_OPENAI_EMBEDDINGS_API_VERSION=2025-04-01-preview` (some Foundry regions expect a newer data-plane version for embeddings).
- **404 on deployment** (“The API deployment for this resource does not exist”) — `AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT` / `AZURE_OPENAI_CHAT_DEPLOYMENT` must match a deployment that exists on **the same** resource as `AZURE_OPENAI_ENDPOINT`. A common mistake is copying deployment names from **Microsoft Foundry** (`*.services.ai.azure.com`) while `AZURE_OPENAI_ENDPOINT` still points at a **different** classic resource (`*.openai.azure.com`). Fix: either create an embeddings deployment on the classic resource and use that name, or set endpoint + key to the resource where those deployments actually live (and use `AZURE_OPENAI_EMBEDDINGS_ENDPOINT` if chat and embeddings are split across hosts).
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
