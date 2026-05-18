# Qtix AI — Notebooks

Evaluation and demonstration notebooks for the Qtix AI structural steel takeoff system.

---

## Files

| File | Purpose |
|------|---------|
| `agent_flow.ipynb` | ReAct agent demo + full evaluation pipeline against 100 generated PDFs |
| `generate_samples.py` | Generates the 100 stratified synthetic PDF dataset with ground truth CSVs |
| `generated_samples/` | Output folder — PDFs + 3 ground truth CSVs (created by `generate_samples.py`) |
| `eval_results_cache.json` | Agent run cache — auto-created by Section 11, resumable |
| `eval_report.csv` | Full metrics export — created by Section 17 |

---

## Quick Start

### 1. Install dependencies

```bash
pip install jupyter pymupdf pandas numpy matplotlib requests python-dotenv
```

### 2. Generate the 100-PDF evaluation dataset

```bash
cd /opt/fe
python notebooks/generate_samples.py
```

Output in `notebooks/generated_samples/`:
- `generated_plan_001.pdf` … `generated_plan_100.pdf` — synthetic structural drawings
- `pdf_index.csv` — one row per PDF (drawing type, complexity, legibility, etc.)
- `members_truth.csv` — ground truth member annotations (mark, length, type, bbox)
- `scales_truth.csv` — ground truth scale per page (ratio, detection difficulty)

### 3. Start Jupyter (on VPS — SSH with port forwarding first)

On your local machine:
```bash
ssh -L 8888:localhost:8888 root@144.202.50.22
```

On the VPS:
```bash
cd /opt/fe
jupyter notebook --no-browser --port=8888 notebooks/agent_flow.ipynb
```

Open the token URL printed in the terminal in your local browser.

### 4. Run the notebook

Run cells **top to bottom**. Key sections:

| Section | What it does |
|---------|-------------|
| 0 | Imports, config — set `N_EVAL_PDFS` here (default: 100) |
| 1–4 | Tool definitions, LLM client, ReAct loop |
| 5 | Single PDF demo run (smoke test) |
| 6–9 | BOM helper, trace inspector, cost reference |
| 10 | Load ground truth CSVs |
| 11 | **Run agent on all PDFs** — resumable, cached to `eval_results_cache.json` |
| 12 | Parse predictions into DataFrames |
| 13 | Precision / Recall / F1 / Length MAE / MAPE |
| 14 | Sliced analysis by drawing type, complexity, legibility, scale difficulty |
| 15 | Failure mode analysis — missed, hallucinated, wrong-length members |
| 16 | **Before / After visualisation** — 5 random PDFs side-by-side |
| 17 | Full report markdown + export to `eval_report.csv` |

---

## Configuration

All tunable parameters are in **Section 0** of the notebook:

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENROUTER_MODEL` | `google/gemini-3.0-flash` | Model used for all LLM calls |
| `N_EVAL_PDFS` | `100` | How many PDFs to evaluate (set lower for a quick check) |
| `VIZ_N` | `5` | PDFs to visualise in Section 16 |
| `VIZ_ZOOM` | `1.5` | Render resolution for visualisation (higher = sharper) |
| `LENGTH_TOL` | `0.05` | Length match tolerance — 5% error threshold |

The model and API key are read from `apps/api/.env`:
```
OPENROUTER_API_KEY=sk-or-...
OPENROUTER_MODEL=google/gemini-3.0-flash   # optional override
PYTHON_PDF_ENGINE_URL=http://localhost:8001
```

---

## Dataset Design

The 100 synthetic PDFs are **stratified** across:

| Dimension | Values |
|-----------|--------|
| Drawing type | `framing_plan`, `elevation`, `detail`, `roof`, `floor` |
| Complexity | `simple`, `medium`, `complex` |
| Building shape | `rect`, `l-shape` |
| Text legibility | `clear`, `small`, `overlapping` |
| Scale | `1:50`, `1:100`, `1:200`, `1:500` |
| Scale difficulty | `obvious` (70%), `subtle` (20%), `missing` (10%) |
| Pages per PDF | 1 (70%), 2 (20%), 3 (10%) |

Members include beams (B), columns (C), braces (BR), purlins (P), rafters (R) with real section designations (UC, UB, RHS, PFC series).

---

## Metrics

| Metric | Definition |
|--------|-----------|
| **Precision** | `TP / (TP + FP)` — of members the agent annotated, how many were real |
| **Recall** | `TP / (TP + FN)` — of real members, how many the agent found |
| **F1** | Harmonic mean of precision and recall |
| **Length MAE** | Mean absolute error in metres for matched members |
| **Length MAPE** | Mean absolute percentage error for matched members |

A member is considered matched when `(pdf_id, page_num, mark)` agrees between prediction and ground truth. Length match requires `|pred − gt| / gt < 5%`.

---

## Requirements

- Python 3.10+
- PDF Engine running on port 8001 (part of the Qtix backend)
- `OPENROUTER_API_KEY` set in `apps/api/.env`
