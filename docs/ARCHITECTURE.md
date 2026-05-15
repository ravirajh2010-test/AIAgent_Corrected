# AI QA Agent - Architecture Documentation

## System Overview

The AI QA Agent is a full-stack application that automates QA test generation, execution, and maintenance using LLM-powered intelligence. It integrates with Azure DevOps for requirements, parses documents, generates test scripts, executes them, and self-heals broken selectors.

```
┌────────────────────────────────────────────────────────────┐
│                      Frontend (React)                      │
│  Dashboard │ ADO │ Docs │ Plan │ Scripts │ Execute │ Heal  │
└────────────────────────┬───────────────────────────────────┘
                         │ HTTP (Axios)
┌────────────────────────▼───────────────────────────────────┐
│                   Backend (Express.js)                      │
│  Routes → Controllers → Services → External APIs / LLM     │
└────────────────────────────────────────────────────────────┘
```

---

## Backend Architecture

### Layer Diagram

```
HTTP Request
     │
     ▼
┌──────────┐
│  Routes   │  Endpoint definitions, input validation
└────┬─────┘
     │
     ▼
┌──────────────┐
│ Middleware    │  Error handling, request logging, 404
└────┬─────────┘
     │
     ▼
┌──────────────┐
│ Controllers  │  Request/response handling, orchestration
└────┬─────────┘
     │
     ▼
┌──────────────┐
│  Services    │  Business logic, external API calls
└──────────────┘
```

### Service Modules

| Module | Files | Responsibility |
|--------|-------|----------------|
| **ADO Integration** | `services/ado/adoService.js` | Connect to Azure DevOps, fetch user stories, work item details, attachments |
| **Document Parsing** | `services/document/*.js` | Parse PDF, DOCX, XLSX, TXT files into structured requirements |
| **LLM routing** | `services/llm/llmRouter.js`, `services/llm/llmProvider.js` | Azure OpenAI chat completions (text + vision); deployment selection |
| **DOM RAG** | `services/rag/domRAG.js` | Azure OpenAI embeddings for crawl-based locator retrieval |
| **Test Execution** | `services/execution/*.js` | Execute Playwright, Newman (API), and k6 (perf) test suites |
| **Self-Healing** | `services/healing/selectorHealer.js` | Analyze failed selectors, suggest alternatives, apply fixes |
| **Analysis** | `services/analysis/testAnalyzer.js` | Analyze test results, categorize errors, assess trends |
| **Reporting** | `services/reporting/reportGenerator.js` | Generate HTML, JSON, and Markdown reports |

---

## LLM & embeddings (Azure OpenAI)

All generative and embedding traffic goes to **your Azure OpenAI resource** (Microsoft-hosted). The backend uses the official [`openai`](https://www.npmjs.com/package/openai) npm package with the `AzureOpenAI` client—there is no Hugging Face Inference API and no direct calls to `api.openai.com`.

| Layer | File | Role |
|-------|------|------|
| Provider checks | `services/llm/llmProvider.js` | Validates `AZURE_OPENAI_*` env; lists chat deployments |
| Chat / JSON / vision | `services/llm/llmRouter.js` | `chat.completions.create` for planning, scripts, crawl analysis, self-healing |
| RAG vectors | `services/rag/domRAG.js` | `embeddings.create` for crawl index build and semantic query |

**Behaviour:**
- Retries with exponential backoff (up to 3 attempts) on LLM calls
- Heuristic fallbacks when Azure env is not configured (no cloud call)
- Environment variables and setup steps: **`docs/AZURE_OPENAI.md`**

---

## Document Processing Pipeline

```
Upload (multer)
     │
     ▼
┌─────────────────┐
│ File Detection   │ → .pdf / .docx / .xlsx / .txt
└────┬────────────┘
     │
     ▼
┌─────────────────┐
│ Parser Router    │ → pdfParser / wordParser / excelParser
└────┬────────────┘
     │
     ▼
┌─────────────────┐
│ Content Extract  │ → Raw text / structured tables
└────┬────────────┘
     │
     ▼
┌─────────────────┐
│ NLP Extraction   │ → Requirements, Test Data, Business Rules,
│                   │   Acceptance Criteria, Scenarios
└─────────────────┘
```

---

## Test Execution Flow

### Playwright (E2E)

```
Script Path → Spawn Playwright Process → Collect Results
                    │
                    ├─ Screenshots on failure
                    ├─ Console log capture
                    └─ Pass/Fail/Skip counts
```

### Newman (API)

```
Collection Path → Newman.run() → Parse Summary
                       │
                       ├─ Request/Response data
                       ├─ Assertion results
                       └─ Timing metrics
```

### k6 (Performance)

```
Script Path → Spawn k6 Process → Parse stdout JSON
                    │
                    ├─ VUs, RPS, Duration
                    ├─ P95/P99 latencies
                    └─ Error rates
```

---

## Self-Healing Pipeline

```
Failed Selector + DOM Snapshot
          │
          ▼
┌──────────────────┐
│ Parse DOM (JSDOM) │
└────┬─────────────┘
     │
     ▼
┌──────────────────┐
│ Generate          │
│ Alternatives:     │
│  • data-testid    │  (highest priority)
│  • aria-label     │
│  • CSS class      │
│  • XPath          │
│  • Text content   │
│  • Role-based     │
└────┬─────────────┘
     │
     ▼
┌──────────────────┐
│ Rank by           │
│ Confidence Score  │
└────┬─────────────┘
     │
     ▼
┌──────────────────┐
│ Apply Fix         │ → Read file, replace selector, write back
└──────────────────┘
```

---

## Frontend Architecture

### State Management

Uses React Context + `useReducer` for centralized state:

```
AppContext
├── adoConnection     // ADO connection state
├── userStories       // Fetched user stories
├── documents         // Uploaded documents
├── parsedContent     // Parsed document data
├── automationPlan    // LLM-generated test plan
├── generatedScript   // Generated test code
├── executionResults  // Test run results
├── executionLogs     // Console output
├── healingSuggestions // Self-heal alternatives
├── reports           // Generated reports list
├── activeReport      // Currently viewed report
├── loading           // Global loading state
└── error             // Global error state
```

### Page Structure

```
App.jsx (BrowserRouter)
├── Layout.jsx (Sidebar + Content)
│   ├── /              → Dashboard
│   ├── /ado           → ADOConnect
│   ├── /documents     → DocumentUpload
│   ├── /plan          → AutomationPlan
│   ├── /generate      → ScriptGeneration
│   ├── /execute       → TestExecution
│   ├── /self-heal     → SelfHeal
│   └── /reports       → Reports
```

### API Client

Centralized Axios instance (`services/api.js`) with:
- Base URL: `http://localhost:3001/api`
- Service objects for each module (adoService, documentService, etc.)
- Consistent error handling

---

## Directory Structure

```
AiAgent/
├── backend/
│   ├── package.json
│   ├── .gitignore
│   └── src/
│       ├── server.js              # Express server entry
│       ├── config/
│       │   └── constants.js       # App constants
│       ├── controllers/           # 6 controllers
│       ├── middleware/
│       │   └── errorHandler.js    # Error + logging middleware
│       ├── routes/                # 6 route modules
│       ├── services/
│       │   ├── ado/               # Azure DevOps integration
│       │   ├── analysis/          # Test result analysis
│       │   ├── document/          # PDF, DOCX, XLSX parsers
│       │   ├── execution/         # Playwright, Newman, k6
│       │   ├── healing/           # Self-heal logic
│       │   ├── llm/               # Azure OpenAI (llmRouter, llmProvider)
│       │   ├── rag/               # DOM RAG (Azure embeddings)
│       │   └── reporting/         # Report generation
│       └── utils/
│           └── validators.js      # Input validators
├── frontend/
│   ├── package.json
│   ├── vite.config.js
│   ├── tailwind.config.js
│   ├── postcss.config.js
│   ├── index.html
│   └── src/
│       ├── main.jsx               # Entry point
│       ├── App.jsx                # Router
│       ├── context/
│       │   └── AppContext.jsx     # State management
│       ├── components/
│       │   └── Layout.jsx         # App shell
│       ├── pages/                 # 8 page components
│       ├── services/
│       │   └── api.js             # API client
│       └── styles/
│           └── globals.css        # Tailwind directives
└── docs/
    ├── AI_QA_Agent_Management_Overview.excalidraw
    ├── API_DESIGN.md
    ├── ARCHITECTURE.md
    └── AZURE_OPENAI.md
```

---

## Environment variables

Azure OpenAI (required for AI features) is configured in `backend/.env`. Copy from `backend/.env.example`.

```env
PORT=3001
NODE_ENV=development

# Azure OpenAI — chat / vision
AZURE_OPENAI_API_KEY=...
AZURE_OPENAI_ENDPOINT=https://<resource>.openai.azure.com
AZURE_OPENAI_CHAT_DEPLOYMENT=<deployment-name>
# Optional: comma-separated list for multiple deployments in the UI
# AZURE_OPENAI_CHAT_DEPLOYMENTS=gpt-4o,gpt-35-turbo
AZURE_OPENAI_API_VERSION=2024-10-21

# Azure OpenAI — embeddings (DOM RAG / orchestration locator context)
AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT=text-embedding-3-small
```

Full reference: **`docs/AZURE_OPENAI.md`**. ADO settings are documented separately (`ADO_*` in `.env.example`).

---

## Getting Started

```bash
# Backend
cd backend
npm install
npm run dev          # Starts on port 3001

# Frontend
cd frontend
npm install
npm run dev          # Starts on port 5173, proxies /api to 3001
```
