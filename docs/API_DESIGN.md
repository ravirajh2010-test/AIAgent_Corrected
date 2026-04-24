# AI QA Agent - API Design Documentation

## Base URL

```
http://localhost:3001/api
```

---

## 1. ADO Integration

### Connect to ADO

```
POST /api/ado/connect
Content-Type: application/json
```

**Request Body:**
```json
{
  "orgUrl": "https://dev.azure.com/your-org",
  "project": "YourProject",
  "pat": "personal-access-token"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "message": "Connected to Azure DevOps"
}
```

---

### Get User Stories

```
GET /api/ado/user-stories?orgUrl={orgUrl}&project={project}&pat={pat}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "count": 12,
    "stories": [
      {
        "id": 1234,
        "title": "As a user, I want to login",
        "state": "Active",
        "assignedTo": "John Doe",
        "description": "...",
        "acceptanceCriteria": "..."
      }
    ]
  }
}
```

---

### Get User Story Details

```
GET /api/ado/user-stories/:id?orgUrl={orgUrl}&project={project}&pat={pat}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "id": 1234,
    "title": "As a user, I want to login",
    "description": "Full description...",
    "acceptanceCriteria": "Given/When/Then...",
    "attachments": [
      { "name": "mockup.png", "url": "..." }
    ]
  }
}
```

---

## 2. Document Management

### Upload Document

```
POST /api/documents/upload
Content-Type: multipart/form-data
```

**Form Data:**
| Field  | Type | Description |
|--------|------|-------------|
| `file` | File | .pdf, .docx, .xlsx, .txt |

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "documentId": "doc_abc123",
    "filename": "requirements.pdf",
    "type": "pdf",
    "size": 204800
  }
}
```

---

### Parse Document

```
POST /api/documents/parse
Content-Type: application/json
```

**Request Body:**
```json
{
  "documentId": "doc_abc123"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "requirements": ["User must be able to login with email and password", "..."],
    "testData": [{ "field": "email", "value": "test@example.com" }],
    "businessRules": ["Password must be at least 8 characters"],
    "acceptanceCriteria": ["Given valid credentials, When user clicks Login, Then user is redirected to dashboard"],
    "scenarios": ["Login with valid credentials", "Login with invalid password"]
  }
}
```

---

## 3. Automation Planning

### Generate Automation Plan

```
POST /api/automation/plan
Content-Type: application/json
```

**Request Body:**
```json
{
  "requirements": ["User must be able to login", "User must be able to register"],
  "context": "Web application with React frontend"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "plan": {
      "summary": "Automation plan for user authentication module",
      "testCases": [
        {
          "id": "TC001",
          "title": "Verify successful login",
          "type": "e2e",
          "priority": "high",
          "steps": ["Navigate to /login", "Enter email", "Enter password", "Click Login", "Verify dashboard is visible"]
        }
      ],
      "estimatedCoverage": "85%",
      "toolRecommendation": "Playwright"
    }
  }
}
```

---

### Generate Script

```
POST /api/automation/generate-script
Content-Type: application/json
```

**Request Body:**
```json
{
  "type": "playwright",
  "testCases": [...],
  "context": "React app, login page at /login",
  "language": "javascript"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "scriptId": "script_xyz789",
    "type": "playwright",
    "code": "const { test, expect } = require('@playwright/test');\n\ntest('login test', async ({ page }) => {\n  ...\n});",
    "filename": "login.spec.js"
  }
}
```

---

## 4. Test Execution

### Execute Playwright Tests

```
POST /api/execution/playwright
Content-Type: application/json
```

**Request Body:**
```json
{
  "scriptPath": "./tests/login.spec.js",
  "options": {
    "headless": true,
    "timeout": 30000,
    "browser": "chromium"
  }
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "results": {
      "status": "passed",
      "passed": 5,
      "failed": 1,
      "skipped": 0,
      "duration": 12340,
      "errors": [
        {
          "test": "login with expired token",
          "message": "Expected status 401, received 200",
          "screenshot": "screenshots/failed_1.png"
        }
      ],
      "logs": [
        { "level": "info", "text": "Navigated to /login", "timestamp": "10:30:01" }
      ]
    }
  }
}
```

---

### Execute API Tests (Newman)

```
POST /api/execution/api
Content-Type: application/json
```

**Request Body:**
```json
{
  "collectionPath": "./collections/auth.postman_collection.json",
  "environment": "./environments/staging.json"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "results": {
      "status": "passed",
      "totalRequests": 15,
      "passed": 14,
      "failed": 1,
      "duration": 4500,
      "errors": [...]
    }
  }
}
```

---

### Execute Performance Tests (k6)

```
POST /api/execution/performance
Content-Type: application/json
```

**Request Body:**
```json
{
  "scriptPath": "./tests/load-test.js",
  "options": {
    "vus": 50,
    "duration": "30s"
  }
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "results": {
      "status": "completed",
      "metrics": {
        "http_req_duration_avg": 245,
        "http_req_duration_p95": 890,
        "http_reqs": 1500,
        "vus_max": 50
      },
      "stdout": "..."
    }
  }
}
```

---

## 5. Self-Healing

### Suggest Alternative Locators

```
POST /api/self-heal/suggest
Content-Type: application/json
```

**Request Body:**
```json
{
  "failedSelector": "#login-button",
  "domSnapshot": "<div class='auth-form'><button data-testid='login-btn' class='btn-primary'>Sign In</button></div>",
  "context": "Button text changed from 'Login' to 'Sign In'"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "alternatives": [
      {
        "selector": "[data-testid='login-btn']",
        "strategy": "Test ID",
        "confidence": 0.95,
        "reason": "data-testid attributes are stable and recommended"
      },
      {
        "selector": "button.btn-primary",
        "strategy": "CSS Class",
        "confidence": 0.7,
        "reason": "Class-based selector, moderately stable"
      },
      {
        "selector": "text=Sign In",
        "strategy": "Text Content",
        "confidence": 0.6,
        "reason": "Text may change but currently matches"
      }
    ],
    "recommendations": [
      "Add data-testid attributes to key interactive elements",
      "Avoid using dynamic IDs or classes as selectors"
    ]
  }
}
```

---

### Analyze Failure

```
POST /api/self-heal/analyze
Content-Type: application/json
```

**Request Body:**
```json
{
  "failureLog": "Error: locator.click: Target closed\n  at ...",
  "scriptPath": "./tests/checkout.spec.js",
  "domSnapshot": "..."
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "analysis": {
      "failureType": "element_not_found",
      "rootCause": "Page navigated before element interaction completed",
      "severity": "high"
    },
    "recommendations": [
      "Add explicit wait before clicking the element",
      "Use page.waitForNavigation() to handle page transitions"
    ]
  }
}
```

---

### Apply Fix

```
POST /api/self-heal/apply
Content-Type: application/json
```

**Request Body:**
```json
{
  "scriptPath": "./tests/checkout.spec.js",
  "oldSelector": "#login-button",
  "newSelector": "[data-testid='login-btn']"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "modified": true,
    "filePath": "./tests/checkout.spec.js",
    "replacements": 2
  }
}
```

---

## 6. Reports

### Generate Report

```
POST /api/reports/generate
Content-Type: application/json
```

**Request Body:**
```json
{
  "executionResults": { ... },
  "format": "html"
}
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "reportId": "rpt_001",
    "filename": "report_2024-01-15_143022.html",
    "format": "html"
  }
}
```

---

### Get Report

```
GET /api/reports/:id
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": {
    "id": "rpt_001",
    "filename": "report_2024-01-15_143022.html",
    "format": "html",
    "content": "<!DOCTYPE html>...",
    "createdAt": "2024-01-15T14:30:22Z"
  }
}
```

---

### List Reports

```
GET /api/reports
```

**Response** `200 OK`:
```json
{
  "success": true,
  "data": [
    {
      "id": "rpt_001",
      "filename": "report_2024-01-15_143022.html",
      "format": "html",
      "createdAt": "2024-01-15T14:30:22Z"
    }
  ]
}
```

---

## Error Responses

All endpoints return errors in a consistent format:

```json
{
  "success": false,
  "error": "Description of what went wrong"
}
```

| Status | Meaning |
|--------|---------|
| `400`  | Bad request / validation error |
| `404`  | Resource not found |
| `500`  | Internal server error |
