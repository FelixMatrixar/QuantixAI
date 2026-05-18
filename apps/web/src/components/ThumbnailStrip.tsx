interface CheckpointStatus {
  done:    Set<number>  // fully checkpointed pages (0-indexed)
  partial: Set<number>  // annotated but not checkpointed
}

interface Props {
  numPages:  number
  current:   number          // 1-indexed
  status:    CheckpointStatus
  pageUrls:  (page: number) => string
  onSelect:  (page: number) => void  // 1-indexed
}

function statusDot(page: number, status: CheckpointStatus): string {
  const i = page - 1
  if (status.done.has(i))    return '●'
  if (status.partial.has(i)) return '◐'
  return '○'
}

export function ThumbnailStrip({ numPages, current, status, pageUrls, onSelect }: Props) {
  return (
    <div className="thumbnail-strip">
      {Array.from({ length: numPages }, (_, i) => i + 1).map(page => (
        <div
          key={page}
          className={`thumbnail ${page === current ? 'thumbnail--active' : ''}`}
          onClick={() => onSelect(page)}
        >
          <div className="thumbnail-status">{statusDot(page, status)}</div>
          <div className="thumbnail-num">p{page}</div>
          {status.done.has(page - 1) && (
            <a
              href={pageUrls(page - 1)}
              download
              className="thumbnail-download"
              onClick={e => e.stopPropagation()}
              aria-label={`Download page ${page}`}
            >
              ↓
            </a>
          )}
        </div>
      ))}
    </div>
  )
}
