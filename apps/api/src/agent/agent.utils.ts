/**
 * Strip markdown code fences from a string, then parse as JSON.
 * LLMs often wrap JSON in ```json ... ``` even when instructed not to.
 */
export function stripFencesAndParse(raw: string): unknown {
  // Strip markdown code fences
  let stripped = raw
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()

  // LLMs sometimes output trailing garbage after the JSON object/array (e.g. `}]`)
  // Find the real end of the top-level JSON value and truncate there
  const firstChar = stripped[0]
  if (firstChar === '{' || firstChar === '[') {
    const closing = firstChar === '{' ? '}' : ']'
    const lastClose = stripped.lastIndexOf(closing)
    if (lastClose !== -1) stripped = stripped.slice(0, lastClose + 1)
  }

  return JSON.parse(stripped)
}

const BINARY_FIELDS = new Set(['png_b64', 'cropped_png_b64', 'xlsx_b64', 'image_b64'])

/**
 * Remove large binary fields from a tool result before feeding it back
 * as an <observation> text block, keeping context window usage bounded.
 * Augments special result shapes with agent-guidance hints.
 */
export function safeObservation(result: unknown): string {
  if (result === null || result === undefined) return 'null'

  const cleaned = stripBinary(result)

  // Inject guidance hints for special result shapes
  if (typeof cleaned === 'object' && cleaned !== null) {
    const obj = cleaned as Record<string, unknown>

    if (obj.scale_unknown === true) {
      obj['_hint'] = 'SCALE_UNKNOWN — Ask the user what scale applies before calling pts_to_realworld.'
    }

    if (obj.needs_vision === true) {
      obj['_hint'] =
        'SCALE_NOT_FOUND_IN_TITLE_BLOCK — Search the read_page_text result (call it if you have not yet) for any "1 : N" or "1:N" pattern. When you find one, set scale_ratio = 1/N and USE IT IMMEDIATELY. Do NOT ask the user for confirmation. Do NOT call detect_scales_on_page (not implemented).'
    }
  }

  const json = JSON.stringify(cleaned)

  // Cap large observations so read_page_text doesn't flood the context window.
  // 8000 chars fits ~60-80 text blocks — enough to find all mark codes on a typical page.
  const MAX_OBS = 8000
  if (json.length > MAX_OBS) {
    return json.slice(0, MAX_OBS) + '... [TRUNCATED — use find_text to search for specific values]"}'
  }

  return json
}

// ---------------------------------------------------------------------------
// Schedule line parser
// ---------------------------------------------------------------------------

export interface ScheduleLineResult {
  confident: boolean
  profile: string | null
  length_mm: number | null
  qty: number | null
}

// Matches common Singapore structural steel profile notations
const PROFILE_RE =
  /\b((?:UB|UC|UBP|RHS|SHS|CHS|PFC|EA|UA|HP|H|W|WF|HEB|HEA|IPE|TUB)\s*[\d]+(?:[Xx×\-][\d.]+)*(?:\s*mm)?)\b/i

// Lengths: explicit suffix (mm/m/cm) or bare 3-5 digit number in plausible mm range (500–99999)
const LENGTH_MM_RE  = /\b(\d+(?:\.\d+)?)\s*mm\b/i
const LENGTH_M_RE   = /\b(\d+(?:\.\d+)?)\s*m\b/i
const LENGTH_CM_RE  = /\b(\d+(?:\.\d+)?)\s*cm\b/i
const LENGTH_BARE_RE = /\b([5-9]\d{2,3}|\d{5})\b/   // 500–99999 — bare mm value

// Quantity: last standalone integer on the line (often a NOs/count column)
const QTY_RE = /\b(\d{1,4})\s*(?:nos?\.?|pcs?\.?|no\.?)?\s*$/i

/**
 * Extract profile, length_mm and qty from a single schedule row string.
 * Returns `confident: false` when fewer than two fields could be parsed,
 * indicating the caller should not rely on the result blindly.
 */
export function parseScheduleLine(line: string, _markCode: string): ScheduleLineResult {
  const profile = (line.match(PROFILE_RE)?.[1]?.trim()) ?? null

  let length_mm: number | null = null
  const mmMatch = line.match(LENGTH_MM_RE)
  if (mmMatch) {
    length_mm = parseFloat(mmMatch[1])
  } else {
    const mMatch = line.match(LENGTH_M_RE)
    if (mMatch) {
      length_mm = Math.round(parseFloat(mMatch[1]) * 1000)
    } else {
      const cmMatch = line.match(LENGTH_CM_RE)
      if (cmMatch) {
        length_mm = Math.round(parseFloat(cmMatch[1]) * 10)
      } else {
        // Bare number — only accept if no profile was found in the same token range
        const bareMatch = line.match(LENGTH_BARE_RE)
        if (bareMatch) {
          length_mm = parseInt(bareMatch[1], 10)
        }
      }
    }
  }

  const qtyMatch = line.match(QTY_RE)
  const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : null

  const fieldsFound = [profile, length_mm, qty].filter(v => v !== null).length
  return { confident: fieldsFound >= 2, profile, length_mm, qty }
}

function stripBinary(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripBinary)
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([k]) => !BINARY_FIELDS.has(k))
        .map(([k, v]) => [k, stripBinary(v)]),
    )
  }
  return value
}
