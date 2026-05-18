# QUANTIX AI Agent — Implementation Plan

**Stack:** OpenRouter · ReAct Agent Loop · Chat Interface · PDF Drawing Canvas · PyMuPDF · NestJS · PostgreSQL

---

## UI Reference — `UI.html` is the Single Source of Truth

`UI.html` is the definitive, fully working prototype for every visible interaction. No team should design their own layout — all components plug into the contracts defined below.

### Design Tokens (all new code must use these — no hardcoded colours)

```css
--bg        #0a0c11
--surface   #10131a
--surface2  #161b26
--surface3  #1e2535
--border    #232a38
--border2   #2e3a50
--text      #e2e8f8
--text2     #8896b0
--text3     #4a5670
--blue      #4f8eff
--blue2     #2d6fff
--purple    #9b6dff
--purple2   #7c4fff
--green     #34d399
--amber     #fbbf24
--red       #f87171
--grd       linear-gradient(135deg, #4f8eff, #9b6dff)
--grd2      linear-gradient(135deg, #2d6fff, #7c4fff)
--shadow    0 8px 32px rgba(0,0,0,0.5)
--shadow2   0 2px 8px rgba(0,0,0,0.4)
--font      'Syne', sans-serif
--mono      'Space Mono', monospace
```

### Annotation CSS Classes (AI output must use these exact names — do not rename)

```css
.ann-bar-h      /* horizontal member highlight bar — green, height 6px */
.ann-bar-v      /* vertical member highlight bar — green, width 6px */
.ann-label-h    /* label beside horizontal bar */
.ann-label-v    /* rotated label beside vertical bar (rotate -90deg) */
.ann-dim        /* dimension string (length in metres) — mono 6.5px */
.ann-callout    /* blue callout box around mark codes (SB1, LB15, etc.) */
```

### REST API Contracts

| Endpoint | Purpose |
|---|---|
| `GET  /chat/conversations` | Sidebar list |
| `POST /chat/conversations` `{ pdf_type?: "vector" \| "raster" }` | + New button; pdf_type defaults to "vector" if omitted |
| `PATCH /chat/conversations/:id` `{ title }` | Inline title edit |
| `DELETE /chat/conversations/:id` | × delete with collapse animation |
| `GET  /chat/conversations/:id` | Load full message thread |
| `POST /chat/conversations/:id/messages` `{ content, drawingBbox }` | Send message |
| `POST /chat/conversations/:id/upload` multipart | PDF upload — bound to a specific conversation; disables chat input while in flight |
| `GET  /chat/conversations/:id/pdf` | Serve PDF `Content-Disposition: inline` → blob URL into PDF.js |
| `GET  /chat/conversations/:id/bom` | BOM Excel download |
| `GET  /chat/conversations/:id/pdf/page/:num` | Per-page annotated PDF (after checkpoint) |

### WebSocket Event → UI Map (socket.io)

```
agent:thinking
  → append .thinking (3 bouncing dots)

agent:tool_call  { tool, args }
  → append .tool-card.running with shimmer

agent:tool_done  { tool, result, durationMs, error }
  → update last .tool-card.running → .done with summary + duration

agent:token  { text }
  → create .msg-agent-bubble if absent; append text before .streaming-cursor

agent:message_done  { hasDownloads }
  → remove .streaming-cursor
  → if hasDownloads=true append .dl-buttons (Annotated PDF + BOM Excel)

pdf:updated  { pageNum }
  → trigger PDF.js re-render of page N; refresh annotation overlay layer

page:checkpoint  { pageNum, memberCount }
  → .thumb-status[data-page=N]: partial → done (.done class, badge-pop animation)
  → show .thumb-dl link for that page
  → .thumb-annotate-btn → "✓ done" (.done class)
```

### WebSocket Room Scoping

Every socket connection is scoped to a single conversation using socket.io rooms. On the client, immediately after opening the socket connection or switching to a conversation, emit `conversation:join  { conversationId }`. On the server (`ChatGateway`), handle this event with `socket.join(conversationId)`. All subsequent server events (`agent:thinking`, `agent:tool_call`, etc.) are emitted to `this.server.to(conversationId).emit(...)`, not broadcast globally. When the user navigates away from a conversation, emit `conversation:leave  { conversationId }` so the socket leaves the room.

### Component → API/Event Wiring Summary

| Component | Drives |
|---|---|
| `ConversationList` | `GET /conversations`, `POST /conversations`, `DELETE /conversations/:id` |
| `.conv-title` (header, inline edit) | `PATCH /conversations/:id` |
| `PDFCanvasPanel` | PDF.js render from blob URL; `useDrawing` hook canvas overlay |
| `PageThumbnailStrip` | `page:checkpoint`, `pdf:updated` events; `.thumb-dl` → `GET /pdf/page/:num` |
| `ChatPanel` (messages) | WebSocket events: `agent:thinking / tool_call / tool_done / token / message_done` |
| `ToolCallCard` | `agent:tool_call` (append running) → `agent:tool_done` (update) |
| `ChatInput` | `POST /messages`; `POST /conversations/:id/upload`; disabled while uploading OR agent thinking |

### UI Gap Analysis — What Is Missing vs What Exists

| Feature | Status |
|---|---|
| Conversation list CRUD | ✅ Fully designed in UI.html — needs API hookup |
| PDF canvas + toolbar + drawing modes | ✅ Fully designed — needs PDF.js replacing fake `.drw` HTML |
| Chat bubbles, tool cards, streaming cursor | ✅ Fully designed — needs WebSocket |
| Page thumbnail filmstrip + status dots | ✅ Fully designed — needs checkpoint events |
| Download buttons (Annotated PDF + BOM) | ✅ Designed — needs API endpoints |
| Upload disable state during PDF upload | ✅ `.attach-btn` and `chatInput` logic exists — needs wiring |
| Empty state + suggestion chips | ✅ `.empty-state`, `.suggestions`, `.suggestion-chip` CSS and HTML exist — not wired to conditional render |
| Mobile tab bar (Convos / Drawing / Chat) | ✅ `.mobile-tabs` fully implemented in UI.html |
| `inspect_region` result in tool card body | ✅ Spec added — base64 PNG travels in `agent:tool_done` `result.cropped_png_b64`; `ToolCallCard` renders it as `<img>` |
| "Redo page N — confirm?" modal/dialog | ✅ Spec added — handled as a plain agent chat message requiring user to type "confirm"; no modal endpoint needed |
| BOM inline preview table | ✅ Resolved — download button only; no inline `BOMTable` component in chat. The `BOMTable.tsx` file in the project tree is not used and can be removed. |
| Multi-scale region overlay | ⏭ Deferred to v2 — agent describes zones in chat; no canvas overlay in v1 |
| QuotaBadge (header) | ❌ Removed — no per-key quota in OpenRouter-only mode; also removed from UI.html |

### Recommended React Conversion Order

```
Step 1 — Convert UI.html → React components
         Preserve all CSS class names and design tokens exactly
         Components: ConversationList, PDFCanvasPanel,
                     PageThumbnailStrip, ChatPanel, ChatMessage,
                     ToolCallCard, ChatInput

Step 2 — Wire WebSocket (socket.io-client)
         agent:thinking → agent:tool_call → agent:tool_done
         → agent:token → agent:message_done

Step 3 — Wire PDF.js into PDFCanvasPanel
         Replace .drw fake HTML with real PDF.js canvas render
         Keep freeCanvas overlay for useDrawing hook
         Load via blob URL from GET /pdf (Content-Disposition: inline)

Step 4 — Wire REST API
         GET /conversations → ConversationList
         POST /conversations → addConversation
         PATCH /conversations/:id → title edit
         POST /messages → sendMsg
         POST /conversations/:id/upload → attachClick (disable chatInput while in flight)

Step 5 — Wire checkpoint and annotation events
         page:checkpoint → PageThumbnailStrip status update
         pdf:updated → annotation overlay re-render

Step 6 — Add missing components
         inspect_region image inside ToolCallCard body
         Redo-page confirmation modal
```

---

## Dependencies

### NestJS API

```bash
cd apps/api
npm install -g pnpm
pnpm install @nestjs/common @nestjs/core @nestjs/platform-express @nestjs/platform-socket.io @nestjs/websockets @nestjs/config @nestjs/mapped-types
pnpm install @prisma/client prisma
pnpm install openai
pnpm install multer reflect-metadata rxjs dayjs
pnpm install -D @nestjs/cli @nestjs/schematics @types/multer @types/node typescript ts-node
```

### React Frontend

```bash
cd apps/web
pnpm install react react-dom
pnpm install @tanstack/react-query axios socket.io-client
pnpm install pdfjs-dist
pnpm install -D vite @vitejs/plugin-react typescript @types/react @types/react-dom
pnpm install -D @playwright/test
```

### Python Services

```bash
# pdf-engine
pip install fastapi uvicorn pymupdf pdfplumber pillow python-dotenv

# steel-db
pip install fastapi uvicorn rapidfuzz python-dotenv

# bom-export
pip install fastapi uvicorn openpyxl python-dotenv

# testing
pip install pytest pytest-cov httpx
```

---

## Architecture

> **Authentication:** None in this version. The app is a single-user local or internal tool. All API endpoints and WebSocket connections are open. Authentication will be added in a future phase when multi-user access is required.

```
┌──────────────────────────────────────────────────────────────────┐
│                           Browser                                 │
│                                                                    │
│  ┌───────────────────────┐    ┌───────────────────────────────┐  │
│  │      Chat Panel       │    │       PDF Canvas Panel        │  │
│  │                       │    │                               │  │
│  │  Message history      │    │   PDF.js renders the drawing  │  │
│  │  Tool call cards      │    │   Canvas overlay for drawing  │  │
│  │  Streaming tokens     │    │   Page thumbnail strip        │  │
│  │  Download buttons     │    │   □ rect  ⊕ point  ✏ free    │  │
│  │  Text input           │    │                               │  │
│  └───────────────────────┘    └───────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
                     │ WebSocket (socket.io)
                     ▼
┌──────────────────────────────────────────────────────────────────┐
│                         NestJS API                                │
│                                                                    │
│   ChatController → ChatService → AgentService                     │
│                                                                    │
│   ReAct Loop:  THINK (LLM) → ACT (tool) → OBSERVE → repeat       │
│   LlmService:  OpenRouter (single endpoint, no routing)           │
└──────────────────────────────────────────────────────────────────┘
                     │ HTTP
                     ▼
┌──────────────────────────────────────────────────────────────────┐
│              Python MCP Services                                  │
│   pdf-engine :8001  │  steel-db :8002  │  bom-export :8003       │
└──────────────────────────────────────────────────────────────────┘
```

---

## Project Structure

```
steel-qto-agent/
├── apps/
│   ├── api/
│   │   ├── src/
│   │   │   ├── agent/
│   │   │   │   ├── agent.service.ts        ReAct loop
│   │   │   │   ├── agent.tools.ts          tool executor
│   │   │   │   ├── agent.prompts.ts        system prompt + schemas
│   │   │   │   └── agent.module.ts
│   │   │   ├── chat/
│   │   │   │   ├── chat.controller.ts      REST endpoints
│   │   │   │   ├── chat.service.ts         conversation CRUD + buildHistory
│   │   │   │   ├── chat.gateway.ts         socket.io events
│   │   │   │   └── chat.module.ts
│   │   │   ├── llm/
│   │   │   │   └── llm.service.ts          OpenRouter wrapper
│   │   │   ├── mcp-clients/
│   │   │   │   ├── pdf-engine.client.ts
│   │   │   │   ├── steel-db.client.ts
│   │   │   │   └── bom-export.client.ts
│   │   │   ├── prisma/
│   │   │   ├── jobs/
│   │   │   └── app.module.ts
│   │   └── prisma/schema.prisma
│   └── web/
│       └── src/
│           ├── App.tsx
│           ├── components/
│           │   ├── ChatPanel.tsx
│           │   ├── ChatMessage.tsx
│           │   ├── ToolCallCard.tsx
│           │   ├── ChatInput.tsx
│           │   ├── PDFCanvasPanel.tsx
│           │   ├── PageThumbnailStrip.tsx
│           │   └── ConversationList.tsx
│           ├── hooks/
│           │   ├── useChat.ts
│           │   └── useDrawing.ts
│           └── lib/api.ts
├── services/
│   ├── pdf-engine/
│   │   ├── main.py
│   │   └── tests/
│   │       ├── fixtures/          PDF test fixtures + ground truth JSON
│   │       └── test_*.py
│   ├── steel-db/
│   │   ├── main.py
│   │   ├── seed_db.py
│   │   └── tests/
│   └── bom-export/
│       ├── main.py
│       └── tests/
├── docker-compose.yml
└── .env.example
```

### `.env.example` contents

```bash
# LLM — OpenRouter
OPENROUTER_API_KEY=
OPENROUTER_MODEL=google/gemini-2.5-flash-lite

# Database
DATABASE_URL=postgresql://user:pass@localhost:5432/quantix

# Python MCP services
PYTHON_PDF_ENGINE_URL=http://localhost:8001
PYTHON_STEEL_DB_URL=http://localhost:8002
PYTHON_BOM_EXPORT_URL=http://localhost:8003

# Upload limits
UPLOAD_MAX_SIZE_MB=50
UPLOAD_MAX_PAGES=10

# File storage — must match the Docker volume mount path
UPLOAD_DIR=uploads

# Agent safety
AGENT_MAX_ITERATIONS=20
```

Copy to `.env` and fill in `OPENROUTER_API_KEY`. All other defaults are production-ready for local development.

---

## Test Infrastructure

Every phase follows TDD: write a failing test first, implement until it passes, then refactor.

**Three layers:**
- **Unit** — pure functions and parsers tested in isolation (Jest / pytest)
- **Integration** — tool calls against real fixture PDFs without live LLM calls
- **E2E** — full browser flows against the running stack (Playwright)

**LLM mocking:** all agent tests mock `LlmService.call()` at the boundary. No test makes a real API call.

**Fixture PDFs** committed under `services/pdf-engine/tests/fixtures/`. Each has a ground truth JSON:

```
fixtures/
  clean_cad.pdf              Vector PDF, 1:100 scale, known member geometry
  clean_cad.ground_truth.json
  raster_scan.pdf            Scanned drawing, no vector data
  multi_scale.pdf            Plan 1:100 + detail 1:20 on same sheet
  nts_detail.pdf             Contains NTS (Not to Scale) callout
  polyline_beam.pdf          One beam exported as 6 connected segments
  schedule_page.pdf          Schedule table mapping SB1→UB 203x133x25 etc.
  hidden_member.pdf          Dashed-line hidden member
  custom_profile.pdf         Schedule with non-standard section name
  truss_drawing.pdf          TRUSS-1A label with truss schedule
  no_scale_text.pdf          No scale readable from text
  imperial.pdf               Scale written as 1/4"=1'-0"
  job_ref_in_text.pdf        Contains "01:2024" that must not match as a scale
  column_with_border.pdf     Column cross-section with thick border — border must not outscore the centreline
  dense_schedule.pdf         Schedule page with 200+ rows — line count must not be capped
  scale_bar.pdf              Drawing with a graphical scale bar instead of text — scalebar method must be detected
  rotated_text.pdf           Schedule with rotated column headers — context must still be correct
```

### Fixture PDF Generation

No real structural drawings are available. All fixtures are generated synthetically by `services/pdf-engine/tests/generate_fixtures.py` using PyMuPDF. Run this script once before running any tests. CI must also run it before the pytest step.

```bash
# Generate all fixture PDFs and ground truth JSON
python services/pdf-engine/tests/generate_fixtures.py

# Then run tests
pytest services/ -v
```

Key generation rules per fixture:

**`clean_cad.pdf`** — 3 pages, A1 size (2384 × 1684 pt). Page 0: one horizontal beam as a vector line from x=100 to x=460 at y=330 (360 pt = 5.000 m at 1:100). Scale text "1:100" in the bottom-right quadrant (title block region). Mark code "SB1" text label near the beam midpoint.

**`schedule_page.pdf`** — 1 page, A3 size. Typeset table with headers: Mark | Profile | Length | Qty. Rows include `SB1 | UB 203x133x25 | 5000mm | 4`. At least one complete row per fixture test that references it.

**`dense_schedule.pdf`** — Same as `schedule_page.pdf` but with 200+ rows to test that line count is not capped.

**`raster_scan.pdf`** — 1 page, embeds a rasterized JPEG with no vector path data. `snap_vector_in_bbox` must return null for this file.

**`multi_scale.pdf`** — 1 page. Main plan area covers the full page with scale text "1:100". A detail box in the bottom-right quadrant has its own scale text "1:20".

**`polyline_beam.pdf`** — 1 page. A beam from x=50 to x=550 (500 pt total) drawn as 6 consecutive short vector segments at the same y coordinate, not one long line.

**`hidden_member.pdf`** — 1 page. One dashed-line path (PDF dash array set) representing a hidden member.

**`nts_detail.pdf`** — 1 page. Contains the text "NTS" or "NOT TO SCALE" near a detail region.

**`no_scale_text.pdf`** — 1 page with no scale text anywhere. `get_drawing_scale` must return `needs_vision: true`.

**`imperial.pdf`** — 1 page with scale written as `1/4"=1'-0"`. Parser must convert to metric ratio.

**`job_ref_in_text.pdf`** — 1 page containing the text "01:2024" in the title block. Scale detection must not match this as scale "1:2024".

**`column_with_border.pdf`** — 1 page. Column cross-section with a thick border rectangle. The border stroke width must be greater than the centreline width, and `snap_vector_in_bbox` must prefer the longer centreline over the border.

**`scale_bar.pdf`** — 1 page with a graphical scale bar (a horizontal line with tick marks and a length label) but no textual scale ratio. `detect_scales_on_page` must return `method: "scalebar"`.

**`rotated_text.pdf`** — 1 page. Schedule table with column headers rotated 90°. `find_text` must still return correct context for hits.

**`custom_profile.pdf`** — 1 page. Schedule with a section designation `CUSTOM-SECTION-XYZ` not present in the steel database.

**`truss_drawing.pdf`** — 1 page. Member labelled `TRUSS-1A` with a reference to a truss schedule.

Each fixture has a corresponding `.ground_truth.json` documenting the expected responses for the key tool calls on that file (e.g. `{ "scale_ratio": 0.01, "method": "text" }` for `clean_cad.pdf`).

---

## Phase 1 — Database Schema

### What this phase is

This phase sets up the database tables that store everything the application needs to persist: conversations, messages, LLM quota usage, and call logs. Without this, nothing can be saved between browser sessions.

A **Conversation** is a single working session — one PDF, one chat thread. It holds a reference to the uploaded PDF file path and a list of all messages exchanged with the agent.

A **Message** is one turn in the conversation — either a user message or an agent response. Agent messages also store the tool calls made during that turn (which tools were called, with what arguments, and what they returned). This is what lets the agent remember what it already did when the user sends a follow-up message.

**LlmCallLog** is a full audit trail of every LLM call — provider, model, success or failure, duration. Useful for debugging and understanding agent behaviour.

### User Flow

1. User opens the app for the first time — no conversations exist, list is empty
2. User clicks **+ New** — a `Conversation` row is created in the database
3. User uploads a PDF — the conversation row is updated with the file path, and the conversation **title is automatically set to the PDF filename** (without extension, spaces replacing underscores, e.g. `Level_3_Framing.pdf` → `Level 3 Framing`). The user can rename it at any time via the inline title edit.
4. User sends a message — a `Message` row with `role: USER` is created
5. Agent responds — a `Message` row with `role: ASSISTANT` is created, containing all tool call records from that turn
6. User closes the browser and comes back later — conversation list loads from the database, clicking a conversation restores the full message thread

### Implementation

```prisma
model Conversation {
  id              String    @id @default(cuid())
  title           String?
  pdfPath         String?
  workingPdfPath  String?   // on-disk working copy path (uploads/work_{id}.pdf); set after upload; survives restarts
  filename        String?
  pdfType         String    @default("vector")  // "vector" | "raster" — set at upload time from UI toggle; drives agent pipeline routing
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt
  messages        Message[]
  llmCallLogs     LlmCallLog[]
}

model Message {
  id             String      @id @default(cuid())
  conversationId String
  role           MessageRole
  content        String
  toolCalls      Json?
  drawingBbox    Json?
  llmTier        String?
  createdAt      DateTime    @default(now())
  conversation   Conversation @relation(fields: [conversationId], references: [id], onDelete: Cascade)
  @@index([conversationId])
}

enum MessageRole { USER  ASSISTANT }

model LlmCallLog {
  id             String        @id @default(cuid())
  conversationId String?
  conversation   Conversation? @relation(fields: [conversationId], references: [id], onDelete: SetNull)
  tier           String        @default("openrouter")
  model          String
  success        Boolean
  errorCode      String?
  durationMs     Int
  createdAt      DateTime      @default(now())
  @@index([conversationId])
}
```

### Tests

```typescript
// apps/api/src/chat/__tests__/chat.service.test.ts

test('createConversation returns id with null pdfPath', async () => {
  const conv = await service.createConversation()
  expect(conv.id).toBeDefined()
  expect(conv.pdfPath).toBeNull()
})

test('saveUserMessage persists content and role', async () => {
  const conv = await service.createConversation()
  const msg  = await service.saveUserMessage(conv.id, 'Annotate page 1')
  expect(msg.role).toBe('USER')
  expect(msg.content).toBe('Annotate page 1')
})

test('saveAssistantMessage persists toolCalls as JSON', async () => {
  const conv = await service.createConversation()
  const tc   = [{ tool: 'get_page_count', args: {}, result: { page_count: 3 }, durationMs: 50 }]
  const msg  = await service.saveAssistantMessage(conv.id, 'Found 3 pages.', tc, 'openrouter')
  expect(msg.toolCalls).toEqual(tc)
  expect(msg.llmTier).toBe('openrouter')
})

test('deleteConversation cascades to messages', async () => {
  const conv = await service.createConversation()
  await service.saveUserMessage(conv.id, 'test')
  await service.deleteConversation(conv.id)
  const msgs = await prisma.message.findMany({ where: { conversationId: conv.id } })
  expect(msgs).toHaveLength(0)
})

test('getConversation throws NotFoundException for unknown id', async () => {
  await expect(service.getConversation('nonexistent')).rejects.toThrow(NotFoundException)
})

test('setPdfPath updates pdfPath and filename', async () => {
  const conv    = await service.createConversation()
  const updated = await service.setPdfPath(conv.id, '/tmp/test.pdf', 'test.pdf')
  expect(updated.pdfPath).toBe('/tmp/test.pdf')
  expect(updated.filename).toBe('test.pdf')
})

test('setPdfPath sets title from filename without extension', async () => {
  const conv    = await service.createConversation()
  const updated = await service.setPdfPath(conv.id, '/tmp/Level_3_Framing.pdf', 'Level_3_Framing.pdf')
  expect(updated.title).toBe('Level 3 Framing')
})

test('setWorkingPdfPath updates workingPdfPath', async () => {
  const conv    = await service.createConversation()
  const updated = await service.setWorkingPdfPath(conv.id, '/tmp/work_test.pdf')
  expect(updated.workingPdfPath).toBe('/tmp/work_test.pdf')
})
```

---

## Phase 2 — ReAct Agent Loop

### What this phase is

This phase implements the intelligence engine of the entire system. The **ReAct loop** (Reason + Act) is the pattern where the LLM thinks about what to do, calls a tool, reads the result, thinks again, and repeats until it has a complete answer.

Without this, there is no agent — just a chatbot. With this, the LLM can autonomously decide to first count the pages, then detect the scale, then rasterize the drawing, then identify members visually, then measure each one, then annotate them, all in sequence without the user having to orchestrate each step.

The loop works by having the LLM output structured tool call tags in its response: `<tool_call>{"tool": "get_page_count", "args": {...}}</tool_call>`. The loop parses these tags, executes the tools, and feeds results back as `<observation>` blocks. When the LLM produces a response with no tool call tags, the loop exits and that text is the final answer sent to the user.

**`<tool_call>` / `<observation>` format contract:**
- Extraction regex: `/<tool_call>([\s\S]*?)<\/tool_call>/g` — captures everything between the tags as a raw string, then passes it to `stripFencesAndParse`.
- The JSON inside `<tool_call>` must never contain the literal string `</tool_call>`. In practice this cannot occur because the tag name is not a valid JSON key or string value; no escaping is needed.
- `<observation>` sent back to the LLM: `<observation tool="{toolName}">{jsonString}</observation>`. `{jsonString}` is the result of `safeObservation()` — plain JSON, no binary fields. The `tool` attribute is informational only; the LLM does not parse it structurally.
- If `stripFencesAndParse` throws (malformed JSON), the tool call is skipped and the loop continues with a `warn` log. The LLM receives no observation for that call.

Key safeguards built into the loop:
- **`stripFencesAndParse`** — LLMs often wrap JSON in markdown fences even when told not to. This strips them before parsing so a stray ` ```json ``` ` does not crash the loop.
- **`safeObservation`** — removes large binary fields (images, Excel files) from tool results before feeding them back as text observations. Keeps context window usage under control.
- **`MAX_ITERATIONS` guard** — prevents infinite loops when the LLM keeps calling tools without converging. Emits a warning to the user and stops gracefully.
- **Vision tool injection** — when a tool returns an image (rasterized page, cropped region), the image is injected directly into the LLM conversation as an OpenRouter vision message (base64 image in the `content` array) rather than as a base64 string in the observation text.
- **Tool call retry** — if a Python service call fails (HTTP error, connection refused, timeout), the loop retries it **once** automatically. If the second attempt also fails, the error is set on the `agent:tool_done` event (`error` field, `result: null`) and the LLM receives an `<observation>` describing the failure. The agent then decides whether to try an alternative approach or tell the user it cannot complete the task. The chat input re-enables when the loop exits.

### User Flow

1. User sends: "How many pages does this drawing have?"
2. Agent thinks → outputs `<tool_call>{"tool":"get_page_count"...}</tool_call>`
3. Loop executes `get_page_count` → gets `{page_count: 5}`
4. Loop feeds back `<observation tool="get_page_count">{page_count: 5}</observation>`
5. Agent thinks → responds "This drawing has 5 pages." (no tool call tag = done)
6. User sends: "Annotate all beams on page 2"
7. Agent makes multiple tool calls across several iterations: scale → rasterize → identify → snap → annotate × N → checkpoint
8. At each step the user sees tool call cards appearing in the chat in real time

### Tests

```typescript
// apps/api/src/agent/__tests__/agent.service.test.ts

test('single tool call resolves in two LLM iterations', async () => {
  mockLlm.call
    .mockResolvedValueOnce({ text: '<tool_call>{"tool":"get_page_count","args":{"pdf_path":"x.pdf"}}</tool_call>' })
    .mockResolvedValueOnce({ text: 'The PDF has 3 pages.' })
  mockTools.execute.mockResolvedValue({ tool: 'get_page_count', args: {}, result: { page_count: 3 }, durationMs: 10 })

  const result = await agent.run({ ...opts, userMessage: 'How many pages?' })
  expect(result.assistantMessage).toBe('The PDF has 3 pages.')
  expect(mockLlm.call).toHaveBeenCalledTimes(2)
})

test('stripFencesAndParse handles markdown-wrapped JSON', () => {
  const raw = '```json\n{"tool":"get_page_count","args":{}}\n```'
  expect(stripFencesAndParse(raw)).toEqual({ tool: 'get_page_count', args: {} })
})

test('malformed JSON in tool call is skipped and loop continues', async () => {
  mockLlm.call
    .mockResolvedValueOnce({ text: '<tool_call>NOT JSON AT ALL</tool_call>' })
    .mockResolvedValueOnce({ text: 'Something went wrong.' })
  const result = await agent.run({ ...opts, userMessage: 'test' })
  expect(mockTools.execute).not.toHaveBeenCalled()
  expect(result.assistantMessage).toBeTruthy()
})

test('MAX_ITERATIONS guard emits warning and stops', async () => {
  mockLlm.call.mockResolvedValue({
    text: '<tool_call>{"tool":"get_page_count","args":{}}</tool_call>'
  })
  mockTools.execute.mockResolvedValue({ tool: 'get_page_count', args: {}, result: {}, durationMs: 1 })
  const tokens: string[] = []
  await agent.run({ ...opts, userMessage: 'test', onToken: t => tokens.push(t) })
  expect(tokens.join('')).toContain('maximum iterations')
})

test('multiple tool calls in one LLM response all executed', async () => {
  mockLlm.call
    .mockResolvedValueOnce({
      text: '<tool_call>{"tool":"get_page_count","args":{}}</tool_call>\n<tool_call>{"tool":"get_drawing_scale","args":{"page_num":0}}</tool_call>'
    })
    .mockResolvedValueOnce({ text: 'Got both.' })
  mockTools.execute.mockResolvedValue({ tool: 'any', args: {}, result: {}, durationMs: 5 })
  await agent.run({ ...opts, userMessage: 'test' })
  expect(mockTools.execute).toHaveBeenCalledTimes(2)
})

test('scale_unknown in observation instructs agent to ask user', () => {
  const obs = safeObservation({ scale_unknown: true, message: 'Scale is unknown.' })
  expect(obs).toContain('SCALE_UNKNOWN')
  expect(obs).toContain('Ask the user')
})

test('needs_vision in observation instructs agent to call detect_scales_on_page', () => {
  const obs = safeObservation({ needs_vision: true, method: 'not_found', message: 'Not found.' })
  expect(obs).toContain('SCALE_NOT_FOUND_IN_TEXT')
  expect(obs).toContain('detect_scales_on_page')
})

test('drawing bbox context injected into user message text', async () => {
  mockLlm.call.mockResolvedValue({ text: 'Done.' })
  await agent.run({
    ...opts,
    userMessage: 'What is this?',
    drawingBbox: { x0: 100, y0: 200, x1: 300, y1: 250, page: 0 }
  })
  const messages = mockLlm.call.mock.calls[0][0]
  const userText = messages.find((m: any) => m.role === 'user')?.content
  expect(userText).toContain('inspect_region')
  expect(userText).toContain('page 1')
})
// drawingBbox injection format — AgentService prepends this to the user message text:
// "[Region selected on page {page+1}: x0={x0} y0={y0} x1={x1} y1={y1} (PDF points).
//  Consider calling inspect_region with bbox_pts=[{x0},{y0},{x1},{y1}] on page_num={page}.]"
```

### System Prompt Draft (`agent.prompts.ts`)

The following 9 behaviors must be encoded in the system prompt. Developers should iterate on phrasing during Phase 2, but every rule below must be present before Phase 4 (Chat Backend) is wired up.

**1 — Tool ordering rule**
> "Always call `snap_vector_in_bbox` before `annotate_member`. Never call `annotate_member` without `x0`/`y0`/`x1`/`y1` obtained from `snap_vector_in_bbox`."

**2 — Coordinate system**
> "All coordinates you provide to tools are in PDF points. The viewport pixel-to-point transform has already been applied to any `drawingBbox` the user provides. Do not perform any coordinate conversion yourself."

**3 — Redo-page confirmation**
> "Before calling `clear_page_annotations` on a page that already has a checkpoint, emit exactly this message and stop: 'Redoing page N will discard the existing checkpoint and reset to the original drawing. Reply confirm to proceed.' Only call `clear_page_annotations` after the user replies confirm or yes."

`AgentService` implements this by checking the **next user message** after the agent emits the confirmation prompt. Detection is case-insensitive and matches the full trimmed message content: `["confirm", "yes", "yes please", "ok", "okay", "proceed", "go ahead"]`. Any other reply is treated as a cancellation — the agent responds that the redo was cancelled and does not call `clear_page_annotations`.

**4 — Scale ambiguity**
> "If `detect_scales_on_page` returns multiple bboxes with different `scale_ratios` and the member midpoint does not fall clearly inside one bbox, tell the user which scales you found and which regions they cover, and ask them which scale applies. Never guess or default silently."

**5 — NTS members**
> "If a member's midpoint falls inside a region with `scale_ratio: null` (NTS), do not call `pts_to_realworld` for geometric measurement. Check the schedule for an explicit length. If none found, annotate with the profile only and leave length blank in the BOM."

**6 — Singapore mark code prefixes**
> "The following prefixes are schedule mark codes, not profile designations: SB (secondary beam), MB (main beam), LB (landing beam), KB (kerb beam), SC (secondary column), KC (king column), BR (bracing), TRUSS. When you see these, resolve them via `find_text` against the schedule before annotating."

**7 — TRUSS members**
> "Annotate a TRUSS member as a single span using the overall chord length. Set the BOM notes field to 'Refer to truss schedule'. Do not attempt to decompose the truss into individual members."

**8 — Automatic checkpoint**
> "After completing annotation of all members on a page — when the annotation task is done and you are about to write your final message — call `save_page_checkpoint` automatically. Do not wait for the user to ask. This only applies when the user's intent was to annotate (message contains 'annotate', 'mark up', 'label', 'process page', etc.). Pure query or inspect tasks do not trigger a checkpoint."

**9 — Schedule scan before first annotation**
> "Before annotating the first page of any drawing set, call `rasterize_page` on every page and identify schedule pages visually. Call `read_page_text` on schedule pages only and build a mark→profile map. Cache this map for the duration of the conversation — do not re-scan on subsequent pages."

**10 — PDF type routing (injected at runtime)**
`AgentService` appends a single context line to the system prompt at the start of every agent run, derived from `Conversation.pdfType`:
```
PDF_TYPE: vector
```
or
```
PDF_TYPE: raster
```
The agent must check this line before starting any annotation task:
- `PDF_TYPE: vector` → use the Phase 14 vector workflow (find_members_by_pattern → get_all_lines → annotate_member per mark)
- `PDF_TYPE: raster` → use the Phase 16 raster workflow (get_drawing_scale → annotate_raster_page in one call)
Never call both pipelines on the same page. Never auto-detect — trust the injected type.

---

## Phase 3 — LLM Service (OpenRouter)

### What this phase is

All LLM calls go directly through **OpenRouter**. There is no tier routing, no quota tracking, no key rotation. `LlmService` is a thin wrapper around the OpenRouter chat completions API. It reads `OPENROUTER_API_KEY` and `OPENROUTER_MODEL` from env at startup and throws immediately if either is missing.

Every call is logged to the `LlmCallLog` table (tier always `"openrouter"`, keyIndex always `null`) for debugging purposes. The `ApiKeyQuota` table and all quota-related services (`QuotaService`, `KeyPoolService`) are **not used** and should not be created.

The `QuotaBadge` component in the header is also removed — there is no per-key quota to display. The `GET /chat/quota` endpoint is not needed.

**OpenRouter failure behaviour** — if OpenRouter returns an error (rate limit, invalid key, network timeout), `LlmService.call()` throws. The ReAct loop catches this, stops immediately, and exits without emitting any further socket events. The streaming cursor disappears and the chat input re-enables. The error is logged to the console and to `LlmCallLog`.

### User Flow

Transparent to the user. All calls go to the same model at all times.

### Tests

```typescript
// apps/api/src/llm/__tests__/llm.service.test.ts

test('throws on startup when OPENROUTER_API_KEY is missing', () => {
  delete process.env.OPENROUTER_API_KEY
  process.env.OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite'
  expect(() => new LlmService(config)).toThrow(/OPENROUTER_API_KEY/)
})

test('throws on startup when OPENROUTER_MODEL is missing', () => {
  process.env.OPENROUTER_API_KEY = 'test-key'
  delete process.env.OPENROUTER_MODEL
  expect(() => new LlmService(config)).toThrow(/OPENROUTER_MODEL/)
})

test('sends correct model in request body', async () => {
  process.env.OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite'
  process.env.OPENROUTER_API_KEY = 'test-key'
  const call = await service.buildRequest('Hello')
  expect(call.model).toBe('google/gemini-2.5-flash-lite')
})

test('throws and logs when OpenRouter returns 429', async () => {
  mockFetch.mockResolvedValueOnce({ ok: false, status: 429, json: async () => ({ error: 'rate limited' }) })
  await expect(service.call([{ role: 'user', content: 'test' }])).rejects.toThrow()
})

test('streams tokens via onToken callback', async () => {
  mockFetch.mockResolvedValueOnce(makeSseStream(['Hello', ' world', '!']))
  const tokens: string[] = []
  await service.call([{ role: 'user', content: 'hi' }], { onToken: t => tokens.push(t) })
  expect(tokens).toEqual(['Hello', ' world', '!'])
})
```

### Vision Input Contract

`LlmService.call()` accepts an optional `images` parameter for multi-modal turns:

```typescript
interface LlmMessage {
  role: 'user' | 'assistant'
  text: string
  images?: string[]   // base64-encoded PNG strings; rendered as inline image content blocks
}

// OpenRouter request shape for a vision turn:
{
  role: 'user',
  content: [
    { type: 'text', text: '...' },
    { type: 'image_url', image_url: { url: 'data:image/png;base64,...' } },
    // one entry per image
  ]
}
```

When `AgentService` executes a tool that returns an image (`rasterize_page`, `inspect_region`), it extracts the base64 PNG from the result and passes it as `images` on the **next** `LlmService.call()` — the observation text sent simultaneously omits the raw base64. This keeps the text context window small while giving the model full visual fidelity.

---

### SSE Streaming Implementation Contract

`LlmService.call()` uses OpenRouter's streaming endpoint:

- Send request body with `"stream": true`
- Read the response as a `ReadableStream`, parsing SSE `data:` lines
- Each `choices[0].delta.content` chunk: call the `onToken(chunk)` callback immediately
- When the stream ends (`data: [DONE]`): resolve with `{ text: fullText }`
- On any stream error: log and throw (identical behaviour to non-streaming failure)
- The `onToken` callback is **optional** — callers that don't need streaming (unit tests) may omit it

`AgentService` passes its own `onToken` through to `LlmService.call()`, which re-emits each chunk as an `agent:token` socket event. This is the **only** place `agent:token` socket emissions occur.

---

## Phase 4 — Chat Backend

### What this phase is

This phase builds the server-side infrastructure that connects the user's browser to the agent. It has two parts: a REST API for actions (create conversation, upload PDF, send message, download files), and a WebSocket gateway for streaming events back to the browser in real time.

The key design decision is that `POST /messages` does not wait for the agent to finish. It saves the user message, fires the agent asynchronously, and immediately returns. The actual agent response arrives through the WebSocket — as a stream of tool call events and text tokens. This means the user sees progress immediately rather than staring at a loading spinner for 30 seconds.

**`buildHistory`** is a critical function inside this phase. When the user sends their second, third, or fourth message, the agent needs context about what it already did. `buildHistory` reconstructs the LLM conversation from the database, and crucially appends compact summaries of previous tool calls to the model turns — so the agent knows "on page 1 I annotated 14 members including SB1→UB 203x133x25" without needing to re-send the full tool result payloads or the rasterized images.

**`buildHistory` return type:**
```typescript
Array<{
  role:    'user' | 'assistant'
  content: string
}>
```
USER messages map directly (`role: 'user'`, `content = message.content`). ASSISTANT messages map to `role: 'assistant'` with `content` being the tool call summary string(s) joined by newline (`\n`), followed by the assistant's final text response. This is the flat-string format expected by the OpenRouter `messages` array for text-only history turns. Vision images are injected inline during the live agent loop — they are never reconstructed from history.

**`buildHistory` summary format** — per successful tool call (failed calls are omitted entirely):

| Tool | Summary format | Example |
|---|---|---|
| `annotate_member` | `"page {N}: annotate_member — {label_text}"` | `"page 1: annotate_member — UB 203x133x25 \| L: 5.00m"` |
| `annotate_raster_page` | `"page {N}: raster annotated — {annotated_count} members, {total_length_m}m total"` | `"page 0: raster annotated — 12 members, 84.5m total"` |
| `save_page_checkpoint` | `"page {N}: checkpoint saved — {member_count} members"` | `"page 1: checkpoint saved — 14 members"` |
| `get_drawing_scale` | `"page {N}: scale detected {scale_text}"` | `"page 1: scale detected 1:100"` |
| `rasterize_page` | `"page {N}: rasterized"` | `"page 2: rasterized"` |
| `get_page_count` | `"page_count: {page_count}"` | `"page_count: 5"` |
| `snap_vector_in_bbox` | `"page {N}: snapped vector, length {length_pts} pts"` | `"page 1: snapped vector, length 360 pts"` |
| all other tools | `"{tool}: ok"` | `"find_text: ok"` |

`{N}` is always 1-based (`page_num + 1`). Failed tool calls (where `error` is set or `result` is null) are skipped entirely — they do not appear in the history summary.

**Upload limits:** `POST /chat/conversations/:id/upload` enforces two hard limits, both configurable via env vars (`UPLOAD_MAX_SIZE_MB`, default `50`; `UPLOAD_MAX_PAGES`, default `10`). If the file exceeds the size limit, the server returns `413 Payload Too Large` before opening the file. If the page count exceeds the limit, the server returns `422 Unprocessable Entity` with a message telling the user to split the drawing set. Both errors are displayed in the chat input area (not as a modal) and the chat input re-enables immediately.

**One PDF per conversation:** Once a PDF has been uploaded to a conversation (`pdfPath` is set), any subsequent upload to the same conversation is rejected with `409 Conflict`. The user must start a new conversation to work with a different PDF.

**HTTP error response shape** — all error responses from `ChatController` use NestJS's standard exception format:

```json
{ "statusCode": 413, "message": "File exceeds maximum upload size of 50 MB" }
{ "statusCode": 422, "message": "Drawing set has 14 pages — please split into sets of 10 or fewer" }
{ "statusCode": 409, "message": "This conversation already has a PDF. Start a new conversation to upload a different drawing." }
{ "statusCode": 404, "message": "Conversation not found" }
{ "statusCode": 404, "message": "No PDF uploaded for this conversation" }
{ "statusCode": 404, "message": "No checkpoint exists for page {N}" }
```

The `message` field is always a user-readable sentence (no internal identifiers). Frontend displays it verbatim in the chat input area error state. The `statusCode` field matches the HTTP status code.

### User Flow

1. User opens app → browser calls `GET /chat/conversations` → sidebar shows conversation list
2. User clicks a conversation → browser calls `GET /chat/conversations/:id` → full message thread loads
3. User sends a message → browser calls `POST /chat/conversations/:id/messages`
4. Server saves the message, fires the agent, returns 202 immediately
5. Browser receives socket events: `agent:thinking` → `agent:tool_call` × N → `agent:token` × N → `agent:message_done`
6. Each annotation the agent writes triggers `pdf:updated` → PDF viewer refreshes
7. Each page checkpoint triggers `page:checkpoint` → thumbnail strip updates
8. User clicks download → `GET /chat/conversations/:id/pdf` or `/bom` or `/pdf/page/:pageNum`

### Tests

```typescript
// apps/api/src/chat/__tests__/chat.service.test.ts

test('buildHistory includes annotate summary with 1-based page number', () => {
  const msgs = [{ role: 'ASSISTANT', content: 'Done.', toolCalls: [{
    tool: 'annotate_member',
    args: { label_text: 'UB 203x133x25 | L: 5.00m', page_num: 0 },
    result: { output_path: '/tmp/test.pdf' }, durationMs: 120, error: undefined
  }]}]
  const history = service.buildHistory(msgs)
  expect(history[0].content).toContain('annotate_member')
  expect(history[0].content).toContain('page 1')
  expect(history[0].content).toContain('UB 203x133x25')
})

test('buildHistory shows checkpoint member count', () => {
  const msgs = [{ role: 'ASSISTANT', content: 'Done.', toolCalls: [{
    tool: 'save_page_checkpoint',
    args: { page_num: 0 },
    result: { page_num: 0, member_count: 14 }, durationMs: 80, error: undefined
  }]}]
  const history = service.buildHistory(msgs)
  expect(history[0].content).toContain('page 1')
  expect(history[0].content).toContain('14 members')
})

test('buildHistory excludes failed tool calls from summary', () => {
  const msgs = [{ role: 'ASSISTANT', content: 'Failed.', toolCalls: [{
    tool: 'annotate_member', args: {}, result: null, durationMs: 50, error: '422'
  }]}]
  const history = service.buildHistory(msgs)
  expect(history[0].content).not.toContain('annotate_member')
})

test('buildHistory passes USER messages through unchanged', () => {
  const msgs = [{ role: 'USER', content: 'Annotate page 1', toolCalls: [] }]
  const history = service.buildHistory(msgs)
  expect(history[0].role).toBe('user')
  expect(history[0].content).toBe('Annotate page 1')
})

test('POST /messages returns 400 when content is empty', async () => {
  const res = await request(app).post(`/chat/conversations/${id}/messages`).send({ content: '' })
  expect(res.status).toBe(400)
})

test('GET /pdf returns 404 when no PDF attached', async () => {
  const conv = await createConversation()
  expect((await request(app).get(`/chat/conversations/${conv.id}/pdf`)).status).toBe(404)
})

test('GET /pdf/page/:num returns 404 when no checkpoint exists', async () => {
  const conv = await createConversation()
  expect((await request(app).get(`/chat/conversations/${conv.id}/pdf/page/0`)).status).toBe(404)
})

test('GET /pdf served with Content-Disposition inline', async () => {
  const conv = await createConversationWithPdf()
  const res  = await request(app).get(`/chat/conversations/${conv.id}/pdf`)
  expect(res.headers['content-disposition']).toMatch(/inline/)
})

test('upload returns 413 when file exceeds UPLOAD_MAX_SIZE_MB', async () => {
  process.env.UPLOAD_MAX_SIZE_MB = '1'
  const conv = await service.createConversation()
  const res  = await request(app)
    .post(`/chat/conversations/${conv.id}/upload`)
    .attach('file', createFakePdf(size: 2 * 1024 * 1024))
  expect(res.status).toBe(413)
})

test('upload returns 422 when page count exceeds UPLOAD_MAX_PAGES', async () => {
  process.env.UPLOAD_MAX_PAGES = '5'
  const conv = await service.createConversation()
  const res  = await request(app)
    .post(`/chat/conversations/${conv.id}/upload`)
    .attach('file', 'fixtures/large_10page.pdf')
  expect(res.status).toBe(422)
  expect(res.body.message).toMatch(/split/i)
})

test('upload returns 409 when conversation already has a PDF', async () => {
  const conv = await createConversationWithPdf()
  const res  = await request(app)
    .post(`/chat/conversations/${conv.id}/upload`)
    .attach('file', 'fixtures/sample.pdf')
  expect(res.status).toBe(409)
})
```

---

## Phase 5 — Drawing Canvas Frontend

### What this phase is

This phase builds the interactive PDF viewer and drawing tools. The user can view the structural drawing at any zoom level, navigate between pages, and draw regions directly on the drawing. Drawing on the drawing is how the user gives the agent spatial context — instead of describing where a member is in words, the user just circles it.

Three drawing modes are supported. **Rectangle** — drag to select a rectangular region, most useful for schedule tables or groups of members. **Point** — single click to select one member. **Freehand** — draw any shape around a complex area.

The critical technical detail: the drawing overlay is a transparent HTML canvas sitting exactly on top of the PDF.js canvas. When the user draws, the mouse coordinates are in canvas pixels. These must be converted to PDF point coordinates before being sent to the agent, because the PDF engine works in PDF points. The conversion uses the PDF.js viewport transform matrix.

**Coordinate system contract (authoritative):** The browser always sends `drawingBbox` in **PDF point coordinates** (after applying the viewport transform). NestJS passes `drawingBbox` through to the agent unchanged — it does not perform any coordinate transformation. The Python pdf-engine receives bbox values in PDF points. No other layer performs a coordinate transform. This means: if the user draws at canvas pixel (288, 144) with a viewport scale of 2×, the bbox field sent in the POST body is `{ x0: 144, y0: 72, … }` (pixels ÷ viewport scale).

The **page thumbnail strip** on the right shows a small preview of every page in the document. Each thumbnail has a status dot (● done, ◐ partial, ○ not started). Clicking a thumbnail navigates to that page. A download button appears under each thumbnail once that page has been checkpointed.

### DrawingBbox Interface

All layers of the application use this shared TypeScript type when passing a selected region:

```typescript
// apps/web/src/types/drawing.ts  (re-exported from shared types package)
export interface DrawingBbox {
  x0: number   // left edge, PDF points
  y0: number   // top edge, PDF points
  x1: number   // right edge, PDF points
  y1: number   // bottom edge, PDF points
  page: number // 0-indexed page number
}
```

`DrawingBbox` is the canonical shape for:
- `useDrawing` hook's `bbox` state field
- The `drawingBbox` field in the POST `/conversations/:id/messages` request body
- The injected context string appended to the user message in `AgentService`
- The `bbox_pts` argument passed to `inspect_region` and `snap_vector_in_bbox` tools

### User Flow

1. User uploads PDF — it renders in the canvas at 100% zoom
2. User zooms in using + / − or the zoom buttons in the toolbar
3. User switches to □ rect mode and drags across a beam
4. A dashed blue rectangle appears on the canvas
5. A badge appears above the chat input: "Region selected · page 1"
6. User types "What is this?" — the bbox travels with the message
7. Agent inspects the region and identifies the member
8. User clicks "clear" to deselect, or switches to another mode
9. User clicks "Annotate page 1 ↗" in the toolbar — message is pre-filled in chat

### Tests

```typescript
// apps/web/src/hooks/__tests__/useDrawing.test.ts

test('rect mode converts pixel coords to PDF points using viewport transform', () => {
  const { result } = renderHook(() => useDrawing(canvasRef))
  act(() => result.current.setMode('rect'))
  simulateRect(canvasRef, { x1: 144, y1: 144, x2: 288, y2: 288 }, mockViewport(scale=2))
  // scale=2 means 1 PDF pt = 2 canvas px, so 144px = 72pt
  expect(result.current.bbox).toEqual({ x0: 72, y0: 72, x1: 144, y1: 144, page: 0 })
})

test('clear resets bbox to null', () => {
  const { result } = renderHook(() => useDrawing(canvasRef))
  act(() => {
    simulateRect(canvasRef, { x1: 50, y1: 50, x2: 200, y2: 200 }, mockViewport(1))
    result.current.clear()
  })
  expect(result.current.bbox).toBeNull()
})

test('point mode creates small bbox centred on click', () => {
  const { result } = renderHook(() => useDrawing(canvasRef))
  act(() => result.current.setMode('point'))
  simulateClick(canvasRef, { x: 200, y: 200 }, mockViewport(1))
  const bbox = result.current.bbox!
  expect(bbox.x1 - bbox.x0).toBeLessThan(30)
  expect(bbox.y1 - bbox.y0).toBeLessThan(30)
})

test('freehand bbox encompasses all drawn points', () => {
  const { result } = renderHook(() => useDrawing(canvasRef))
  act(() => result.current.setMode('freehand'))
  simulateFreehand(canvasRef, [{ x: 50, y: 50 }, { x: 300, y: 100 }, { x: 100, y: 250 }], mockViewport(1))
  expect(result.current.bbox!.x0).toBeLessThanOrEqual(50)
  expect(result.current.bbox!.x1).toBeGreaterThanOrEqual(300)
})

test('switching mode clears previous bbox', () => {
  const { result } = renderHook(() => useDrawing(canvasRef))
  act(() => {
    simulateRect(canvasRef, { x1: 50, y1: 50, x2: 200, y2: 200 }, mockViewport(1))
    result.current.setMode('point')
    result.current.clear()
  })
  expect(result.current.bbox).toBeNull()
})
```

---

## Phase 6 — Chat UI Components

### What this phase is

This phase builds the visual components the user interacts with directly.

> **Cleanup:** Delete `src/components/BOMTable.tsx` if it exists from any prior draft. It is not used — BOM data is delivered as a downloadable Excel file, not as an inline table component.

**ChatPanel** — the scrolling message thread. Shows user messages on the right, agent messages on the left. Auto-scrolls to the bottom as new content arrives.

**ChatMessage** — a single message bubble. User messages are plain text in blue. Agent messages contain tool call cards, streaming text, and optionally download buttons for the annotated PDF and BOM Excel.

**ToolCallCard** — shows each tool the agent called, collapsible. While the tool is running it shows "running…". When done it shows the result summary and duration. Expanding it reveals the full arguments and result JSON. This is what makes the agent's reasoning transparent to the user.

**ChatInput** — the text box at the bottom. Shows a drawing context badge when the user has drawn a region. Greys out while the agent is thinking. Pressing Enter sends (Shift+Enter inserts a newline).

**ConversationList** — the sidebar list of past conversations with creation date and message count. Clicking one loads it. A × button deletes it.

**UploadDialog** — a modal dialog triggered when the user clicks the upload button in ChatInput. Contains:
- A file picker (accepts `.pdf` only)
- A segmented control / radio group for drawing type:
  ```
  Drawing type:  [● CAD / Vector]  [○ Scanned / Raster]
  ```
  Default selection is **CAD / Vector**. This maps to `pdf_type: "vector"` or `pdf_type: "raster"` sent in the `POST /chat/conversations` body.
- An Upload button (disabled until a file is selected)
- The dialog closes on success or on Escape / backdrop click

`pdf_type` is sent when creating the conversation (before the upload), so the backend stores it on the `Conversation` record. The upload itself (`POST /chat/conversations/:id/upload`) does not need to re-send the type.

### User Flow

1. User sees empty chat with suggested prompts to click
2. User types or clicks a suggestion — Enter sends, Shift+Enter adds newline
3. Three animated dots appear immediately (agent thinking)
4. Tool call cards appear one by one — user can click to expand any of them
5. Text streams into the agent bubble token by token
6. When complete, "Annotated PDF" and "BOM Excel" download buttons appear if applicable

### Tests

```typescript
// apps/web/src/components/__tests__/ChatInput.test.tsx

test('send button disabled when textarea is empty', () => {
  render(<ChatInput onSend={jest.fn()} disabled={false} drawingBbox={null} onClearDrawing={jest.fn()} onUpload={jest.fn()} />)
  expect(screen.getByRole('button', { name: /send/i })).toBeDisabled()
})

test('Enter submits message and clears input', async () => {
  const onSend = jest.fn()
  render(<ChatInput onSend={onSend} disabled={false} drawingBbox={null} onClearDrawing={jest.fn()} onUpload={jest.fn()} />)
  await userEvent.type(screen.getByRole('textbox'), 'Annotate page 1{Enter}')
  expect(onSend).toHaveBeenCalledWith('Annotate page 1')
  expect(screen.getByRole('textbox')).toHaveValue('')
})

test('Shift+Enter inserts newline without submitting', async () => {
  const onSend = jest.fn()
  render(<ChatInput onSend={onSend} disabled={false} drawingBbox={null} onClearDrawing={jest.fn()} onUpload={jest.fn()} />)
  await userEvent.type(screen.getByRole('textbox'), 'line 1{Shift>}{Enter}{/Shift}line 2')
  expect(onSend).not.toHaveBeenCalled()
})

test('drawing badge visible when bbox is set', () => {
  const bbox = { x0: 10, y0: 10, x1: 100, y1: 100, page: 0 }
  render(<ChatInput onSend={jest.fn()} disabled={false} drawingBbox={bbox} onClearDrawing={jest.fn()} onUpload={jest.fn()} />)
  expect(screen.getByText(/region selected/i)).toBeInTheDocument()
})

test('input disabled when agent is thinking', () => {
  render(<ChatInput onSend={jest.fn()} disabled={true} drawingBbox={null} onClearDrawing={jest.fn()} onUpload={jest.fn()} />)
  expect(screen.getByRole('textbox')).toBeDisabled()
})

// ToolCallCard

test('shows running indicator when result is null', () => {
  render(<ToolCallCard toolCall={{ tool: 'rasterize_page', args: { page_num: 0 }, result: null, durationMs: 0 }} isLast={true} />)
  expect(screen.getByText(/running/i)).toBeInTheDocument()
})

test('shows duration when result is present', () => {
  render(<ToolCallCard toolCall={{ tool: 'get_page_count', args: {}, result: { page_count: 3 }, durationMs: 145 }} isLast={false} />)
  expect(screen.getByText(/145ms/)).toBeInTheDocument()
})

test('expands to show args and result on click', async () => {
  render(<ToolCallCard toolCall={{ tool: 'get_page_count', args: { pdf_path: '/tmp/x.pdf' }, result: { page_count: 5 }, durationMs: 80 }} isLast={false} />)
  await userEvent.click(screen.getByText(/counting pages/i))
  expect(screen.getByText(/pdf_path/)).toBeInTheDocument()
  expect(screen.getByText(/page_count/)).toBeInTheDocument()
})
```

---

## Phase 7 — inspect_region Tool

### What this phase is

When the user draws a region on the drawing and asks about it, the agent needs to see exactly what is in that region at high resolution. `inspect_region` is the tool that makes this possible.

It takes the bounding box from the user's drawing (in PDF point coordinates), crops exactly that area from the PDF, rasterizes it at 300 DPI, and returns three things: a zoomed-in PNG of the cropped area, a list of all text blocks within that region with their positions, and a list of all vector lines within that region. The agent receives the PNG as a vision input — it can literally see the magnified area — alongside the structured text and geometry data.

Without this tool, the agent would have to find a small member in a full-page rasterization which is much harder and less accurate for nearby labels. With this tool, the agent gets a close-up of exactly what the user is pointing at.

**`inspect_region` PNG transmission chain:** The Python pdf-engine returns `cropped_png_b64` (a base64-encoded PNG string) inside the JSON response body. NestJS receives this in the HTTP response from the pdf-engine client, includes the raw base64 string in the `agent:tool_done` socket event under `result.cropped_png_b64`, and also injects the decoded image bytes as an OpenRouter vision message (base64 image content block) in the next LLM turn. On the frontend, `ToolCallCard` checks `toolCall.result?.cropped_png_b64` and renders it as `<img src={\`data:image/png;base64,${result.cropped_png_b64}\`} />` inside `.tool-card-body`. No separate HTTP endpoint is needed — the image travels through the existing socket event.

### User Flow

1. User draws a rectangle around an unlabelled or confusing member
2. User types "What profile is this?" and sends
3. Agent receives the message with the bbox coordinates
4. Agent calls `inspect_region` with those coordinates
5. Agent receives a high-resolution crop of just that area
6. Agent reads the label text clearly, cross-references the schedule, responds

**`inspect_region` response schema:**

```
{
  cropped_png_b64: string          // base64-encoded PNG of the cropped region at 300 DPI

  text_blocks: Array<{
    text:        string            // raw text content of the block
    x0:          number            // left edge in PDF points
    y0:          number            // top edge in PDF points
    x1:          number            // right edge in PDF points
    y1:          number            // bottom edge in PDF points
    font_size:   number            // approximate font size in points
  }>

  line_segments: Array<{
    x0:          number            // start x in PDF points
    y0:          number            // start y in PDF points
    x1:          number            // end x in PDF points
    y1:          number            // end y in PDF points
    stroke_width: number           // line stroke width in PDF points
  }>
}
```

All coordinates are in PDF points, clipped to the requested bbox. `font_size` is derived from the PDF glyph metrics — it is approximate and may be 0 for rasterized text. `stroke_width` is 0 for hairlines.

### Tests

def test_returns_cropped_png():
    r = client.post("/inspect-region", json={
        "pdf_path": "fixtures/clean_cad.pdf", "page_num": 0,
        "bbox_pts": [100, 200, 400, 300]
    })
    assert "cropped_png_b64" in r.json()
    assert len(r.json()["cropped_png_b64"]) > 100

def test_text_blocks_only_within_bbox():
    r = client.post("/inspect-region", json={
        "pdf_path": "fixtures/schedule_page.pdf", "page_num": 0,
        "bbox_pts": [0, 0, 100, 50]
    })
    for block in r.json()["text_blocks"]:
        assert block["x0"] >= 0 and block["x1"] <= 110
        assert block["y0"] >= 0 and block["y1"] <= 60

def test_line_segments_within_bbox():
    r = client.post("/inspect-region", json={
        "pdf_path": "fixtures/clean_cad.pdf", "page_num": 0,
        "bbox_pts": [100, 300, 500, 400]
    })
    for seg in r.json()["line_segments"]:
        assert not (seg["x0"] > 510 and seg["x1"] > 510)

def test_empty_region_returns_empty_lists():
    r = client.post("/inspect-region", json={
        "pdf_path": "fixtures/clean_cad.pdf", "page_num": 0,
        "bbox_pts": [1, 1, 2, 2]
    })
    assert r.json()["text_blocks"] == []
    assert r.json()["line_segments"] == []

def test_raster_pdf_returns_image_but_no_geometry():
    r = client.post("/inspect-region", json={
        "pdf_path": "fixtures/raster_scan.pdf", "page_num": 0,
        "bbox_pts": [100, 100, 400, 300]
    })
    assert len(r.json()["cropped_png_b64"]) > 100
    assert r.json()["line_segments"] == []
```

---

## Phase 8 — PDF Engine Core Tools

### What this phase is

The PDF engine is a separate Python FastAPI service that handles all direct manipulation of PDF files. It is separate from the NestJS API because PyMuPDF (the library that reads and writes PDF internals) is Python-only. The engine exposes a set of tools the agent calls via HTTP.

The engine keeps a **working copy** of each uploaded PDF on disk (at a deterministic path derived from the conversation ID, e.g. `uploads/work_{conversationId}.pdf`). When the engine starts a session it copies the original uploaded PDF to this path; all subsequent `annotate_member` calls write into this on-disk working copy using PyMuPDF's incremental save, which is fast enough for individual annotation calls. This means the working copy survives a service restart automatically — on the next call the engine simply opens the existing file from disk. The in-memory document handle is cached for performance and evicted after one hour of inactivity; on the next access the file is re-opened from disk transparently. `workingPdfPath` in the NestJS `Conversation` record stores the full path to this file so NestJS always knows where it lives.

**Scale detection** reads from the title block region only (bottom-right quadrant of the page) using the PDF renderer's own structural line groupings — not regex on raw text. This prevents job references like "01:2024" from being misread as scale "1:2024". If no scale is found, it returns a `needs_vision` signal rather than silently defaulting to 1:100.

**Vector snap** extracts the exact mathematical line from the PDF vector data within a bounding box. It assembles polylines (beams exported as multiple connected short segments) into a single span and returns the `line_style` (solid or dashed) derived from the PDF path's dash array — so hidden member detection is based on actual PDF data, not a visual guess from the rasterized image.

Connected-segment tolerance: two consecutive path segments are considered part of the same polyline if the distance between the endpoint of one and the start point of the next is **≤ 2 PDF points** (≈ 0.7 mm at 1:1). Gaps larger than 2 pt break the chain and start a new candidate.

**Minimum segment filter:** Any path segment whose length is **< 10 PDF points** (≈ 3.5 mm) is discarded before polyline assembly. This eliminates dimension ticks, hatch lines, grid crosses, and other noise that would otherwise be chained into spurious candidates.

**Candidate scoring — longest-chain-by-score, not by raw length:** After assembly, all candidate chains within the bbox are ranked by score, and the highest-scoring chain is selected as the member span:

```
score = chain_length_pts / (stroke_width_pts + 1)
```

A thin centreline (stroke 0.5 pt) at 360 pt scores `360 / 1.5 = 240`. A thick border rectangle (stroke 4 pt) at 380 pt scores `380 / 5.0 = 76`. The centreline wins despite being shorter — which is always the correct structural interpretation. `stroke_width_pts` is the `width` field from the PyMuPDF path object.

**Hidden member dash detection** — `line_style` is determined from the PyMuPDF path object's `dashes` property (the PDF dash array). The rule:
- If `path.dashes` is `""` (empty string — PyMuPDF's representation of no dash pattern): `line_style = "solid"`
- If `path.dashes` is any non-empty string (e.g. `"[6 4]"`, `"[3 3]"`, `"[12 4 3 4]"`): `line_style = "dashed"`

The dash array values are not normalised — any non-empty dash pattern classifies the member as hidden. This matches how structural drawings use dashes: any dashed line is a hidden/beyond member regardless of the specific dash spacing.

**Label orientation threshold** — the `annotate_member` endpoint determines whether a member is "horizontal" or "vertical" from its snapped endpoint coordinates:

```
angle = abs(atan2(y1 - y0, x1 - x0)) in degrees
if angle <= 45:  member is horizontal — label is placed above the line, centred horizontally
else:            member is vertical   — label is placed to the right of the line, rotated -90°
```

Diagonal members (angle between 45° and 135°) use the same rule: ≤ 45° from horizontal → horizontal layout; > 45° from horizontal → vertical layout. The threshold is **exactly 45 degrees** — at exactly 45° the member is treated as horizontal.

**`pts_to_realworld` unit conversion** — PDF coordinates are stored in **points**, where 1 point = 1/72 inch. `scale_ratio` is stored as a multiplier (e.g. `0.01` for 1:100 scale). The conversion formula is:

```
length_m = length_pts × (1/72) × 0.0254 × (1 / scale_ratio)
```

Example: 360 pts at scale_ratio 0.01 → `360 × (1/72) × 0.0254 × (1/0.01)` = **5.000 m**. If `scale_ratio` is `null`, the tool returns `{ scale_unknown: true, length_m: null }` and the agent asks the user for the scale — it never guesses.

**Coordinate rounding contract** — floating-point drift accumulates across the tool chain without explicit rounding. The following rounding rules are applied at each step and are non-negotiable:

| Step | Field | Rounding |
|---|---|---|
| `snap_vector_in_bbox` response | `length_pts` | round to **1 decimal place** |
| `pts_to_realworld` response | `length_m` | round to **3 decimal places** |
| `pts_to_realworld` response | `length_mm` | round to **nearest integer** |
| BOM `length_m` column | all rows | format as `"%.3f"` |
| BOM `total_length_m` | all rows | recompute as `length_m × multiplier`, then round to 3dp |
| BOM `total_mass_kg` | all rows | recompute as `total_length_m × mass_per_m`, then round to 1dp |

These rules are enforced in the Python services — the TypeScript agent never does arithmetic on measurement values.

**Scale detection two-tool flow** — Phase 8 implements the text-based path (`get_drawing_scale`). When it returns `needs_vision: true`, the agent calls `detect_scales_on_page` (implemented in Phase 15) as the vision fallback. See Phase 15 for multi-scale and NTS handling.

**Working copy path construction** — when a PDF is uploaded, `ChatService` creates a working copy at a deterministic path derived from the conversationId:

```typescript
// apps/api/src/chat/chat.service.ts
const UPLOAD_DIR = process.env.UPLOAD_DIR ?? 'uploads'

function workingCopyPath(conversationId: string): string {
  // conversationId is a cuid() — URL-safe, no path-traversal risk, no sanitization needed
  return path.join(UPLOAD_DIR, `work_${conversationId}.pdf`)
}
```

The path is stored in `Conversation.workingPdfPath` immediately after the copy is written to disk. All subsequent tool calls (annotate, snap, rasterize) use `workingPdfPath` — never the original upload path. This ensures the original is always available for reset.

> ⚠ During Phase 8, `detect_scales_on_page` does not exist yet. The pdf-engine must expose a stub route that returns `501 Not Implemented`. Phase 15 replaces the stub with the real vision implementation. Tests that exercise the `needs_vision` path must mock the LLM tool call — do not call the real endpoint until Phase 15 is complete.

**MCP HTTP clients** — `PdfEngineClient`, `SteelDbClient`, and `BomExportClient` (listed in the project tree under `src/mcp-clients/`) are implemented in this phase alongside the tools they wrap. Each client is a thin NestJS injectable that wraps `fetch()` with the base URL from env and exposes one method per tool endpoint. Error handling follows the contract in Phase 20.

### User Flow

All internal. The visible effects: PDF renders in the canvas (rasterize), annotations appear after each member is processed (annotate), label positions adapt to vertical vs horizontal members (annotate orientation logic), scale is detected from the title block without false matches (scale detection).

### Tests

```python
# services/pdf-engine/tests/test_scale_detection.py

def test_scale_from_title_block():
    r = client.post("/scale", json={"pdf_path": "fixtures/clean_cad.pdf", "page_num": 0})
    assert r.json()["scale_ratio"] == pytest.approx(0.01)
    assert r.json()["method"] == "text"

def test_job_reference_not_matched_as_scale():
    r = client.post("/scale", json={"pdf_path": "fixtures/job_ref_in_text.pdf", "page_num": 0})
    assert r.json().get("scale_ratio") != pytest.approx(1 / 2024)

def test_missing_scale_returns_needs_vision_not_default():
    r = client.post("/scale", json={"pdf_path": "fixtures/no_scale_text.pdf", "page_num": 0})
    assert r.json()["scale_ratio"] is None
    assert r.json()["needs_vision"] is True

def test_imperial_scale_parsed():
    r = client.post("/scale", json={"pdf_path": "fixtures/imperial.pdf", "page_num": 0})
    assert r.json()["scale_ratio"] == pytest.approx(0.25 / 12, rel=1e-3)


# services/pdf-engine/tests/test_snap_vector.py

def test_single_line_correct_length():
    r = snap_vector("fixtures/clean_cad.pdf", 0, [100, 330, 500, 350])
    assert r["length_pts"] == pytest.approx(360.0, rel=0.01)

def test_polyline_assembled_as_full_span():
    r = snap_vector("fixtures/polyline_beam.pdf", 0, [50, 70, 650, 90])
    assert r["length_pts"] == pytest.approx(500.0, rel=0.02)
    assert r["segment_count"] == 6

def test_thick_border_does_not_outscore_long_centreline():
    r = snap_vector("fixtures/column_with_border.pdf", 0, [50, 50, 200, 200])
    assert r["length_pts"] > 200  # centreline wins despite thick border having similar raw length

def test_short_segments_filtered_before_assembly():
    # fixture has 5pt tick marks interspersed — none should appear as the winning span
    r = snap_vector("fixtures/clean_cad.pdf", 0, [100, 320, 500, 340])
    assert r["length_pts"] > 50  # the 360pt beam wins; short ticks are excluded

def test_length_pts_rounded_to_one_decimal():
    r = snap_vector("fixtures/clean_cad.pdf", 0, [100, 330, 500, 350])
    # length_pts must be rounded to 1dp — no more than 1 digit after the decimal
    s = str(r["length_pts"])
    assert "." not in s or len(s.split(".")[1]) <= 1

def test_dashed_line_returns_dashed_style():
    r = snap_vector("fixtures/hidden_member.pdf", 0, [100, 200, 400, 200])
    assert r["line_style"] == "dashed"

def test_raster_pdf_returns_null():
    assert snap_vector("fixtures/raster_scan.pdf", 0, [100, 100, 300, 300]) is None


# services/pdf-engine/tests/test_pts_to_realworld.py

def test_null_scale_returns_scale_unknown():
    r = client.post("/pts-to-realworld", json={"length_pts": 360.0, "scale_ratio": None})
    assert r.json()["scale_unknown"] is True
    assert r.json()["length_m"] is None

def test_correct_at_1_100():
    r = client.post("/pts-to-realworld", json={"length_pts": 360.0, "scale_ratio": 0.01})
    assert r.json()["length_m"] == pytest.approx(5.0, rel=0.01)

def test_length_m_rounded_to_3dp():
    r = client.post("/pts-to-realworld", json={"length_pts": 361.0, "scale_ratio": 0.01})
    s = str(r.json()["length_m"])
    assert "." not in s or len(s.split(".")[1]) <= 3

def test_length_mm_is_integer():
    r = client.post("/pts-to-realworld", json={"length_pts": 360.0, "scale_ratio": 0.01})
    assert r.json()["length_mm"] == int(r.json()["length_mm"])

def test_non_standard_scale_triggers_needs_vision():
    # 1:2024 is not in the standard set — get_drawing_scale must return needs_vision: true
    r = client.post("/scale", json={"pdf_path": "fixtures/job_ref_in_text.pdf", "page_num": 0})
    assert r.json()["needs_vision"] is True


# services/pdf-engine/tests/test_annotate.py

def test_horizontal_label_placed_above_line():
    annotate("fixtures/clean_cad.pdf", 0, x0=100, y0=300, x1=400, y1=300, label="test")
    assert get_last_text_pos("fixtures/clean_cad.pdf", 0)["y"] < 300

def test_vertical_label_placed_beside_line():
    annotate("fixtures/clean_cad.pdf", 0, x0=300, y0=100, x1=300, y1=400, label="test")
    assert get_last_text_pos("fixtures/clean_cad.pdf", 0)["x"] > 300

def test_label_does_not_overflow_right_edge():
    pw = get_page_width("fixtures/clean_cad.pdf", 0)
    annotate("fixtures/clean_cad.pdf", 0, x0=pw-20, y0=200, x1=pw-10, y1=200,
             label="UB 406x140x46 | L: 3.88m | W: 179kg")
    pos = get_last_text_pos("fixtures/clean_cad.pdf", 0)
    lw  = fitz.get_text_length("UB 406x140x46 | L: 3.88m | W: 179kg", fontname="helv", fontsize=7)
    assert pos["x"] + lw <= pw

def test_hidden_member_uses_dashed_line():
    annotate("fixtures/clean_cad.pdf", 0, x0=100, y0=200, x1=400, y1=200,
             label="SB1", is_hidden=True)
    assert get_last_drawing("fixtures/clean_cad.pdf", 0)["dashes"] not in ("", "[]", None)


# services/pdf-engine/tests/test_doc_store.py

def test_doc_evicted_after_one_hour():
    get_doc("fixtures/clean_cad.pdf")
    travel_time(seconds=3601)
    _evict_stale_docs()
    assert "fixtures/clean_cad.pdf" not in _doc_store

def test_doc_ttl_refreshed_on_access():
    get_doc("fixtures/clean_cad.pdf")
    travel_time(seconds=1800)
    get_doc("fixtures/clean_cad.pdf")
    travel_time(seconds=1800)
    _evict_stale_docs()
    assert "fixtures/clean_cad.pdf" in _doc_store

def test_working_copy_created_on_disk_at_deterministic_path():
    conv_id = "test_conv_123"
    path = init_working_copy("fixtures/clean_cad.pdf", conv_id)
    assert os.path.exists(path)
    assert conv_id in path

def test_working_copy_survives_cache_eviction():
    conv_id = "test_conv_456"
    path = init_working_copy("fixtures/clean_cad.pdf", conv_id)
    annotate_via_path(path, page=0, x0=100, y0=200, x1=400, y1=200, label="SB1")
    # Evict in-memory handle
    _evict_stale_docs()
    assert path not in _doc_store
    # Re-open from disk — annotations should still be present
    doc = get_doc(path)
    assert any("SB1" in b[4] for b in doc[0].get_text("blocks"))
```

---

## Phase 9 — Simplifications

### What this phase is

Remove BullMQ (job queue) and the old pipeline processor. The system no longer needs a background job queue because the agent runs inline within the HTTP request lifecycle, streaming results through WebSocket. Removing BullMQ also removes Redis as a dependency for application logic (though Redis may still be present in the stack for other reasons).

Verify removal:

```bash
grep -r "bullmq\|InjectQueue\|Processor\|WorkerHost" apps/api/src/ && echo "FAIL" || echo "PASS"
```

---

## Phase 10 — Environment Variables

### What this phase is

All operator-configurable behaviour is controlled through environment variables. This phase documents what each variable does and ensures the application validates required variables at startup rather than failing silently at runtime.

Key variables and their purpose:

- `OPENROUTER_API_KEY` — **required**. API key for OpenRouter. Application refuses to start if missing.
- `OPENROUTER_MODEL` — **required**. Model identifier (e.g. `google/gemini-2.5-flash-lite`). Application refuses to start if missing.
- `AGENT_MAX_ITERATIONS` — safety cap on the ReAct loop. Default 20.
- `DATABASE_URL` — PostgreSQL connection string.
- `PYTHON_PDF_ENGINE_URL` — **required**. Base URL of the PDF engine microservice (e.g. `http://localhost:8001`). Application refuses to start if missing.
- `PYTHON_STEEL_DB_URL` — **required**. Base URL of the steel database microservice (e.g. `http://localhost:8002`). Application refuses to start if missing.
- `PYTHON_BOM_EXPORT_URL` — **required**. Base URL of the BOM export microservice (e.g. `http://localhost:8003`). Application refuses to start if missing.
- `UPLOAD_MAX_SIZE_MB` — maximum PDF upload size in megabytes. Default `50`. Files exceeding this are rejected with 413 before the page count is checked.
- `UPLOAD_MAX_PAGES` — maximum page count allowed per uploaded PDF. Default `10`. Files with more pages are rejected with 422 and the user is told to split the drawing set.
- `UPLOAD_DIR` — directory where uploaded PDFs and working copies are stored. Must match the Docker volume mount path. Default: `uploads`.

The following variables from earlier drafts are **removed and must not be used**: `GOOGLE_GENAI_API_KEYS`, `GEMINI_LITE_MODEL`, `GEMINI_FULL_MODEL`, `QUOTA_LITE_PER_KEY`, `QUOTA_FULL_PER_KEY`, `QUOTA_PER_KEY_PER_MODEL`.

### Tests

```typescript
test('AGENT_MAX_ITERATIONS caps the ReAct loop', async () => {
  process.env.AGENT_MAX_ITERATIONS = '5'
  let count = 0
  mockLlm.call.mockImplementation(() => {
    count++
    return { text: '<tool_call>{"tool":"get_page_count","args":{}}</tool_call>' }
  })
  mockTools.execute.mockResolvedValue({ result: {}, durationMs: 1 })
  await agent.run({ ...opts, userMessage: 'test' })
  expect(count).toBeLessThanOrEqual(6)
})

test('LlmService uses OPENROUTER_MODEL from env', async () => {
  process.env.OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite'
  process.env.OPENROUTER_API_KEY = 'test-key'
  const call = await service.buildRequest('Hello')
  expect(call.model).toBe('google/gemini-2.5-flash-lite')
})

test('LlmService throws on startup when OPENROUTER_API_KEY missing', () => {
  delete process.env.OPENROUTER_API_KEY
  process.env.OPENROUTER_MODEL = 'google/gemini-2.5-flash-lite'
  expect(() => new LlmService(config)).toThrow(/OPENROUTER_API_KEY/)
})

test('app refuses to start when PYTHON_PDF_ENGINE_URL missing', () => {
  delete process.env.PYTHON_PDF_ENGINE_URL
  expect(() => new PdfEngineClient(config)).toThrow(/PYTHON_PDF_ENGINE_URL/)
})

test('app refuses to start when PYTHON_STEEL_DB_URL missing', () => {
  delete process.env.PYTHON_STEEL_DB_URL
  expect(() => new SteelDbClient(config)).toThrow(/PYTHON_STEEL_DB_URL/)
})

test('app refuses to start when PYTHON_BOM_EXPORT_URL missing', () => {
  delete process.env.PYTHON_BOM_EXPORT_URL
  expect(() => new BomExportClient(config)).toThrow(/PYTHON_BOM_EXPORT_URL/)
})
```

---

## Phase 11 — Example Conversations

No code. Verified manually against the running system with the Singapore fixture PDF.

---

## Phase 12 — File Tree

No code. Reference only.

---



## Phase 13 — PDF Context Awareness

### What this phase is

This phase solves one of the most common real-world problems with structural drawings: the drawing face shows only a mark code (`SB1`, `SC3`, `BR2`) with no profile information. The profile and length data live in a schedule table on a completely different page of the PDF set.

Without this phase, the agent would see `SB1` and not know what it is. With this phase, the agent can search the entire PDF for `SB1`, find it on page 3 in the beam schedule, extract the full row (`SB1 | UB 203x133x25 | 5000mm | qty 4`), and use that information to annotate the member correctly.

The **schedule scan** happens before annotation starts. The agent calls `rasterize_page` on every page and passes each rasterized image to the OpenRouter vision model, asking it to identify any pages that contain a schedule table (a grid with member mark codes in the first column and profile/size data in subsequent columns). The model returns the page numbers of schedule pages. The agent then calls `read_page_text` on those pages only — not all pages — to build the mark-to-profile map. This visual-first approach is used because schedule pages vary too widely in layout for a keyword match to be reliable: some use "BEAM SCHEDULE", others use "LIST OF MEMBERS", others have no heading at all. Then as it processes members, it resolves codes from this map rather than making individual searches per member.

**Text extraction for schedule rows** uses Option A+C hybrid. Option A uses PyMuPDF's own typeset line structure — the same groupings the PDF renderer uses — to identify which words belong to the same row. This works without any font-size assumptions. Option C is a vision fallback: when Option A cannot confidently parse the row (merged cells, rotated text, badly structured PDF), it crops the region around the hit and sends the image to the OpenRouter vision model with a targeted extraction prompt.

### Mark-to-Profile Cache

The cache is an **in-memory `Map`** held on the `AgentService` instance, keyed by `conversationId`:

```typescript
// apps/api/src/agent/agent.service.ts
private scheduleCache = new Map<string, Map<string, string>>()
//                                  ^conversationId  ^mark code  ^profile designation
```

Lifecycle:
- **Populated:** after the agent completes the schedule scan (system prompt rule 9). The agent builds the map entry `scheduleCache.get(conversationId).set(markCode, designation)` for each mark found.
- **Queried:** before annotating each member — if a mark code is found in the cache for the current conversationId, the designation is used directly without calling `find_text` again.
- **Cleared:** when `AgentService` processes a `clear_page_annotations` call on page 0 (i.e. the user is restarting the whole drawing set). The map entry for that conversationId is deleted.
- **Not persisted:** the cache is not written to the database. If the server restarts mid-session, the agent re-scans on the next annotation request.

The cache does **not** need an expiry TTL — conversations are long-running and the schedule rarely changes. If the user replaces the PDF, the upload creates a new conversationId, which naturally starts with an empty cache entry.

### User Flow

1. User uploads a Singapore structural drawing set where all members are mark codes
2. Agent scans all pages before annotating page 1
3. Agent finds beam schedule on page 4, column schedule on page 5
4. Agent builds internal map: `{SB1: "UB 203x133x25", SC3: "UC 152x152x30", ...}`
5. When processing page 1, agent sees `SB1` → looks up map → annotates with `"SB1 | UB 203x133x25 | L: 5.00m"`
6. User sees correctly labelled annotations without having to explain the schedule

### Tests

```python
# services/pdf-engine/tests/test_read_page_text.py

def test_returns_structured_lines_not_word_list():
    r = client.post("/read-page-text", json={"pdf_path": "fixtures/schedule_page.pdf", "page_num": 0})
    assert "structured_lines" in r.json()
    assert "word_blocks" not in r.json()

def test_complete_schedule_row_in_single_line():
    r = client.post("/read-page-text", json={"pdf_path": "fixtures/schedule_page.pdf", "page_num": 0})
    lines = [l["text"] for l in r.json()["structured_lines"]]
    assert any("SB1" in l and "UB 203" in l for l in lines)

def test_all_lines_returned_not_capped():
    r = client.post("/read-page-text", json={"pdf_path": "fixtures/dense_schedule.pdf", "page_num": 0})
    assert r.json()["line_count"] >= 200


# services/pdf-engine/tests/test_find_text.py

def test_each_hit_gets_context_from_its_own_row():
    r = client.post("/find-text", json={"pdf_path": "fixtures/schedule_page.pdf", "search_text": "SB1"})
    contexts = [h["context"] for h in r.json()["results"] if h["page_num"] == 0]
    assert len(set(contexts)) > 1  # each occurrence in a different row has different context

def test_line_bbox_included_per_hit():
    r = client.post("/find-text", json={"pdf_path": "fixtures/schedule_page.pdf", "search_text": "SB1"})
    for hit in r.json()["results"]:
        assert len(hit["line_bbox"]) == 4

def test_rotated_text_context_correct():
    r = client.post("/find-text", json={"pdf_path": "fixtures/rotated_text.pdf", "search_text": "SC3"})
    assert r.json()["total"] > 0
    assert "SC3" in r.json()["results"][0]["context"]


# services/pdf-engine/tests/test_extract_table.py

def test_headers_and_rows_extracted():
    r = client.post("/extract-table", json={"pdf_path": "fixtures/schedule_page.pdf",
        "page_num": 0, "bbox_pts": [0, 100, 595, 400]})
    assert len(r.json()["headers"]) > 0
    assert len(r.json()["rows"]) > 0

def test_mark_code_present_in_rows():
    r = client.post("/extract-table", json={"pdf_path": "fixtures/schedule_page.pdf",
        "page_num": 0, "bbox_pts": [0, 100, 595, 400]})
    all_cells = [cell for row in r.json()["rows"] for cell in row]
    assert "SB1" in all_cells
```

```typescript
// apps/api/src/agent/__tests__/parse_schedule_line.test.ts

describe('parseScheduleLine', () => {
  test('extracts profile, mm length, and qty', () => {
    const r = parseScheduleLine('SB1  UB 203x133x25  5000mm  4', 'SB1')
    expect(r.confident).toBe(true)
    expect(r.profile).toMatch(/UB 203/)
    expect(r.length_mm).toBe(5000)
    expect(r.qty).toBe(4)
  })
  test('m suffix converted to mm', () => {
    expect(parseScheduleLine('B2  UB 406x140x46  8.2m  6', 'B2').length_mm).toBe(8200)
  })
  test('bare number in 500-99999 range used as length', () => {
    expect(parseScheduleLine('C1  UC 254x254x73  3500  8', 'C1').length_mm).toBe(3500)
  })
  test('not confident when mark code absent from line', () => {
    expect(parseScheduleLine('Mark  Profile  Length  Qty', 'SB1').confident).toBe(false)
  })
  test('number below 500 not treated as length', () => {
    expect(parseScheduleLine('SB1  UB 203x133x25  450  4', 'SB1').length_mm).toBeNull()
  })
  test('number above 99999 not treated as length', () => {
    expect(parseScheduleLine('SB1  UB 203x133x25  120000  4', 'SB1').length_mm).toBeNull()
  })
  test('RHS designation recognised', () => {
    const r = parseScheduleLine('BR1  RHS 150x100x6  3200  8', 'BR1')
    expect(r.confident).toBe(true)
    expect(r.profile).toMatch(/RHS/)
  })
  test('Japanese H-section recognised', () => {
    const r = parseScheduleLine('B1  H-300x300x10x15  6000  3', 'B1')
    expect(r.confident).toBe(true)
    expect(r.profile).toContain('H-300')
  })
})
```

---

## Phase 14 — Text-Anchored Member Detection

### What this phase is

The current `vision_scan_marks` path sends a rasterized page image to an OpenRouter vision model (Gemini) and asks it to return bounding boxes for every member mark code. This works but has two structural weaknesses: the LLM cannot return pixel-precise coordinates for densely packed or overlapping labels, and the approach uses vision tokens on every annotation run even when the PDF already contains searchable text.

This phase adds a deterministic alternative: `find_members_by_pattern`. For vector PDFs (the majority of CAD-exported drawings), PyMuPDF's `page.get_text("blocks")` already returns every text block with exact PDF-point bounding boxes. A simple regex filter against those blocks replaces the vision scan entirely for those files, with `vision_scan_marks` kept as an automatic fallback for scanned/raster drawings where `page.get_text` returns nothing.

**What changes:**
- New Python endpoint `POST /find-members-by-pattern` on the pdf-engine service
- New NestJS tool `find_members_by_pattern` in `tool-executor.service.ts` (cache-forever, standard routed call — no special handler)
- Updated Rule 6 in `agent.prompts.ts` to prefer `find_members_by_pattern` first, fall back to `vision_scan_marks` if the result is empty

**What does not change:**
- Frontend, WebSocket events, and streaming logic — untouched
- `vision_scan_marks` — kept intact as the scanned-drawing fallback
- `snap_vector_in_bbox`, `annotate_member`, and all other tools — untouched
- The output format of `find_members_by_pattern` exactly matches `vision_scan_marks` so the agent's subsequent `snap_vector → annotate_member` loop requires zero changes

### Output format contract

`find_members_by_pattern` returns the same shape as `vision_scan_marks`:

```json
{
  "marks": [
    { "mark": "SB1", "x0": 120.0, "y0": 308.0, "x1": 138.0, "y1": 320.0, "cx": 129.0, "cy": 314.0 }
  ]
}
```

All coordinates are in PDF points. `cx`/`cy` are the midpoint of the text block bounding box. This is format-identical to `vision_scan_marks` output so the agent can call `snap_vector_in_bbox` on each result without any branching.

### Updated Rule 6 (`agent.prompts.ts`)

Replace the existing Rule 6 with:

> "To find member mark codes on a drawing page, first call `find_members_by_pattern` with the known mark-code prefixes for this project (e.g. `["^SB\\d+$", "^MB\\d+$", "^SC\\d+$", "^KC\\d+$", "^BR\\d+$", "^LB\\d+$"]`). If `find_members_by_pattern` returns an empty `marks` array, the page is likely a scanned raster drawing — fall back to `vision_scan_marks`. Never call `vision_scan_marks` first on a page you have not yet tried `find_members_by_pattern` on. Do not tell the user you cannot find marks without having called at least one of these tools."

### User Flow

Transparent to the user — the annotation workflow is identical. The visible effect is that tool cards for `find_members_by_pattern` replace the `vision_scan_marks` card on vector drawings. On scanned drawings the agent falls back to `vision_scan_marks` automatically.

### Tests

```python
# services/pdf-engine/tests/test_find_members_by_pattern.py

def test_returns_mark_matching_pattern():
    r = client.post("/find-members-by-pattern", json={
        "pdf_path": "fixtures/clean_cad.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"]
    })
    marks = r.json()["marks"]
    assert any(m["mark"] == "SB1" for m in marks)

def test_coordinates_are_pdf_points():
    r = client.post("/find-members-by-pattern", json={
        "pdf_path": "fixtures/clean_cad.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"]
    })
    for m in r.json()["marks"]:
        assert m["x0"] < m["x1"]
        assert m["y0"] < m["y1"]
        assert m["cx"] == pytest.approx((m["x0"] + m["x1"]) / 2, rel=0.01)
        assert m["cy"] == pytest.approx((m["y0"] + m["y1"]) / 2, rel=0.01)

def test_non_matching_text_excluded():
    r = client.post("/find-members-by-pattern", json={
        "pdf_path": "fixtures/clean_cad.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"]
    })
    for m in r.json()["marks"]:
        assert re.fullmatch(r"^SB\d+$", m["mark"])

def test_empty_result_on_raster_page():
    r = client.post("/find-members-by-pattern", json={
        "pdf_path": "fixtures/raster_scan.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"]
    })
    assert r.json()["marks"] == []

def test_multiple_patterns_matched():
    r = client.post("/find-members-by-pattern", json={
        "pdf_path": "fixtures/clean_cad.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$", "^MB\\d+$"]
    })
    mark_texts = [m["mark"] for m in r.json()["marks"]]
    assert len(mark_texts) > 0

def test_schedule_page_format_is_correct():
    r = client.post("/find-members-by-pattern", json={
        "pdf_path": "fixtures/schedule_page.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"]
    })
    assert "marks" in r.json()

def test_invalid_regex_returns_422():
    r = client.post("/find-members-by-pattern", json={
        "pdf_path": "fixtures/clean_cad.pdf",
        "page_num": 0,
        "patterns": ["[invalid"]
    })
    assert r.status_code == 422
```

```typescript
// apps/api/src/agent/__tests__/tool-executor.test.ts

test('find_members_by_pattern is routed to pdf-engine', async () => {
  mockPdfEngine.post('/find-members-by-pattern').reply(200, {
    marks: [{ mark: 'SB1', x0: 120, y0: 308, x1: 138, y1: 320, cx: 129, cy: 314 }]
  })
  const result = await executor.execute({
    tool: 'find_members_by_pattern',
    args: { pdf_path: 'uploads/work_abc.pdf', page_num: 0, patterns: ['^SB\\d+$'] }
  })
  expect(result.result.marks).toHaveLength(1)
  expect(result.result.marks[0].mark).toBe('SB1')
})

test('find_members_by_pattern result is cached', async () => {
  mockPdfEngine.post('/find-members-by-pattern').reply(200, { marks: [] })
  await executor.execute({ tool: 'find_members_by_pattern', args: { pdf_path: 'uploads/work_abc.pdf', page_num: 0, patterns: ['^SB\\d+$'] } })
  await executor.execute({ tool: 'find_members_by_pattern', args: { pdf_path: 'uploads/work_abc.pdf', page_num: 0, patterns: ['^SB\\d+$'] } })
  expect(mockPdfEngine.pendingMocks()).toHaveLength(0)
})

test('agent calls find_members_by_pattern before vision_scan_marks on vector PDF', async () => {
  const calls = await runAgentOnFixture('clean_cad.pdf', 'Annotate page 1')
  const fmbIdx = calls.findIndex(t => t.tool === 'find_members_by_pattern')
  const vsmIdx = calls.findIndex(t => t.tool === 'vision_scan_marks')
  expect(fmbIdx).toBeGreaterThan(-1)
  if (vsmIdx > -1) {
    expect(fmbIdx).toBeLessThan(vsmIdx)
  }
})
```

---

### `find_members_by_pattern` Tool Schema

**Endpoint:** `POST /find-members-by-pattern` on the **pdf-engine** service (`:8001`).

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0,
  "patterns": ["^SB\\d+$", "^MB\\d+$", "^SC\\d+$"]
}
```
`patterns`: array of Python-compatible regex strings. Each text block from `page.get_text("blocks")` is tested with `re.fullmatch` against every pattern. A block matches if any pattern matches its stripped text content.

**Response:**
```json
{
  "marks": [
    { "mark": "SB1", "x0": 120.0, "y0": 308.0, "x1": 138.0, "y1": 320.0, "cx": 129.0, "cy": 314.0 },
    { "mark": "SB2", "x0": 240.0, "y0": 420.0, "x1": 258.0, "y1": 432.0, "cx": 249.0, "cy": 426.0 }
  ]
}
```
`marks` is empty (`[]`) when no text blocks match — this signals the agent to fall back to `vision_scan_marks`. All coordinates are in PDF points. `cx`/`cy` are the centroid of the text block bounding box.

**Caching:** cached forever per `(pdf_path, page_num, patterns)` key — same rules as `vision_scan_marks` and `read_page_text`.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range or any pattern string is not valid regex.

---

## Phase 15 — Scale Handling

### What this phase is

Scale detection is more complex than it looks. A drawing sheet might have a plan view at 1:100, an enlarged section at 1:50, and a detail at 1:20, all on the same sheet. Some drawings use a graphical scale bar instead of text. Some older drawings write scale as "ONE TO ONE HUNDRED". Some details are explicitly marked NTS (Not to Scale) and must not be measured geometrically.

This phase extends the scale detection to handle all these cases. The primary method still reads the title block text — but now using the PDF's structural line groupings rather than full-page regex, which eliminates false matches. When text detection fails, the agent calls `detect_scales_on_page` which is a vision tool — the OpenRouter vision model reads the rasterized page image and identifies all scale indicators, including scale bars.

When multiple scales exist on a page, the agent builds a region map — a list of `{ bbox: [x0,y0,x1,y1], scale_ratio: number|null }` objects returned by `detect_scales_on_page`. To decide which scale applies to a member, the agent uses the **midpoint rule**: it computes the midpoint of the member's snapped vector line and checks which region bbox contains that point. Members in the 1:20 detail box get measured at 1:20, not at the sheet's nominal 1:100.

If the member's midpoint does not fall inside any region bbox, or if it falls inside two overlapping bboxes with different scale ratios, the agent **warns the user and asks them to confirm** which scale applies before proceeding. It does not guess, and it does not default to the sheet-level scale silently. The warning message follows the same pattern as the redo-page confirmation: a normal `agent:token` message asking for user input, no special modal.

NTS regions are flagged. Members inside an NTS region are not measured geometrically. The agent checks the schedule for an explicit length instead. If neither is available, the BOM row records the profile but leaves length blank.

**Scale confidence filter** — if `get_drawing_scale` finds a scale ratio and it does not match any value in the standard set (within ±0.5% tolerance), it is treated as suspicious and `needs_vision` is set to `true` even though text was found. The standard set covers all commonly used engineering scales:

```python
STANDARD_SCALE_RATIOS = {
    # metric
    1/1, 1/2, 1/5, 1/10, 1/20, 1/25, 1/50, 1/75, 1/100,
    1/125, 1/200, 1/250, 1/500, 1/1000,
    # imperial (feet and inches)
    1/4 * 0.0833,   # 1/4" = 1'  →  1:48
    1/8 * 0.0833,   # 1/8" = 1'  →  1:96
    3/32 * 0.0833,  # 3/32" = 1' →  1:128
    1/16 * 0.0833,  # 1/16" = 1' →  1:192
}
```

This catches job references like "01:2024" (parsed as 1:2024, not in set → vision fallback) and unusual scales that may indicate a misparse. Drawings that genuinely use a non-standard scale are handled by the vision fallback, which extracts the value from the visual page rather than relying on text parsing.

### `detect_scales_on_page` Endpoint Spec

Part of the **pdf-engine** service (`:8001`). Replaces the Phase 8 stub.

```
POST /detect-scales-on-page

Request body:
{
  png_b64:  string    // base64-encoded PNG of the rasterized page (from rasterize_page)
  page_num: number    // 0-based page index (used for coordinate normalisation only)
}

Response: Array<{
  bbox:         [x0, y0, x1, y1]   // region in PDF points; [0,0,pageW,pageH] for full-page scale
  scale_ratio:  number | null       // null = NTS region
  scale_text:   string              // raw text found, e.g. "1:100" or "NTS"
  method:       "text" | "scalebar" // how the scale was identified
}>
```

Returns an empty array `[]` if no scale indicators are found (triggers agent to ask user).

### User Flow

Transparent to the user for standard drawings. For drawings with multiple scales or NTS details, the agent explicitly tells the user: "I found two scales on this page — 1:100 for the main plan and 1:20 for the detail in the bottom right. The member you asked about is in the 1:20 region."

### Tests

```python
# services/pdf-engine/tests/test_scale_detection.py

def test_multi_scale_sheet_returns_all_scales():
    r = client.post("/detect-scales-on-page",
        json={"png_b64": rasterize("fixtures/multi_scale.pdf", 0), "page_num": 0})
    ratios = [s["scale_ratio"] for s in r.json()]
    assert 0.01 in ratios
    assert 0.05 in ratios

def test_nts_region_returns_null_ratio():
    r = client.post("/detect-scales-on-page",
        json={"png_b64": rasterize("fixtures/nts_detail.pdf", 0), "page_num": 0})
    assert any(s["scale_ratio"] is None for s in r.json())

def test_scale_bar_detected():
    r = client.post("/detect-scales-on-page",
        json={"png_b64": rasterize("fixtures/scale_bar.pdf", 0), "page_num": 0})
    assert any(s["method"] == "scalebar" for s in r.json())
```

---

## Phase 16 — Raster PDF Support (PaddleOCR + OpenCV)

### What this phase is

Vector PDFs (CAD-exported) work well with the PyMuPDF text-extraction pipeline built in Phase 14. Scanned/raster PDFs have no selectable text and no vector paths — `get_all_lines` returns empty, `find_members_by_pattern` returns empty, and `snap_vector_in_bbox` finds nothing. This phase adds a complete raster annotation pipeline so both drawing types work end-to-end.

**User-selected drawing type — no auto-detection:** The user picks the drawing type in the upload UI before the conversation starts. A two-option toggle ("CAD / Vector" | "Scanned / Raster") appears on the upload dialog. The selection is stored on the `Conversation` record as `pdf_type: "vector" | "raster"` and injected into the agent system prompt as a single line so the agent always knows which pipeline to use — no probing tool calls needed.

**Raster pipeline (all Python-side):**
1. Rasterize page at **300 DPI** (not 150) — bump required for accurate line thinning
2. **PaddleOCR** — extract text blocks with bounding boxes + rotation angle
3. Filter OCR results against the same regex patterns used by `find_members_by_pattern`
4. **OpenCV** — grayscale → Otsu threshold → skeletonize (scikit-image) → `cv2.HoughLinesP`
5. For each matched mark: find the nearest line by midpoint proximity + angle match (within ±20°, within 150 pt)
6. Convert matched pixel-line endpoints back to PDF points
7. Call the existing `annotate_member` logic directly (draw green bar + label)
8. Return a summary: `{annotated_count, total_length_m, marks: [...]}`

**Single tool call per page** — unlike the vector flow where the agent loops per-mark, `annotate_raster_page` processes the entire page in one call and returns a summary. The agent reports the result rather than orchestrating individual annotations.

### New endpoint: `POST /annotate-raster-page`

```
Request:
{
  "pdf_path": "uploads/work_abc.pdf",
  "page_num": 0,
  "patterns": ["^SB\\d+.*$", "^MB\\d+.*$"],
  "scale_ratio": 0.01
}

Response:
{
  "annotated_count": 12,
  "total_length_m": 84.5,
  "marks": [
    { "mark": "SB1", "length_m": 6.2, "x0": 120.0, "y0": 300.0, "x1": 500.0, "y1": 300.0 }
  ]
}
```

### Dependencies added to pdf-engine

```
paddleocr
paddlepaddle
opencv-python-headless
scikit-image
```

### Agent tool: `annotate_raster_page`

```
Args:
  page_num: integer (0-indexed)
  patterns: string[] — same regex patterns as find_members_by_pattern
  scale_ratio: float|null — from get_drawing_scale or detect_scales_on_page

Returns: { annotated_count, total_length_m, marks: [{mark, length_m, x0, y0, x1, y1}] }
```

The agent calls this **instead of** the Step 1–5 vector workflow when the system prompt says `PDF_TYPE: raster`.

### Updated autonomous annotation workflow (raster branch)

```
If the system prompt line reads "PDF_TYPE: raster":

Raster Step 1 — Get scale:
  Call get_drawing_scale. If needs_vision, call detect_scales_on_page.

Raster Step 2 — Annotate entire page in one call:
  annotate_raster_page(page_num, patterns, scale_ratio)
  → returns {annotated_count, total_length_m, marks}

Raster Step 3 — Checkpoint:
  save_page_checkpoint(page_num)

If the system prompt line reads "PDF_TYPE: vector":
  Use the standard Phase 14 vector workflow.
```

### UI — Upload dialog toggle

A segmented control / radio group appears below the file picker in the upload dialog:

```
Drawing type:  [● CAD / Vector]  [○ Scanned / Raster]
```

Default is **Vector**. The user switches to Raster before uploading a scanned blueprint. The value is sent as `pdf_type` in the `POST /chat/conversations` request body.

### DB — Conversation model change

Add `pdf_type` field to the `Conversation` Prisma model:

```prisma
model Conversation {
  // ...existing fields...
  pdfType   String  @default("vector")  // "vector" | "raster"
}
```

### Agent context injection

`AgentService` appends one line to the system prompt at runtime:

```
PDF_TYPE: vector
```
or
```
PDF_TYPE: raster
```

This line is appended after the static `SYSTEM_PROMPT` constant so it reflects the conversation's stored `pdfType`.

### Tests

```python
# services/pdf-engine/tests/test_annotate_raster_page.py

def test_marks_detected_on_scanned_drawing():
    r = client.post("/annotate-raster-page", json={
        "pdf_path": "fixtures/scanned_drawing.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"],
        "scale_ratio": 0.01
    })
    assert r.status_code == 200
    assert r.json()["annotated_count"] > 0

def test_returns_total_length():
    r = client.post("/annotate-raster-page", json={
        "pdf_path": "fixtures/scanned_drawing.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"],
        "scale_ratio": 0.01
    })
    assert r.json()["total_length_m"] > 0

def test_mark_list_matches_annotated_count():
    r = client.post("/annotate-raster-page", json={
        "pdf_path": "fixtures/scanned_drawing.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"],
        "scale_ratio": 0.01
    })
    data = r.json()
    assert len(data["marks"]) == data["annotated_count"]

def test_null_scale_ratio_leaves_length_blank():
    r = client.post("/annotate-raster-page", json={
        "pdf_path": "fixtures/nts_scanned.pdf",
        "page_num": 0,
        "patterns": ["^SB\\d+$"],
        "scale_ratio": None
    })
    for mark in r.json()["marks"]:
        assert mark["length_m"] is None

def test_empty_result_when_no_pattern_matches():
    r = client.post("/annotate-raster-page", json={
        "pdf_path": "fixtures/scanned_drawing.pdf",
        "page_num": 0,
        "patterns": ["^ZZZZ\\d+$"],
        "scale_ratio": 0.01
    })
    assert r.json()["annotated_count"] == 0
```

```typescript
// apps/api/src/agent/__tests__/tool-executor.test.ts

test('annotate_raster_page is routed to pdf-engine', async () => {
  mockPdfEngine.post('/annotate-raster-page').reply(200, {
    annotated_count: 3, total_length_m: 18.6, marks: []
  })
  const result = await executor.execute({
    tool: 'annotate_raster_page',
    args: { page_num: 0, patterns: ['^SB\\d+$'], scale_ratio: 0.01 }
  })
  expect(result.result.annotated_count).toBe(3)
})

test('annotate_raster_page invalidates rasterize cache', async () => {
  // Seed rasterize cache
  executor['cache'].set('rasterize_page:...', { png_b64: 'old' })
  mockPdfEngine.post('/annotate-raster-page').reply(200, { annotated_count: 0, total_length_m: 0, marks: [] })
  await executor.execute({ tool: 'annotate_raster_page', args: { page_num: 0, patterns: [], scale_ratio: 0.01 } })
  expect([...executor['cache'].keys()].some(k => k.startsWith('rasterize_page:'))).toBe(false)
})
```

---

## Phase 17 — Deployment

### What this phase is

The full system runs as Docker containers orchestrated by docker-compose. This phase ensures all containers start correctly, the database is migrated, and all services are healthy before the application is usable.

Nginx acts as a reverse proxy on port 80 — `/api` routes to the NestJS API on port 3000, all other paths route to the React frontend served by a second Nginx instance. This means the user only ever talks to one port.

**PDF file persistence** — uploaded PDFs and working copies are stored in a named Docker volume so they survive container restarts. The volume must be mounted at `/app/uploads` in **every container that receives a `pdf_path` argument** — `api`, `pdf-engine`, and `bom-export`. The `steel-db` service never touches files, so it does not need the mount.

```yaml
services:
  api:
    volumes:
      - uploads_data:/app/uploads

  pdf-engine:
    volumes:
      - uploads_data:/app/uploads   # must match api's mount path exactly

  bom-export:
    volumes:
      - uploads_data:/app/uploads   # writes .xlsx files here too

volumes:
  uploads_data:
```

NestJS passes paths as relative strings (e.g. `uploads/work_abc123.pdf`). Python services resolve these against their own working directory (`/app`), so the volume must be at `/app/uploads` in every container — not a different path.

**No MinIO needed for v1.** A named volume is simpler, has no extra service to run, and is fully sufficient for a single-server deployment. MinIO would only be warranted for horizontal scaling (multiple API containers) or Kubernetes (pods on different nodes) — neither applies here.

**Disk accumulation (known limitation):** No cleanup policy is defined in v1. Every uploaded PDF, working copy, checkpoint, and BOM export remains on disk until manually deleted. On a busy deployment, monitor `docker volume inspect uploads_data` size. A future cleanup job could delete files whose conversationId has no database row (orphan detection), but this is out of scope for v1.

### Tests

```bash
# Run after docker compose up — all must return 200
curl -f http://localhost/api/health  || exit 1
curl -f http://localhost:8001/health || exit 1
curl -f http://localhost:8002/health || exit 1
curl -f http://localhost:8003/health || exit 1

# Check Prisma tables exist
docker exec api-1 node -e "
  const { PrismaClient } = require('@prisma/client');
  const p = new PrismaClient();
  p.conversation.count()
    .then(() => { console.log('ok'); process.exit(0) })
    .catch(e => { console.error(e); process.exit(1) })
"
```

---

## Phase 18 — Page Selection and Checkpoints

### What this phase is

A structural drawing set can have 10, 20, or more pages. The agent processes one page at a time, and the user decides which pages to process and in what order. This phase adds the controls for that workflow.

The **"Annotate page N" button** in the PDF toolbar sends a pre-filled message to the chat for the currently viewed page. The user can edit this before sending — for example, changing it to "Annotate only the columns on page 2".

After completing all members on a page, the agent **automatically** calls `save_page_checkpoint` — it never waits for the user to ask. This happens only when the task was an annotation task (message contained "annotate", "mark up", etc.); pure query or inspect tasks do not trigger a checkpoint. The checkpoint saves the current state of the in-memory annotated document to a persistent file on disk without closing the working document — so annotations continue to accumulate for subsequent pages. The user gets a per-page download link immediately, without waiting for the entire drawing set to be processed.

The **page thumbnail strip** shows all pages at a glance. The ◐ (partial) dot appears as the first annotation is written. The ● (done) dot appears when the checkpoint is saved. Clicking a thumbnail navigates to that page in the viewer.

**Clear page annotations** resets a page to its original state by replacing the page's content stream with the original from the source file — in place, without changing the page count or invalidating references to other pages.

### Self-Verification Pass

After annotating all members on a page and **before** calling `save_page_checkpoint`, the agent performs a self-verification step:

1. Call `rasterize_page` on the annotated working PDF for the current page (at 150 DPI)
2. Pass the rasterized image to the OpenRouter vision model with this prompt:

   > "This is a structural drawing with annotation bars overlaid. Check: (a) are all annotation bars sitting on top of actual structural members (beams or columns)? (b) are there any bars that appear to be on dimension lines, grid lines, or borders instead of members? (c) are there any obvious structural members with no annotation? Reply with: OK if everything looks correct, or list any issues found."

3. If the model replies `"OK"`: proceed to checkpoint immediately.
4. If the model reports issues: emit those issues to the user as a warning message before checkpointing. The agent does **not** automatically re-annotate — it informs the user and lets them decide whether to ask for corrections.

The self-verification step adds one LLM call and one rasterize call per page. It does not block the checkpoint — if verification finds issues, the checkpoint still saves so the user can inspect the state and decide. This makes the verification a **precision audit**, not a gate.

### Checkpoint File Format

The `save_page_checkpoint` tool extracts the current annotated state of a single page into a standalone PDF:

```
File path:   {UPLOAD_DIR}/checkpoint_{conversationId}_page{N}.pdf
               where N is the 0-indexed page number
Example:     uploads/checkpoint_cjld2cyuq0000t3rmniod1foy_page0.pdf

File format: Single-page PDF (standard PDF 1.4+)
             Contains all annotations written so far on that page.
             Page size matches the original drawing page size exactly.
             Embedded as a self-contained PDF — no external references.
```

On subsequent checkpoint saves for the same page (after a redo), the file is overwritten. The path returned in the tool response is the absolute path on disk, which `ChatService` uses to serve the `GET /chat/conversations/:id/pdf/page/:pageNum` download.

**Redo-page confirmation contract:** When the agent detects the user intends to redo a page that has already been checkpointed (i.e. `workingPdfPath` is set and a checkpoint file exists for that page), it must not call `clear_page_annotations` immediately. Instead it emits a normal `agent:token` message: *"Redoing page N will discard the existing checkpoint and reset to the original drawing. Reply 'confirm' to proceed."* The frontend shows this as a regular agent message — no special modal endpoint is needed. The user types "confirm" (or "yes") in the chat; the agent recognises it via the system prompt instruction and then calls `clear_page_annotations` followed by re-annotation. This pattern requires no new socket events or REST endpoints.

### User Flow

1. User views page 2 in the canvas, sees it has members to annotate
2. User clicks "Annotate page 2 ↗" in the toolbar
3. Chat receives: "Annotate all steel members on page 2"
4. Thumbnail for page 2 immediately shows ◐ as first annotation appears
5. Agent finishes and checkpoints — thumbnail shows ● and ⬇ PDF link appears
6. User clicks ⬇ to download just page 2 without waiting for other pages
7. User continues: "Now do page 3, but skip the detail in the bottom right"
8. User later: "Redo page 2 — I think you missed the secondary beams"
9. Agent warns: "Redoing will reset to the original drawing, not the checkpoint. Confirm?"
10. User confirms — agent clears and re-annotates page 2

### Tests

```python
# services/pdf-engine/tests/test_checkpoint.py

def test_checkpoint_file_created_on_disk():
    doc = setup_working_doc("fixtures/clean_cad.pdf")
    r = client.post("/save-checkpoint", json={"pdf_path": doc, "page_num": 0, "member_count": 5})
    assert os.path.exists(r.json()["checkpoint_path"])

def test_working_doc_still_accessible_after_checkpoint():
    doc = setup_working_doc("fixtures/clean_cad.pdf")
    client.post("/save-checkpoint", json={"pdf_path": doc, "page_num": 0, "member_count": 5})
    r = client.post("/annotate", json={"pdf_path": doc, "page_num": 1,
        "x0": 100, "y0": 100, "x1": 400, "y1": 100,
        "color_rgb": [0, 0.4, 0.9], "label_text": "test", "is_hidden": False})
    assert r.status_code == 200


# services/pdf-engine/tests/test_clear_annotations.py

def test_clear_does_not_change_page_count():
    doc = annotate_page("fixtures/clean_cad.pdf", page=0)
    client.post("/clear-page-annotations", json={"pdf_path": doc, "page_num": 0})
    assert get_page_count(doc) == 3

def test_clear_removes_session_drawings():
    doc = annotate_page("fixtures/clean_cad.pdf", page=0)
    original_count = count_coloured_drawings("fixtures/clean_cad.pdf", 0)
    client.post("/clear-page-annotations", json={"pdf_path": doc, "page_num": 0})
    assert count_coloured_drawings(doc, 0) == original_count

def test_clear_preserves_other_pages():
    doc = annotate_page("fixtures/clean_cad.pdf", page=1)
    before = count_coloured_drawings(doc, 1)
    client.post("/clear-page-annotations", json={"pdf_path": doc, "page_num": 0})
    assert count_coloured_drawings(doc, 1) == before

def test_clear_allows_subsequent_annotation():
    doc = annotate_page("fixtures/clean_cad.pdf", page=0)
    client.post("/clear-page-annotations", json={"pdf_path": doc, "page_num": 0})
    r = client.post("/annotate", json={"pdf_path": doc, "page_num": 0,
        "x0": 100, "y0": 200, "x1": 400, "y1": 200,
        "color_rgb": [0, 0.4, 0.9], "label_text": "test", "is_hidden": False})
    assert r.status_code == 200
```

```typescript
// E2E

test('thumbnail shows partial then done status during annotation', async ({ page }) => {
  await uploadAndSelect(page, 'fixtures/sample_singapore.pdf')
  await page.fill('textarea', 'Annotate page 1')
  await page.keyboard.press('Enter')
  await expect(page.locator('[data-testid="page-status-0"]')).toContainText('◐', { timeout: 30000 })
  await expect(page.locator('[data-testid="page-status-0"]')).toContainText('●', { timeout: 90000 })
})

test('per-page download link appears after checkpoint', async ({ page }) => {
  await uploadAnnotateWait(page, 'fixtures/sample_singapore.pdf', 0)
  await expect(page.locator('a[href*="/pdf/page/0"]')).toBeVisible()
})

test('self-verification warning appears in chat when agent finds an issue', async ({ page }) => {
  // uses a fixture PDF that reliably triggers the vision model to flag a misplaced bar
  await uploadAndSelect(page, 'fixtures/misannotated.pdf')
  await page.fill('textarea', 'Annotate page 1')
  await page.keyboard.press('Enter')
  // verification warning should appear before or alongside the checkpoint confirmation
  await expect(page.locator('.message-agent')).toContainText(
    /verify|check|issue|confirm/i, { timeout: 120000 }
  )
})
```

---

## Phase 19 — Drawing-Agnostic Mode and Singapore Profile Library

### What this phase is

The original system tried to match every member's profile against a seeded database before annotating. If the profile was not in the database, the annotation would fail. This is wrong for two reasons: it makes the system brittle for any non-standard drawing, and it forces an artificial dependency where profile enrichment (mass data) blocks a core feature (drawing on the PDF).

This phase decouples annotation from profile lookup. The agent now annotates using whatever text the schedule provides — whether that is "UB 203x133x25", "150x6 FLAT BAR", or "CUSTOM-SECTION-XYZ". The profile database is queried afterwards as optional enrichment. If a match is found, mass data is added to the BOM. If not, the BOM row still exists with the raw designation and blank mass fields.

The steel database is also expanded with profiles commonly used in Singapore structural practice. Many Singapore buildings use Japanese H-sections alongside British standard UB/UC sections and hollow sections. The seed database now covers the complete BS 4-1 UB and UC ranges, BS EN 10219 hollow sections (RHS, SHS, CHS), JIS H-sections, flat plates, angles, and channels — giving good coverage without pretending to be exhaustive.

Singapore mark code prefixes are added to the system prompt so the agent recognises `SB`, `SC`, `MB`, `KB`, `BR`, `LB`, `TRUSS` etc. as schedule codes rather than profile designations. `TRUSS` members are annotated as a single span with a note pointing to the truss schedule rather than attempting to break them into components.

### User Flow

1. Drawing uses all mark codes — agent recognises them and resolves from schedule
2. Schedule has a profile the database knows — BOM row includes mass data
3. Schedule has a custom fabrication — BOM row records the raw text, leaves mass blank
4. Member is labelled TRUSS-1A — annotated as single span, BOM notes "refer to truss schedule"
5. User sees an honest BOM: known profiles have masses, unknown ones are flagged for manual entry

### Tests

```python
# services/pdf-engine/tests/test_drawing_agnostic.py

def test_annotation_completes_when_profile_not_in_db():
    result = annotate_pipeline("fixtures/custom_profile.pdf", page=0)
    assert result["annotated"] is True
    assert result["bom_item"]["designation"] == "CUSTOM-SECTION-XYZ"
    assert result["bom_item"]["mass_kg_per_m"] is None

def test_truss_annotated_as_single_span():
    result = annotate_pipeline("fixtures/truss_drawing.pdf", page=0, mark="TRUSS-1A")
    assert result["bom_item"]["member_type"] == "TRUSS"
    assert result["bom_item"]["mass_kg_per_m"] is None
    assert "truss schedule" in result["bom_item"]["notes"].lower()


# services/steel-db/tests/test_fuzzy_match.py

def test_exact_match_returns_high_confidence():
    r = query_profile("UB 203x133x25")
    assert r["found"] is True
    assert r["match_confidence"] == "high"
    assert r["match_warning"] is None

def test_similar_profiles_not_confused():
    r25 = query_profile("UB 203x133x25")
    r30 = query_profile("UB 203x133x30")
    assert r25["profile"]["mass_kg_per_m"] != r30["profile"]["mass_kg_per_m"]

def test_low_confidence_match_includes_warning():
    r = query_profile("UB203/133")
    if r["found"] and r["match_confidence"] == "low":
        assert r["match_warning"] is not None

def test_mark_code_returns_not_found():
    assert query_profile("SB1")["found"] is False

def test_japanese_h_section_matched():
    r = query_profile("H-300x300x10x15")
    assert r["found"] is True
    assert r["match_confidence"] in ("high", "medium")

def test_rhs_matched():
    assert query_profile("RHS 150x100x6")["found"] is True

def test_full_ub_range_seeded():
    for d in ["UB 127x76x13", "UB 457x191x67", "UB 914x419x388"]:
        assert query_profile(d)["found"] is True, f"Missing: {d}"

def test_full_uc_range_seeded():
    for d in ["UC 152x152x23", "UC 254x254x73", "UC 356x406x634"]:
        assert query_profile(d)["found"] is True, f"Missing: {d}"
```

---

## Phase 20 — BOM Validation

### What this phase is

The BOM (Bill of Materials) is the primary deliverable — it is what the QS uses for procurement and cost estimation. A wrong BOM is worse than no BOM because errors may not be caught until materials arrive on site.

**Excel structure — one flat table, one sheet named "BOM":**

| Column | Header | Notes |
|---|---|---|
| A | Mark | Member mark code (e.g. SB1) or blank if no code |
| B | Profile | Section designation (e.g. UB 203x133x25) |
| C | Length (m) | Unit length in metres, 3 decimal places |
| D | Qty | Integer multiplier — defaults to **1**; the user edits this in Excel after export |
| E | Total Length (m) | C × D, 3 decimal places |
| F | Mass/m (kg) | Mass per metre from steel DB; blank if unknown |
| G | Total Mass (kg) | E × F, 1 decimal place; blank if F is blank |
| H | Notes | BOM validation warnings, profile match warnings, or "refer to truss schedule" |

Row 1 is a bold header. Rows are sorted: beams first (SB/MB/LB), then columns (SC/KC), then bracing (BR), then others, then trusses last. No subtotals, no merged cells — flat table only so the QS can filter and sort freely in Excel.

**Qty source rule** — The agent does not attempt to determine quantity from the drawing. Qty is always written as `1` for every row on export. The QS is responsible for adjusting quantities in Excel. This is intentional: a structural drawing may show only one instance of a member but note "TYP." (typical), and inferring replication count from visual cues would risk silent under- or over-counting on a procurement document.

This phase adds validation of every row before the Excel file is written. The validation catches arithmetic inconsistencies that happen when the agent calculates totals incorrectly or when the LLM rounds numbers differently across tool calls. Specifically: total length must equal unit length times multiplier, total mass must equal total length times mass per metre.

All corrections and warnings are written into the Notes column (H) in the Excel file. The user does not need to run the validation manually — it happens automatically on every export.

### BomItem Dataclass

```python
# services/bom-export/models.py
from dataclasses import dataclass, field
from typing import Optional

@dataclass
class BomItem:
    mark:            Optional[str]   # member mark code, e.g. "SB1"; None if no code
    designation:     str             # section profile, e.g. "UB 203x133x25"
    length_m:        float           # unit length in metres, 3 dp
    multiplier:      int = 1         # quantity — always 1 on agent export; QS edits in Excel
    total_length_m:  float = 0.0     # length_m × multiplier — recomputed by validation
    mass_per_m:      Optional[float] = None   # kg/m from steel DB; None if unknown
    total_mass_kg:   Optional[float] = None   # total_length_m × mass_per_m; None if mass unknown
    notes:           str = ""        # validation warnings or "Refer to truss schedule"
```

`make_bom_item` in tests is a factory that creates a `BomItem` with sensible defaults and any overridden fields.

### How BOM data is collected (Option C — structured data at annotation time)

The `annotate_member` Python endpoint embeds a `bom_item` object in its response (see the `annotate_member` tool spec). NestJS stores the full tool call result — including `bom_item` — in the `toolCalls` JSON field of the `Message` row at the time of annotation. No separate accumulation step is needed and the agent never calls an `export_bom` tool.

When `GET /chat/conversations/:id/bom` is hit, NestJS runs `collectBomItems(conversationId)`:

1. Load all `ASSISTANT` messages for the conversation from the DB
2. For each message, iterate `toolCalls`
3. Keep entries where `tool === "annotate_member"` AND `result?.bom_item` is present AND `error` is falsy
4. Map each to a `BomItem`: `{ mark, designation, length_m, mass_per_m }` from `result.bom_item`, `multiplier: 1`, `total_length_m = length_m * 1`
5. POST the list to `bom-export` service `POST /export-bom` → receive `.xlsx` bytes
6. Stream response to client with headers:
   ```
   Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet
   Content-Disposition: attachment; filename="BOM_{conversationId}.xlsx"
   ```

The `agent:message_done { hasDownloads: true }` event is emitted after any turn where at least one `annotate_member` call succeeded — signalling the frontend to show the BOM download button without the user needing to ask.

### User Flow

1. Agent annotates members — every `annotate_member` response includes `bom_item` with structured data
2. NestJS stores `bom_item` inside `toolCalls` JSON automatically at write time
3. After annotation turn, `agent:message_done { hasDownloads: true }` → download button appears
4. User clicks "BOM Excel" — `GET /bom` → NestJS walks history → collects all `result.bom_item` from successful `annotate_member` calls → POSTs to bom-export service → validation runs → Excel streamed back
5. User opens Excel, sees correctly calculated totals, any flagged rows in Notes column

### Tests

```python
# services/bom-export/tests/test_validation.py

def test_total_length_corrected():
    item = make_bom_item(length_m=5.0, multiplier=4, total_length_m=15.0)
    repaired, warnings = validate_and_repair_bom_item(item, 0)
    assert repaired.total_length_m == pytest.approx(20.0)
    assert any("total_length_m" in w for w in warnings)

def test_total_mass_corrected():
    item = make_bom_item(total_length_m=20.0, mass_per_m=25.1, total_mass_kg=400.0)
    repaired, warnings = validate_and_repair_bom_item(item, 0)
    assert repaired.total_mass_kg == pytest.approx(502.0, rel=0.01)

def test_zero_length_flagged():
    _, warnings = validate_and_repair_bom_item(make_bom_item(length_m=0.0), 0)
    assert any("length_m" in w for w in warnings)

def test_zero_multiplier_set_to_one():
    repaired, _ = validate_and_repair_bom_item(make_bom_item(multiplier=0), 0)
    assert repaired.multiplier == 1

def test_missing_designation_flagged():
    _, warnings = validate_and_repair_bom_item(make_bom_item(designation="unknown"), 0)
    assert any("Designation" in w for w in warnings)

def test_valid_item_produces_no_warnings():
    item = make_bom_item(length_m=5.0, multiplier=4, total_length_m=20.0,
        mass_per_m=25.1, total_mass_kg=502.0, designation="UB 203x133x25")
    _, warnings = validate_and_repair_bom_item(item, 0)
    assert warnings == []

def test_warnings_written_to_notes_column():
    repaired, _ = validate_and_repair_bom_item(make_bom_item(length_m=0.0, notes=""), 0)
    assert "[BOM VALIDATION]" in repaired.notes

def test_excel_has_correct_column_headers():
    wb = export_bom([make_bom_item(designation="UB 203x133x25")])
    ws = wb["BOM"]
    headers = [ws.cell(1, c).value for c in range(1, 9)]
    assert headers == ["Mark", "Profile", "Length (m)", "Qty",
                       "Total Length (m)", "Mass/m (kg)", "Total Mass (kg)", "Notes"]

def test_trusses_sorted_last():
    items = [
        make_bom_item(mark="TRUSS-1A", designation="TRUSS"),
        make_bom_item(mark="SB1",      designation="UB 203x133x25"),
    ]
    wb = export_bom(items)
    ws = wb["BOM"]
    assert ws.cell(2, 1).value == "SB1"
    assert ws.cell(3, 1).value == "TRUSS-1A"

def test_unknown_mass_leaves_total_mass_blank():
    item = make_bom_item(designation="CUSTOM-SECTION", mass_per_m=None)
    wb = export_bom([item])
    ws = wb["BOM"]
    assert ws.cell(2, 7).value is None  # column G total mass
```

```typescript
// apps/api/src/chat/__tests__/chat.service.test.ts

test('collectBomItems extracts bom_item from successful annotate_member calls', async () => {
  const conv = await service.createConversation()
  await service.saveAssistantMessage(conv.id, 'Done.', [{
    tool: 'annotate_member',
    args: { label_text: 'SB1 | UB 203x133x25 | L: 5.00m', page_num: 0 },
    result: {
      annotated: true, label_text: 'SB1 | UB 203x133x25 | L: 5.00m', page_num: 0,
      bom_item: { mark: 'SB1', designation: 'UB 203x133x25', length_m: 5.0, mass_per_m: 25.1 }
    },
    durationMs: 100, error: undefined
  }], 'openrouter')
  const items = await service.collectBomItems(conv.id)
  expect(items).toHaveLength(1)
  expect(items[0].mark).toBe('SB1')
  expect(items[0].designation).toBe('UB 203x133x25')
  expect(items[0].length_m).toBe(5.0)
  expect(items[0].mass_per_m).toBe(25.1)
  expect(items[0].multiplier).toBe(1)
})

test('collectBomItems skips failed annotate_member calls', async () => {
  const conv = await service.createConversation()
  await service.saveAssistantMessage(conv.id, 'Failed.', [{
    tool: 'annotate_member', args: {}, result: null, durationMs: 50, error: '422'
  }], 'openrouter')
  const items = await service.collectBomItems(conv.id)
  expect(items).toHaveLength(0)
})

test('collectBomItems skips non-annotate_member tool calls', async () => {
  const conv = await service.createConversation()
  await service.saveAssistantMessage(conv.id, 'Done.', [{
    tool: 'get_page_count', args: {}, result: { page_count: 3 }, durationMs: 20, error: undefined
  }], 'openrouter')
  const items = await service.collectBomItems(conv.id)
  expect(items).toHaveLength(0)
})

test('collectBomItems returns empty list when no annotations exist', async () => {
  const conv = await service.createConversation()
  const items = await service.collectBomItems(conv.id)
  expect(items).toEqual([])
})
```

---

## Phase 21 — UX Fixes

### What this phase is

Three production bugs that directly impact the user experience.

**Race condition on upload.** The user uploads a PDF and immediately types a message. The message handler reads the conversation from the database to get the `pdfPath`, but the upload write might not have committed yet. The agent starts with `pdfPath: null` and cannot open the drawing. The fix disables the chat input while the upload is in flight and validates `pdfPath` is set on the server before starting the agent.

**PDF triggers download manager.** The PDF endpoint serves the file with `Content-Disposition: attachment`, which Internet Download Manager and browser download interceptors intercept. The PDF never loads in the canvas — instead a download prompt appears. The fix serves the PDF with `Content-Disposition: inline` and loads it in PDF.js via a blob URL rather than a direct API URL. This keeps the PDF inside the browser.

**Agent annotates at wrong coordinates.** When the OpenRouter vision model performs spatial grounding on a rasterized drawing, it identifies member positions in image pixel coordinates. The `annotate_member` tool expects PDF point coordinates. Without an explicit coordinate transform, the agent calls `annotate_member` without x0/y0/x1/y1, getting 422 errors on every call. The fix injects the pixel-to-PDF-point transform matrix into the vision prompt and requires `snap_vector_in_bbox` to be called first to obtain exact coordinates before annotating.

### User Flow

1. User uploads PDF — chat input greys out with "uploading…" hint
2. Upload completes — chat input re-enables
3. User sends first message — pdfPath is guaranteed to be set
4. PDF loads and renders in the canvas without triggering download manager
5. Agent annotates members — no 422 errors, annotations appear at the correct positions on the drawing

### Tests

```typescript
// E2E

test('chat input disabled while PDF uploading', async ({ page }) => {
  await page.route('**/conversations/*/upload', async route => {
    await new Promise(r => setTimeout(r, 2000))
    await route.continue()
  })
  await page.goto('http://localhost')
  await page.click('button:has-text("+ New")')
  await page.locator('input[type="file"]').setInputFiles('fixtures/sample.pdf')
  await expect(page.locator('textarea')).toBeDisabled()
  await expect(page.locator('textarea')).toBeEnabled({ timeout: 5000 })
})

test('PDF loads in canvas without triggering download', async ({ page }) => {
  page.on('download', () => { throw new Error('Unexpected download triggered') })
  await uploadAndSelect(page, 'fixtures/sample.pdf')
  await expect(page.locator('canvas')).toBeVisible({ timeout: 10000 })
})

test('agent calls snap_vector before annotate_member', async () => {
  const calls   = await runAgentOnFixture('clean_cad.pdf', 'Annotate page 1')
  const snapIdx = calls.findIndex(t => t.tool === 'snap_vector_in_bbox')
  const annIdx  = calls.findIndex(t => t.tool === 'annotate_member')
  expect(snapIdx).toBeGreaterThan(-1)
  expect(snapIdx).toBeLessThan(annIdx)
})

test('annotate_member args always include all coordinate fields', async () => {
  const calls = await runAgentOnFixture('clean_cad.pdf', 'Annotate page 1')
  for (const call of calls.filter(t => t.tool === 'annotate_member')) {
    expect(call.args.x0).toBeDefined()
    expect(call.args.y0).toBeDefined()
    expect(call.args.x1).toBeDefined()
    expect(call.args.y1).toBeDefined()
    expect(call.args.label_text).toBeDefined()
  }
})

test('scale not found makes agent ask user rather than defaulting', async ({ page }) => {
  await uploadAndSelect(page, 'fixtures/no_scale_text.pdf')
  await page.fill('textarea', 'Annotate page 1')
  await page.keyboard.press('Enter')
  await expect(page.locator('.chat-bubble-agent')).toContainText(/scale/i, { timeout: 30000 })
})
```

---

## Phase 22 — Error Handling & Logging

### What this phase is

Every error in the system — expected or unexpected — must be caught and logged. Nothing swallows errors silently. No gatekeeping: every error, warning, and informational event is logged regardless of severity or context — the Logger is agnostic.

**Log format** — all console output uses a single structured JSON format:

```json
{
  "level": "error",
  "timestamp": "2026-05-03T00:00:00.000Z",
  "context": "AgentService",
  "message": "Tool call failed after retry",
  "conversationId": "clxyz123",
  "stack": "Error: connect ECONNREFUSED ...\n    at ..."
}
```

`conversationId` is always included — set to `null` when not available (e.g. startup errors, process-level exceptions). `context` is the class or module name. `stack` is the full error stack trace.

**A single `Logger` utility** — one class wraps `console.log(JSON.stringify(...))`. Every service injects it. No `console.error` / `console.warn` calls appear anywhere in the codebase directly — all logging goes through `Logger`.

---

### Error categories, catch sites, and behaviour

#### 1 — LLM call failures (OpenRouter)
**Where caught:** `LlmService.call()` — wraps every `fetch()` call.
**What counts:** HTTP 4xx/5xx, network timeout, response body that is not valid JSON, missing `choices[0]`.
**Behaviour:** log `{ level: "error", context: "LlmService", message: "OpenRouter call failed", status, body, conversationId }`, then throw so the ReAct loop catches it and stops.

#### 2 — Python service failures (pdf-engine, steel-db, bom-export)
**Where caught:** each MCP client (`PdfEngineClient`, `SteelDbClient`, `BomExportClient`) — wraps every HTTP call.
**What counts:** connection refused, timeout, HTTP 5xx, response body not valid JSON.
**Behaviour:** log and throw on the first failure. The ReAct loop's retry handler catches the throw, retries once, and if it fails again logs `{ level: "error", context: "AgentService", message: "Tool call failed after retry", tool, attempt: 2, conversationId }` and feeds a failure observation to the LLM.

#### 3 — ReAct loop errors
**Where caught:** `AgentService.run()` — wraps the entire loop in a `try/catch`.
**What counts:**
- `stripFencesAndParse` throws (malformed JSON in `<tool_call>`) → log at `"warn"` level, skip that tool call, continue loop.
- `MAX_ITERATIONS` hit → log at `"warn"` level `{ context: "AgentService", message: "MAX_ITERATIONS reached", iterations, conversationId }`, emit warning token to user, exit loop.
- Any other unhandled throw inside the loop → log at `"error"` level with full stack, exit loop.

#### 4 — Upload errors (413, 422, 409)
**Where caught:** `ChatController.upload()`.
**Behaviour:** log at `"error"` level with full context — no error is too "expected" to skip logging: `{ context: "ChatController", message: "Upload rejected", statusCode, reason, filename, conversationId }`. Stack trace included if an exception was thrown; omitted if the rejection was a pre-check (size/page limit).

#### 5 — Database errors (Prisma)
**Where caught:** every `prisma.*` call is wrapped in a try/catch in `ChatService` and `AgentService`.
**Behaviour:** log `{ level: "error", context: "ChatService", message: "Database error", operation, conversationId, stack }` then rethrow as a NestJS `InternalServerErrorException` so the HTTP layer returns 500.

#### 6 — WebSocket errors
**Where caught:** `ChatGateway` — handle `handleDisconnect` and any emission errors.
**What counts:** client disconnects mid-stream (agent is still running), failure to join a room, any `socket.emit()` that throws.
**Behaviour:** every socket event is logged. Mid-stream disconnect: log `{ level: "error", context: "ChatGateway", message: "Client disconnected mid-stream", socketId, conversationId }`. The agent loop continues and its emissions are caught per-call — each failed emission logs `{ level: "error", context: "ChatGateway", message: "Emit failed", event, socketId, error }` rather than being silently dropped. Room join failures log at `"error"` with the full stack.

#### 7 — Python service unhandled exceptions
**Where caught:** FastAPI exception handler registered at app startup in each Python service.
**What counts:** any unhandled exception that reaches the framework — unexpected ValueError, AttributeError, PyMuPDF internal error, out-of-memory, etc.
**Behaviour:**
```python
# services/pdf-engine/main.py
import traceback, sys
from fastapi import Request
from fastapi.responses import JSONResponse

@app.exception_handler(Exception)
async def global_exception_handler(request: Request, exc: Exception):
    print(
        f"[ERROR] Unhandled exception on {request.method} {request.url.path}\n"
        f"{traceback.format_exc()}",
        file=sys.stderr, flush=True
    )
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})
```
Every endpoint that can raise a domain-specific error (e.g., bad bbox, missing page) also has its own `try/except` that prints the traceback and returns the appropriate 4xx before the global handler fires.

#### 8 — Unhandled promise rejections and uncaught exceptions (process level)
**Where caught:** `main.ts` — registered at app bootstrap:
```typescript
process.on('unhandledRejection', (reason) => {
  logger.error({ context: 'Process', message: 'Unhandled rejection', stack: String(reason) })
})
process.on('uncaughtException', (err) => {
  logger.error({ context: 'Process', message: 'Uncaught exception', stack: err.stack })
  process.exit(1)  // crash fast — let Docker/PM2 restart
})
```
`uncaughtException` always exits the process. `unhandledRejection` logs and continues.

---

### Rules for developers

**Core rule: no error is gatekept. Every error is logged, always, with no exceptions.**

1. **Every `async` function that calls an external resource (HTTP, DB, file system) must have a `try/catch`.** An empty `catch` block is a bug.
2. **No bare `throw` without a prior `logger.error(...)` call at the catch site.** Log first, then rethrow.
3. **No "expected" errors skip logging.** 413, 422, 409, validation errors, parse failures — all logged. An error being "expected" does not make it invisible.
4. **Stack trace always included.** Every log entry that originates from a `catch (err)` block must include `stack: err instanceof Error ? err.stack : String(err)`. Never omit the stack because the error "seems minor".
5. **TypeScript: use `Logger` (which wraps `console.log(JSON.stringify(...))`).** Do not call `console.log` / `console.error` / `console.warn` directly in application code — `Logger` ensures every entry is valid JSON with a `timestamp` field.
6. **Python: use `print(..., file=sys.stderr)` with `traceback.format_exc()`.** Every `except` block in the Python services must print the full traceback to stderr: `print(f"[ERROR] {context}: {e}\n{traceback.format_exc()}", file=sys.stderr, flush=True)`. Do not use `pass` or `...` in an except block.
7. **`conversationId` is always passed down the call stack and included in every log entry where available.**
8. **Do not swallow errors in socket emission.** Wrap every `socket.emit(...)` in a try/catch and log any throw — socket.io may silently fail on a disconnected socket in some versions.

### Tests

```typescript
// apps/api/src/logger/__tests__/logger.test.ts

test('outputs valid JSON to console', () => {
  const spy = jest.spyOn(console, 'log')
  logger.error({ context: 'Test', message: 'boom', conversationId: 'abc' })
  const parsed = JSON.parse(spy.mock.calls[0][0])
  expect(parsed.level).toBe('error')
  expect(parsed.context).toBe('Test')
  expect(parsed.conversationId).toBe('abc')
  expect(parsed.timestamp).toBeDefined()
})

test('conversationId is null when not provided', () => {
  const spy = jest.spyOn(console, 'log')
  logger.error({ context: 'Test', message: 'startup error' })
  const parsed = JSON.parse(spy.mock.calls[0][0])
  expect(parsed.conversationId).toBeNull()
})

// apps/api/src/llm/__tests__/llm.service.test.ts

test('logs and throws on OpenRouter 500', async () => {
  mockFetch.mockResolvedValueOnce({ ok: false, status: 500, json: async () => ({}) })
  const logSpy = jest.spyOn(logger, 'error')
  await expect(service.call([])).rejects.toThrow()
  expect(logSpy).toHaveBeenCalledWith(expect.objectContaining({ context: 'LlmService' }))
})

// apps/api/src/agent/__tests__/agent.service.test.ts

test('malformed tool_call JSON is logged as warn and skipped', async () => {
  mockLlm.call
    .mockResolvedValueOnce({ text: '<tool_call>NOT JSON</tool_call>' })
    .mockResolvedValueOnce({ text: 'Done.' })
  const warnSpy = jest.spyOn(logger, 'warn')
  await agent.run({ ...opts, userMessage: 'test' })
  expect(warnSpy).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/parse/i) }))
  expect(mockTools.execute).not.toHaveBeenCalled()
})

test('tool call retry: logs error after second failure', async () => {
  mockLlm.call.mockResolvedValue({ text: '<tool_call>{"tool":"get_page_count","args":{}}</tool_call>' })
  mockTools.execute.mockRejectedValue(new Error('ECONNREFUSED'))
  const errorSpy = jest.spyOn(logger, 'error')
  await agent.run({ ...opts, userMessage: 'test' })
  expect(errorSpy).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/retry/) }))
})

test('prisma error is logged and rethrows as 500', async () => {
  mockPrisma.conversation.findUnique.mockRejectedValue(new Error('DB down'))
  const errorSpy = jest.spyOn(logger, 'error')
  await expect(service.getConversation('abc')).rejects.toThrow()
  expect(errorSpy).toHaveBeenCalledWith(expect.objectContaining({ context: 'ChatService' }))
})
```

---

## Running Tests

```bash
# Python — unit and integration
pip install pytest pytest-cov httpx
pytest services/pdf-engine/tests/ -v --cov=. --cov-report=term-missing
pytest services/steel-db/tests/   -v
pytest services/bom-export/tests/ -v

# TypeScript — unit
cd apps/api
pnpm test --coverage

# TypeScript CI (used in CI pipeline — Jest only, no Playwright)
# Add to apps/api/package.json scripts: "test:ci": "jest --passWithNoTests --forceExit"
cd apps/api
pnpm test:ci

# E2E — requires full stack running
cd apps/web
pnpm playwright install
pnpm playwright test --reporter=html
```

---

## CI Pipeline

```yaml
name: Test
on: [push, pull_request]

jobs:
  python:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with: { python-version: '3.11' }
      - run: pip install fastapi uvicorn pymupdf pdfplumber pillow rapidfuzz openpyxl python-dotenv pytest pytest-cov httpx
      - run: pytest services/pdf-engine/tests/ services/steel-db/tests/ services/bom-export/tests/ -v

  typescript:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: '20' }
      - run: npm i -g pnpm && cd apps/api && pnpm install && pnpm test:ci

  e2e:
    runs-on: ubuntu-latest
    needs: [python, typescript]
    steps:
      - uses: actions/checkout@v4
      - run: docker compose up -d && sleep 15
      - run: cd apps/web && pnpm install && pnpm playwright install && pnpm playwright test
```

---

## Tool Schema Reference

Full request/response schemas for all 14 tools exposed to the ReAct agent. All tools are HTTP endpoints on the Python pdf-engine microservice unless stated otherwise. All JSON fields are required unless marked `optional`.

The agent calls tools via `<tool_call>{"tool":"toolName","args":{...}}</tool_call>` and receives responses wrapped in `<observation tool="toolName">{json}</observation>`.

---

### `get_page_count`

**Endpoint:** `POST /get-page-count`

**Request:**
```json
{ "pdf_path": "uploads/work_abc123.pdf" }
```

**Response:**
```json
{ "page_count": 3 }
```

**Errors:** `404` if `pdf_path` does not exist on disk.

---

### `rasterize_page`

**Endpoint:** `POST /rasterize-page`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0,
  "dpi": 150
}
```
`dpi` is optional; defaults to `150`. Valid range: 72–300.

**Response:**
```json
{ "png_b64": "<base64-encoded PNG string>" }
```

The PNG is the full page at the requested DPI. The agent passes `png_b64` to OpenRouter as a vision content block to identify schedule pages and member positions.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` is out of range.

---

### `snap_vector_in_bbox`

**Endpoint:** `POST /snap-vector-in-bbox`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0,
  "bbox_pts": [100.0, 320.0, 500.0, 340.0]
}
```
`bbox_pts`: `[x0, y0, x1, y1]` in PDF points.

**Response (member found):**
```json
{
  "x0": 100.0,
  "y0": 330.0,
  "x1": 460.0,
  "y1": 330.0,
  "length_pts": 360.0,
  "line_style": "solid",
  "segment_count": 1
}
```
`line_style`: `"solid"` or `"dashed"`. `segment_count`: number of path segments assembled into this span (≥ 1).

**Response (no vector found — raster page):**
```json
null
```

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range or `bbox_pts` malformed.

---

### `annotate_member`

**Endpoint:** `POST /annotate`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0,
  "x0": 100.0,
  "y0": 330.0,
  "x1": 460.0,
  "y1": 330.0,
  "color_rgb": [0, 0.4, 0.9],
  "label_text": "SB1 | UB 203x133x25 | L: 5.00m",
  "is_hidden": false
}
```
`color_rgb`: `[R, G, B]` with values 0–1. Use `[0, 0.4, 0.9]` (steel blue) for all member annotations. `is_hidden`: if `true`, the highlight bar is drawn with a dashed pattern.

**Response:**
```json
{
  "annotated": true,
  "label_text": "SB1 | UB 203x133x25 | L: 5.00m",
  "page_num": 0,
  "bom_item": {
    "mark": "SB1",
    "designation": "UB 203x133x25",
    "length_m": 5.000,
    "mass_per_m": 25.1
  }
}
```

`bom_item.mark` is `null` if the member has no schedule code (labelled directly with a profile). `bom_item.mass_per_m` is `null` if the profile is not in the steel database. The Python service must resolve mass from the steel-db at annotation time and embed it here — NestJS stores the entire result in the `toolCalls` JSON field of the `Message` row and never needs to query the steel-db again for BOM export.

**Errors:** `404` if `pdf_path` not found; `422` if coordinates are outside the page bounds or `page_num` is out of range.

---

### `get_drawing_scale`

**Endpoint:** `POST /scale`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0
}
```

**Response (scale found):**
```json
{
  "scale_ratio": 0.01,
  "scale_text": "1:100",
  "method": "text",
  "needs_vision": false
}
```
`scale_ratio`: dimensionless multiplier. At 1:100, `scale_ratio = 0.01`. `method`: `"text"` (found in title block) or `"scalebar"` (measured from a graphical scale bar). `needs_vision: false` always when a scale is found.

**Response (scale not found):**
```json
{
  "scale_ratio": null,
  "scale_text": null,
  "method": null,
  "needs_vision": true
}
```
When `needs_vision` is `true`, the agent must call `detect_scales_on_page` as the vision fallback.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range.

---

### `find_text`

**Endpoint:** `POST /find-text`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "search_text": "SB1"
}
```
Searches all pages. Case-sensitive exact match.

**Response:**
```json
{
  "total": 2,
  "results": [
    {
      "page_num": 2,
      "bbox": [120.0, 400.0, 145.0, 412.0],
      "context": "SB1  UB 203x133x25  5000mm  4",
      "line_bbox": [100.0, 398.0, 595.0, 414.0]
    }
  ]
}
```
`bbox`: tight bbox around the matched text. `context`: the full typeset line containing the match. `line_bbox`: bbox of the entire typeset line. `results` is sorted by `page_num`.

**Errors:** `404` if `pdf_path` not found.

---

### `read_page_text`

**Endpoint:** `POST /read-page-text`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 2
}
```

**Response:**
```json
{
  "page_num": 2,
  "line_count": 47,
  "structured_lines": [
    { "text": "BEAM SCHEDULE", "bbox": [100.0, 50.0, 300.0, 62.0], "font_size": 12.0 },
    { "text": "SB1  UB 203x133x25  5000mm  4", "bbox": [100.0, 80.0, 595.0, 92.0], "font_size": 8.0 }
  ]
}
```
`structured_lines` uses PyMuPDF's typeset line groupings — words on the same baseline belong to the same line. Not capped — all lines on the page are returned.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range.

---

### `extract_table`

**Endpoint:** `POST /extract-table`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 2,
  "bbox_pts": [100.0, 80.0, 595.0, 400.0]
}
```
`bbox_pts`: `[x0, y0, x1, y1]` bounding the table region.

**Response:**
```json
{
  "headers": ["Mark", "Profile", "Length", "Qty"],
  "rows": [
    ["SB1", "UB 203x133x25", "5000mm", "4"],
    ["SB2", "UB 254x146x31", "7200mm", "2"]
  ]
}
```
`headers`: first row of the table. `rows`: subsequent rows. Each row is an array of strings, one per column. Empty cells are `""`.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range or `bbox_pts` malformed; `422` with `{ "error": "no_table_found" }` if no table structure is detected in the bbox.

---

### `pts_to_realworld`

**Endpoint:** `POST /pts-to-realworld`

**Request:**
```json
{
  "length_pts": 360.0,
  "scale_ratio": 0.01
}
```
`scale_ratio` may be `null` to explicitly request the unknown-scale response.

**Response (scale known):**
```json
{
  "length_m": 5.0,
  "length_mm": 5000,
  "scale_unknown": false
}
```

**Response (scale unknown):**
```json
{
  "length_m": null,
  "length_mm": null,
  "scale_unknown": true
}
```
When `scale_unknown` is `true`, the agent asks the user what scale applies. It never defaults to any scale.

**Errors:** `422` if `length_pts` is negative.

---

### `save_page_checkpoint`

**Endpoint:** `POST /save-checkpoint`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0,
  "member_count": 7
}
```
`member_count`: number of members annotated on this page. Informational — stored in the response but not used by the file.

**Response:**
```json
{
  "checkpoint_path": "uploads/checkpoint_abc123_page0.pdf",
  "page_num": 0,
  "member_count": 7
}
```
`checkpoint_path`: absolute path on disk. Overwrites any previous checkpoint for the same page.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range.

---

### `clear_page_annotations`

**Endpoint:** `POST /clear-page-annotations`

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0
}
```

**Response:**
```json
{
  "cleared": true,
  "page_num": 0
}
```
Replaces the page's content stream with the original from the source file. Does not change the page count, page size, or any other pages. The working document remains open and usable — subsequent annotation calls on the same page start fresh.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range.

---

### `inspect_region`

**Endpoint:** `POST /inspect-region` on the **pdf-engine** service (`:8001`).

**Request:**
```json
{
  "pdf_path": "uploads/work_abc123.pdf",
  "page_num": 0,
  "bbox_pts": [100.0, 300.0, 500.0, 400.0]
}
```

**Response:**
```json
{
  "cropped_png_b64": "<base64-encoded PNG at 300 DPI>",
  "text_blocks": [
    { "text": "SB1", "x0": 120.0, "y0": 310.0, "x1": 138.0, "y1": 320.0, "font_size": 8.0 }
  ],
  "line_segments": [
    { "x0": 100.0, "y0": 330.0, "x1": 460.0, "y1": 330.0, "stroke_width": 0.5 }
  ]
}
```

All coordinates are in PDF points, clipped to the requested bbox. `font_size` is approximate; `stroke_width` is 0 for hairlines.

**Transmission chain:** `PdfEngineClient` receives `cropped_png_b64` from the Python response. `AgentService` (a) includes the base64 string in the `agent:tool_done` socket event under `result.cropped_png_b64` so the frontend can render a preview in `ToolCallCard`, and (b) injects the decoded image bytes as an OpenRouter vision content block in the next `LlmService.call()` — the model sees the cropped image visually alongside the structured `text_blocks` and `line_segments` in the observation.

**Errors:** `404` if `pdf_path` not found; `422` if `page_num` out of range or `bbox_pts` malformed.

---

### `detect_scales_on_page`

**Endpoint:** `POST /detect-scales-on-page` on the **pdf-engine** service (`:8001`). Implemented in Phase 15; returns `501` stub until then.

**Request:**
```json
{
  "png_b64": "<base64-encoded PNG of the rasterized page>",
  "page_num": 0
}
```
`png_b64` comes from `rasterize_page`. `page_num` is used for coordinate normalisation only.

**Response:**
```json
[
  { "bbox": [0, 0, 2384, 1684], "scale_ratio": 0.01,  "scale_text": "1:100", "method": "text" },
  { "bbox": [1500, 1200, 2384, 1684], "scale_ratio": 0.05, "scale_text": "1:20", "method": "text" }
]
```
Each element represents one scale region. `bbox` is `[x0, y0, x1, y1]` in PDF points; a full-page scale uses `[0, 0, pageWidth, pageHeight]`. `scale_ratio` is `null` for NTS regions. Returns `[]` if no scale indicators are found.

**Errors:** `422` if `png_b64` is not valid base64 or is not a PNG. `501` during Phase 8 (stub not yet implemented).

---

### `export_bom`

**Endpoint:** `POST /export-bom` on the **bom-export** service (`:8003`).

**Request:**
```json
{
  "conversation_id": "cjld2cyuq0000t3rmniod1foy",
  "items": [
    {
      "mark": "SB1",
      "designation": "UB 203x133x25",
      "length_m": 5.0,
      "multiplier": 1,
      "total_length_m": 5.0,
      "mass_per_m": 25.1,
      "total_mass_kg": 125.5,
      "notes": ""
    }
  ]
}
```
`items` is an array of `BomItem` objects. `mark` is `optional` (null if no mark code). `mass_per_m` and `total_mass_kg` are `optional` (omit if unknown). Validation and arithmetic correction run on every item before the Excel file is written.

**Response:**
```json
{
  "file_path": "uploads/bom_cjld2cyuq0000t3rmniod1foy.xlsx",
  "row_count": 12,
  "warnings": ["Row 3: total_length_m corrected from 15.0 to 20.0"]
}
```
`warnings` is an array of human-readable correction messages. NestJS reads `file_path` and serves the file via `GET /chat/conversations/:id/bom` as an `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet` download.

**Errors:** `422` if `items` is empty or any required field is missing; `500` if the Excel library fails to write.

---
