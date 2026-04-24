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
| **LLM Routing** | `services/llm/llmRouter.js` | Route requests to appropriate OpenAI models based on task type |
| **Test Execution** | `services/execution/*.js` | Execute Playwright, Newman (API), and k6 (perf) test suites |
| **Self-Healing** | `services/healing/selectorHealer.js` | Analyze failed selectors, suggest alternatives, apply fixes |
| **Analysis** | `services/analysis/testAnalyzer.js` | Analyze test results, categorize errors, assess trends |
| **Reporting** | `services/reporting/reportGenerator.js` | Generate HTML, JSON, and Markdown reports |

---

## LLM Routing Strategy

The system uses different OpenAI models based on task complexity:

```
Task Type           → Model              → Purpose
─────────────────────────────────────────────────────
Planning            → gpt-4o             → Test case planning, strategy
Code Generation     → gpt-4-turbo (4.1)  → Script generation, code fixes
Analysis            → gpt-4o-mini        → Result analysis, categorization
```

**Key Features:**
- Automatic retry with exponential backoff (3 attempts)
- Structured JSON output parsing
- Temperature tuning per task type (0.3 for code, 0.7 for planning)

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
│       │   ├── llm/               # OpenAI routing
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
    ├── API_DESIGN.md
    └── ARCHITECTURE.md
```

---

## Environment Variables

```env
# Backend
PORT=3001
OPENAI_API_KEY=sk-...
NODE_ENV=development

# ADO (passed per-request, not stored)
# ADO_ORG_URL, ADO_PROJECT, ADO_PAT
```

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
