import { useState } from 'react'
import type { ToolCallRecord } from '../types/api'
import { AnnotationAnimationCard } from './AnnotationAnimationCard'

interface Props {
  toolCall: ToolCallRecord & { result: Record<string, unknown> | null }
  isLast:  boolean
  onReject?: () => void
}

const TOOL_LABELS: Record<string, string> = {
  get_page_count:          'Counting pages',
  rasterize_page:          'Rasterizing page',
  get_drawing_scale:       'Detecting scale',
  snap_vector_in_bbox:     'Snapping vector',
  annotate_member:         'Annotating member',
  save_page_checkpoint:    'Saving checkpoint',
  find_text:               'Searching text',
  read_page_text:          'Reading page text',
  detect_scales_on_page:   'Detecting scale regions',
  inspect_region:          'Inspecting region',
  pts_to_realworld:        'Converting units',
  export_bom:              'Exporting BOM',
  clear_page_annotations:  'Clearing annotations',
  vision_scan_marks:       'Scanning marks (vision)',
  find_members_by_pattern: 'Finding members',
  extract_table:           'Extracting table',
  annotate_raster_page:    'Annotating page (raster)',
  get_all_lines:           'Reading all lines',
  init_working_copy:       'Initialising working copy',
}

export function ToolCallCard({ toolCall, isLast, onReject }: Props) {
  const [expanded, setExpanded] = useState(false)
  const running   = toolCall.result === null && !toolCall.error
  const label     = TOOL_LABELS[toolCall.tool] ?? toolCall.tool
  const annotated = toolCall.tool === 'annotate_member' && toolCall.result?.annotated === true

  return (
    <div
      className={`tool-card ${running ? 'tool-card--running' : ''} ${toolCall.error ? 'tool-card--error' : ''}`}
      onClick={() => !running && setExpanded(e => !e)}
      style={{ cursor: running ? 'default' : 'pointer' }}
    >
      <div className="tool-card-header">
        <span className="tool-card-icon">
          {running ? '⟳' : toolCall.error ? '✗' : '✓'}
        </span>
        <span className="tool-card-label">{label}</span>
        {!running && (
          <span className="tool-card-duration">
            {toolCall.error ? toolCall.error : `${toolCall.durationMs}ms`}
          </span>
        )}
        {running && <span className="tool-card-running">running…</span>}

        {/* Wrong-line button — only for successfully annotated members */}
        {annotated && onReject && (
          <button
            className="tool-card-reject"
            title="Wrong line — ask AI to retry"
            onClick={e => { e.stopPropagation(); onReject() }}
          >
            Wrong line
          </button>
        )}
      </div>

      {/* Vision image from inspect_region */}
      {typeof toolCall.result?.cropped_png_b64 === 'string' && (
        <img
          className="tool-card-image"
          src={`data:image/png;base64,${toolCall.result.cropped_png_b64}`}
          alt="Region crop"
        />
      )}

      {/* Annotation animation for annotate_member */}
      {toolCall.tool === 'annotate_member' && (() => {
        const a = toolCall.args as Record<string, number | string>
        const status =
          running                    ? 'animating' :
          toolCall.result?.annotated ? 'done'      : 'skipped'
        return (
          <AnnotationAnimationCard
            x0={Number(a.x0)} y0={Number(a.y0)}
            x1={Number(a.x1)} y1={Number(a.y1)}
            labelText={String(a.label_text ?? '')}
            pageNum={Number(a.page_num ?? 0)}
            status={status}
          />
        )
      })()}

      {expanded && !running && (
        <div className="tool-card-body">
          <pre>{JSON.stringify({ args: toolCall.args, result: toolCall.result }, null, 2)}</pre>
        </div>
      )}
    </div>
  )
}
