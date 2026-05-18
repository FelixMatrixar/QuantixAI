# Quantix AI

> **Steel takeoffs in two minutes.**
> Drop a structural drawing. Every member measured, labelled, and exported to a clean Bill of Materials — no pixel-guessing, no manual tallying.

---

## What it does

Quantix AI is an agentic AI system for structural steel quantity takeoffs. You upload a vector PDF drawing, describe what you want annotated, and an AI agent autonomously:

1. Reads vector geometry and text directly from the PDF
2. Snaps to structural member lines
3. Draws measurement annotations on the drawing
4. Exports a complete BOM spreadsheet (Excel)

All without OCR guessing, manual calibration, or repetitive clicking.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                        Browser                              │
│   React + Vite · PDF.js viewer · Socket.io real-time       │
└────────────────────────┬────────────────────────────────────┘
                         │ HTTPS + WSS
┌────────────────────────▼────────────────────────────────────┐
│                   NestJS API  :3000                         │
│                                                             │
│   ChatController  →  AgentService (ReAct loop)             │
│   ChatGateway     →  WebSocket events                      │
│   ClerkGuard      →  JWT auth                              │
└──────┬─────────────────────────────────────────────────────┘
       │ HTTP
  ┌────┴──────────────────────────────────┐
  │          Python Microservices         │
  │                                       │
  │  PDF Engine   :8001  (PyMuPDF, OCR)  │
  │  Steel DB     :8002  (section lib)   │
  │  BOM Export   :8003  (openpyxl)      │
  └───────────────────────────────────────┘
       │
  ┌────┴──────────┐
  │  PostgreSQL   │
  │  Prisma ORM   │
  └───────────────┘
```

### How a takeoff works

```
Upload PDF  →  Agent reads vector lines + text
            →  LLM reasons about member locations
            →  Tools: snap_vector → annotate_member → checkpoint
            →  PDF updated live in browser
            →  Export annotated PDF + BOM Excel
```

The agent runs a **ReAct loop** — Reasoning + Acting — calling tools iteratively until the drawing is fully annotated. Every token streams back to the browser in real time via WebSocket.

---

## Tech stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, TypeScript, Vite, PDF.js, Socket.io |
| Auth | Clerk (Google + Microsoft + Yahoo OAuth) |
| Backend | NestJS 11, TypeScript, Socket.io |
| AI | OpenRouter (Gemini 2.5 Flash default — swappable) |
| PDF processing | PyMuPDF (fitz), PaddleOCR, OpenCV |
| BOM export | openpyxl |
| Database | PostgreSQL + Prisma ORM |
| Reverse proxy | Nginx + Certbot (Let's Encrypt) |

---

## Monorepo structure

```
/
├── apps/
│   ├── api/                  NestJS backend
│   │   ├── src/
│   │   │   ├── agent/        ReAct agent loop + prompts
│   │   │   ├── auth/         Clerk JWT guard
│   │   │   ├── chat/         HTTP controller + service + gateway
│   │   │   ├── llm/          OpenRouter client
│   │   │   ├── mcp-clients/  HTTP clients to Python services
│   │   │   └── prisma/       Database service
│   │   └── prisma/
│   │       └── schema.prisma
│   └── web/                  React + Vite frontend
│       ├── public/
│       │   ├── index.html    Landing page (standalone)
│       │   └── samples/      Sample PDFs for demo
│       └── src/
│           ├── api/          HTTP + WebSocket client
│           ├── components/   UI components
│           ├── hooks/        useSocket, useDrawing, usePdf
│           └── pages/        SignInPage
├── services/
│   ├── pdf-engine/           Python :8001 — PDF ops + annotation
│   ├── steel-db/             Python :8002 — Section library
│   └── bom-export/           Python :8003 — Excel generation
└── scripts/
    └── gen-og.mjs            OG image generator (run once)
```

---

## Getting started

### Prerequisites

- Node.js 20+, pnpm 9+
- Python 3.12+
- PostgreSQL 15+
- An [OpenRouter](https://openrouter.ai) API key
- A [Clerk](https://clerk.com) application

### 1. Clone and install

```bash
git clone https://github.com/FelixMatrixar/QuantixAI.git
cd QuantixAI
pnpm install
```

### 2. Configure environment

```bash
cp apps/api/.env.example apps/api/.env
cp apps/web/.env.example apps/web/.env
```

Edit both files — see comments inside for what each variable does.

### 3. Set up the database

```bash
cd apps/api
npx prisma db push        # create tables
npx prisma generate       # generate client
```

### 4. Start Python services

```bash
# In separate terminals:
cd services/pdf-engine  && pip install -r requirements.txt && uvicorn main:app --port 8001
cd services/steel-db    && pip install -r requirements.txt && uvicorn main:app --port 8002
cd services/bom-export  && pip install -r requirements.txt && uvicorn main:app --port 8003
```

### 5. Start the API and frontend

```bash
pnpm dev:api     # NestJS on :3000
pnpm dev:web     # Vite on :5173
```

Open [http://localhost:5173](http://localhost:5173).

---

## Environment variables

### `apps/api/.env`

See [`apps/api/.env.example`](apps/api/.env.example) for the full annotated reference.

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | ✓ | PostgreSQL connection string |
| `OPENROUTER_API_KEY` | ✓ | OpenRouter API key |
| `OPENROUTER_MODEL` | ✓ | Model slug (e.g. `google/gemini-2.5-flash`) |
| `CLERK_SECRET_KEY` | ✓ | Clerk secret key (server-side JWT verification) |
| `PYTHON_PDF_ENGINE_URL` | ✓ | PDF Engine base URL |
| `PYTHON_STEEL_DB_URL` | ✓ | Steel DB base URL |
| `PYTHON_BOM_EXPORT_URL` | ✓ | BOM Export base URL |
| `UPLOAD_DIR` | ✓ | Directory for uploaded PDFs |
| `UPLOAD_MAX_SIZE_MB` | — | Max upload size (default: 50) |
| `UPLOAD_MAX_PAGES` | — | Max pages per PDF (default: 10) |
| `AGENT_MAX_ITERATIONS` | — | Agent loop cap (default: 40) |

### `apps/web/.env`

| Variable | Required | Description |
|----------|----------|-------------|
| `VITE_CLERK_PUBLISHABLE_KEY` | ✓ | Clerk publishable key (frontend) |
| `VITE_API_URL` | — | API base URL (empty in dev — Vite proxies it) |

---

## Usage limits (free tier)

| Limit | Value |
|-------|-------|
| Conversations per account | 2 |
| Messages per account | 10 |
| Max PDF size | 50 MB |
| Max pages per PDF | 10 |

These are enforced server-side. Adjust in `apps/api/src/chat/chat.controller.ts`.

---

## Deployment

The production setup runs frontend on [Quantix.online](https://Quantix.online) (Nginx static) and the API + Python services on a VPS behind Nginx + Let's Encrypt.

```
Quantix.online      →  Nginx → /opt/fe/apps/web/dist/   (static)
api.Quantix.online  →  Nginx → localhost:3000            (NestJS)
                         ↓
                  localhost:8001/8002/8003             (Python)
```

### Deploy API changes

```bash
# From local machine — rsync changed files
rsync -avz apps/api/src/ root@YOUR_VPS:/opt/fe/apps/api/src/

# On VPS
cd /opt/fe/apps/api && pnpm build && pm2 restart api
```

### Deploy frontend changes

```bash
# From local machine
pnpm --filter web build
rsync -avz apps/web/dist/ root@YOUR_VPS:/opt/fe/apps/web/dist/
```

### Schema changes

```bash
# On VPS — after rsyncing schema.prisma
cd /opt/fe/apps/api && npx prisma db push
```

---

## PDF annotation pipeline

```
PDF upload
  └─ Saved as orig_{id}.pdf  (original, never modified)
  └─ Copied to work_{id}.pdf  (working copy for annotations)

Per-page annotation
  └─ Agent snaps to vector lines, writes marks + labels
  └─ Checkpoint saved as checkpoints_{id}/page_{N}.pdf

Export
  └─ Annotated PDF  →  work_{id}.pdf (GET /pdf)
  └─ BOM Excel      →  collectBomItems() parses all annotate_member results
```

Labels follow the format `MARK - LENGTHm` (e.g. `SB-01 - 4.381m`). The BOM parser reads this directly — no structured data store needed.

---

## WebSocket events

| Event | Direction | Payload |
|-------|-----------|---------|
| `agent:thinking` | server → client | — |
| `agent:token` | server → client | `string` |
| `agent:tool_call` | server → client | `{tool, args, index}` |
| `agent:tool_done` | server → client | `{tool, result, error, durationMs, index}` |
| `agent:message_done` | server → client | `{message, hasDownloads}` |
| `pdf:updated` | server → client | — |
| `page:checkpoint` | server → client | `{pageNum, memberCount}` |

---

## Contributing

1. Fork the repo
2. Create a feature branch: `git checkout -b feat/your-feature`
3. Make changes, run `pnpm test:api`
4. Open a pull request

---

## License

MIT
