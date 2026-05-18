import { useEffect, useRef, useState } from 'react'

interface Props {
  open:     boolean
  onClose:  () => void
  onUpload: (file: File, pdfType: 'vector' | 'raster') => void
}

export function UploadDialog({ open, onClose, onUpload }: Props) {
  const [file,    setFile]    = useState<File | null>(null)
  const [pdfType, setPdfType] = useState<'vector' | 'raster'>('vector')
  const fileRef               = useRef<HTMLInputElement>(null)

  // Reset state each time the dialog opens
  useEffect(() => {
    if (open) { setFile(null); setPdfType('vector') }
  }, [open])

  // Close on Escape
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    setFile(e.target.files?.[0] ?? null)
    e.target.value = ''
  }

  function handleSubmit() {
    if (!file) return
    onUpload(file, pdfType)
    onClose()
  }

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog" role="dialog" aria-modal="true" onClick={e => e.stopPropagation()}>
        <div className="dialog-header">
          <h2 className="dialog-title">Upload Drawing</h2>
          <button className="dialog-close" onClick={onClose} aria-label="Close">×</button>
        </div>

        <div className="dialog-body">
          <div className="dialog-field">
            <label className="dialog-label">Drawing type</label>
            <div className="segmented-control">
              <button
                className={`seg-btn ${pdfType === 'vector' ? 'seg-btn--active' : ''}`}
                onClick={() => setPdfType('vector')}
                type="button"
              >
                CAD / Vector
              </button>
              <button
                className={`seg-btn ${pdfType === 'raster' ? 'seg-btn--active' : ''}`}
                onClick={() => setPdfType('raster')}
                type="button"
              >
                Scanned / Raster
              </button>
            </div>
          </div>

          <div className="dialog-field">
            <label className="dialog-label">PDF file</label>
            <div className="file-pick-row">
              <input
                ref={fileRef}
                type="file"
                accept=".pdf"
                hidden
                onChange={handleFileChange}
              />
              <button className="btn-file-pick" onClick={() => fileRef.current?.click()} type="button">
                Choose file
              </button>
              <span className="file-pick-name">
                {file ? file.name : 'No file chosen'}
              </span>
            </div>
          </div>
        </div>

        <div className="dialog-footer">
          <button className="btn-cancel" onClick={onClose} type="button">Cancel</button>
          <button
            className="btn-upload-confirm"
            onClick={handleSubmit}
            disabled={!file}
            type="button"
          >
            Upload
          </button>
        </div>
      </div>
    </div>
  )
}
