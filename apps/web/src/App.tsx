import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { SignedIn, SignedOut, useAuth } from '@clerk/clerk-react'
import { ConversationList } from './components/ConversationList'
import { ChatPanel }        from './components/ChatPanel'
import { ChatInput }        from './components/ChatInput'
import { PdfViewer }        from './components/PdfViewer'
import { ThumbnailStrip }   from './components/ThumbnailStrip'
import { useSocket }        from './hooks/useSocket'
import { api, setAuthToken } from './api/client'
import { SignInPage }       from './pages/SignInPage'
import type { Conversation, Message, ToolCallRecord, LineSegment, OcrDetection } from './types/api'
import type { DrawingBbox } from './types/drawing'
import './styles/app.css'

interface StreamingState {
  toolCalls:   (ToolCallRecord & { result: Record<string, unknown> | null })[]
  text:        string
  isThinking:  boolean
}

export function App() {
  const { getToken } = useAuth()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId,      setActiveId]      = useState<string | null>(null)
  const [messages,      setMessages]      = useState<Message[]>([])
  const [streaming,     setStreaming]      = useState<StreamingState | null>(null)
  const [disabled,      setDisabled]      = useState(false)
  const [drawingBbox,   setDrawingBbox]   = useState<DrawingBbox | null>(null)
  const [numPages,      setNumPages]      = useState(0)
  const [checkpoints,   setCheckpoints]   = useState<Set<number>>(new Set())
  const [uploadError,   setUploadError]   = useState<string | null>(null)

  const [pdfVersion,       setPdfVersion]       = useState(0)
  const [currentViewPage,  setCurrentViewPage]  = useState(1)
  const [refExampleStatus, setRefExampleStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const refExampleInputRef = useRef<HTMLInputElement>(null)
  const uploadFileInputRef  = useRef<HTMLInputElement>(null)

  const activeConv = conversations.find(c => c.id === activeId) ?? null
  const pdfUrl     = activeId ? `${api.getPdfUrl(activeId)}?v=${pdfVersion}` : undefined
  const bomUrl     = activeId ? api.getBomUrl(activeId) : undefined

  const hasAnnotations = useMemo(() =>
    messages.some(msg =>
      (msg.toolCalls as any[] | null)?.some(tc =>
        (tc.tool === 'annotate_member'      && tc.result?.annotated === true) ||
        (tc.tool === 'annotate_raster_page' && (tc.result?.annotated_count ?? 0) > 0)
      )
    ) ?? false,
    [messages]
  )

  // Load conversations on mount — fetch token first to avoid 401
  useEffect(() => {
    getToken()
      .then(t => { if (t) setAuthToken(t) })
      .then(() => api.listConversations())
      .then(setConversations)
      .catch(console.error)
  }, [])

  // Load messages when active conversation changes
  useEffect(() => {
    if (!activeId) { setMessages([]); return }
    api.getConversation(activeId)
      .then(conv => setMessages((conv.messages ?? []) as Message[]))
      .catch(console.error)
    setCheckpoints(new Set())
    setPdfVersion(0)
  }, [activeId])

  // WebSocket
  useSocket(activeId, {
    onThinking: () => {
      setDisabled(true)
      setStreaming({ toolCalls: [], text: '', isThinking: true })
    },
    onToolCall: ({ tool, args, index }) => {
      setStreaming(s => s ? {
        ...s,
        toolCalls: [
          ...s.toolCalls.slice(0, index),
          { tool, args: args as Record<string, unknown>, result: null, durationMs: 0 },
        ],
      } : s)
    },
    onToolDone: record => {
      setStreaming(s => s ? {
        ...s,
        toolCalls: s.toolCalls.map((tc, i) =>
          i === record.index ? { ...tc, result: record.result as Record<string, unknown> | null, durationMs: record.durationMs, error: record.error } : tc,
        ),
      } : s)
    },
    onToken: token => {
      setStreaming(s => s ? { ...s, text: s.text + token, isThinking: false } : s)
    },
    onMessageDone: _message => {
      setStreaming(null)
      setDisabled(false)
      // Reload full messages from server to get persisted IDs
      if (activeId) {
        api.getConversation(activeId)
          .then(conv => setMessages((conv.messages ?? []) as Message[]))
          .catch(console.error)
      }
    },
    onPdfUpdated: () => {
      setPdfVersion(v => v + 1)
    },
    onCheckpoint: ({ pageNum }) => {
      setCheckpoints(prev => new Set([...prev, pageNum]))
    },
  })

  function handleNew() {
    setActiveId(null)
  }

  async function handleFileSelected(file: File) {
    const conv = await api.createConversation('vector')
    setConversations(prev => [conv, ...prev])
    setActiveId(conv.id)
    await uploadToConv(conv.id, file)
  }

  async function handleDelete(id: string) {
    await api.deleteConversation(id)
    setConversations(prev => prev.filter(c => c.id !== id))
    if (activeId === id) setActiveId(null)
  }

  async function handleSend(content: string, bbox: DrawingBbox | null) {
    if (!activeId) return
    await api.sendMessage(activeId, content, bbox ?? undefined)
    setDrawingBbox(null)
  }

  function handleOpenUpload() {
    uploadFileInputRef.current?.click()
  }

  async function handleSamplePdf(filename: string) {
    setUploadError(null)
    try {
      const response = await fetch(`/samples/${filename}`)
      if (!response.ok) throw new Error('Failed to load sample PDF')
      const blob = await response.blob()
      const file = new File([blob], filename, { type: 'application/pdf' })
      const conv = await api.createConversation('vector')
      setConversations(prev => [conv, ...prev])
      setActiveId(conv.id)
      await uploadToConv(conv.id, file)
    } catch (err: any) {
      setUploadError(err.message ?? 'Failed to load sample PDF')
    }
  }

  async function uploadToConv(id: string, file: File) {
    setUploadError(null)
    try {
      await api.uploadPdf(id, file)
      const conv = await api.getConversation(id)
      setConversations(prev => prev.map(c => c.id === id ? { ...c, ...conv } : c))
    } catch (err: any) {
      setUploadError(err.message ?? 'Upload failed')
    }
  }

  async function handleRejectAnnotation(toolCall: ToolCallRecord) {
    if (!activeId) return
    const a = toolCall.args as Record<string, unknown>
    const pageNum  = Number(a.page_num ?? 0)
    const mark     = String(a.label_text ?? '').split(' - ')[0]
    const x0 = Number(a.x0); const y0 = Number(a.y0)
    const x1 = Number(a.x1); const y1 = Number(a.y1)
    const msg = `The annotation for ${mark} on page ${pageNum + 1} used the wrong line (x0=${x0}, y0=${y0}, x1=${x1}, y1=${y1}). Please clear page ${pageNum + 1} and re-annotate, avoiding that line.`
    await api.sendMessage(activeId, msg)
  }

  async function handleAnnotatePage(pageNum: number) {
    if (!activeId) return
    const message = `Annotate and measure page ${pageNum} for me`
    await api.sendMessage(activeId, message, drawingBbox ?? undefined)
    setDrawingBbox(null)
  }

  const handleBboxChange = useCallback((bbox: DrawingBbox | null) => {
    setDrawingBbox(bbox)
  }, [])

  const handleFetchLines = useCallback(async (): Promise<LineSegment[]> => {
    if (!activeId) return []
    const result = await api.getLines(activeId, currentViewPage - 1)
    return result.lines
  }, [activeId, currentViewPage])

  const handleFetchOcr = useCallback(async (): Promise<OcrDetection[]> => {
    if (!activeId) return []
    const result = await api.getRasterOcr(activeId, currentViewPage - 1)
    return result.detections
  }, [activeId, currentViewPage])

  async function handleReferenceExample(file: File) {
    setRefExampleStatus('saving')
    try {
      await api.uploadReferenceExample(file)
      setRefExampleStatus('saved')
      setTimeout(() => setRefExampleStatus('idle'), 3000)
    } catch {
      setRefExampleStatus('error')
      setTimeout(() => setRefExampleStatus('idle'), 3000)
    }
  }

  const SAMPLES = [
    { file: 'Framing_Plan.pdf',          name: 'Framing Plan',  accent: '#10b981', bg: '#0a1f15' },
    { file: 'L_Shaped_Framing_Plan.pdf', name: 'L-Shaped Plan', accent: '#f59e0b', bg: '#1f1505' },
    { file: 'Roof_Framing_Plan.pdf',     name: 'Roof Plan',     accent: '#8b5cf6', bg: '#130b28' },
  ]

  return (
    <>
      <SignedOut><SignInPage /></SignedOut>
      <SignedIn>
    <div className="app-layout">
      <input
        ref={uploadFileInputRef}
        type="file"
        accept=".pdf"
        hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) handleFileSelected(f); e.target.value = '' }}
      />

      <ConversationList
        conversations={conversations}
        activeId={activeId}
        onSelect={setActiveId}
        onDelete={handleDelete}
        onNew={handleNew}
      >
        <div className="ref-example-slot">
          <input
            ref={refExampleInputRef}
            type="file"
            accept="image/png,image/jpeg"
            hidden
            onChange={e => { const f = e.target.files?.[0]; if (f) handleReferenceExample(f); e.target.value = '' }}
          />
          <button
            className={`ref-example-btn${refExampleStatus === 'saved' ? ' ref-example-btn--saved' : refExampleStatus === 'error' ? ' ref-example-btn--error' : ''}`}
            onClick={() => refExampleInputRef.current?.click()}
            disabled={refExampleStatus === 'saving'}
            title="Upload a correctly annotated example image — the AI will study it before every session"
          >
            {refExampleStatus === 'saving' ? 'Saving…' : refExampleStatus === 'saved' ? 'Example saved' : refExampleStatus === 'error' ? 'Upload failed' : 'Set reference example'}
          </button>
        </div>
      </ConversationList>

      <main className="app-main">
        {activeConv?.workingPdfPath ? (
          <div className="viewer-area">
            <PdfViewer
              pdfUrl={pdfUrl ?? null}
              onBboxChange={handleBboxChange}
              onPageCount={setNumPages}
              onAnnotatePage={handleAnnotatePage}
              onPageChange={setCurrentViewPage}
              jumpToPage={currentViewPage}
            />
            <ThumbnailStrip
              numPages={numPages}
              current={currentViewPage}
              status={{ done: checkpoints, partial: new Set() }}
              pageUrls={page => api.getPageUrl(activeId!, page)}
              onSelect={setCurrentViewPage}
            />
          </div>
        ) : (
          <div className="app-home">
            <div className="home-content">
              <div className="home-heading">
                <div className="home-q-mark">
                  <span className="home-q-mark-letter">Q</span>
                </div>
                <div>
                  <h2 className="home-title">Steel takeoffs in two minutes</h2>
                  <p className="home-sub">Upload a structural PDF or try a sample drawing</p>
                </div>
              </div>

              {uploadError && (
                <p className="home-error">{uploadError}</p>
              )}

              <div className="home-cards-wrap">
                {SAMPLES.map(s => (
                  <button
                    key={s.file}
                    className="home-card"
                    onClick={() => handleSamplePdf(s.file)}
                    disabled={disabled}
                  >
                    <div className="home-card-thumb" style={{ background: s.bg }}>
                      <svg viewBox="0 0 100 80" xmlns="http://www.w3.org/2000/svg" className="home-card-svg">
                        <rect x="8" y="8" width="84" height="64" rx="2" fill="none" stroke={s.accent} strokeWidth="1" opacity="0.3"/>
                        <line x1="8" y1="28" x2="92" y2="28" stroke={s.accent} strokeWidth="2" opacity="0.8"/>
                        <line x1="8" y1="48" x2="92" y2="48" stroke={s.accent} strokeWidth="2" opacity="0.8"/>
                        <line x1="30" y1="8" x2="30" y2="72" stroke={s.accent} strokeWidth="1" opacity="0.4"/>
                        <line x1="70" y1="8" x2="70" y2="72" stroke={s.accent} strokeWidth="1" opacity="0.4"/>
                        <rect x="14" y="24" width="12" height="8" rx="1" fill={s.accent} opacity="0.7"/>
                        <rect x="54" y="44" width="12" height="8" rx="1" fill={s.accent} opacity="0.7"/>
                      </svg>
                    </div>
                    <div className="home-card-label">{s.name}</div>
                  </button>
                ))}

                <button
                  className="home-card home-card--upload"
                  onClick={() => uploadFileInputRef.current?.click()}
                  disabled={disabled}
                >
                  <div className="home-card-thumb home-card-thumb--upload">
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" width="36" height="36">
                      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                      <polyline points="17 8 12 3 7 8"/>
                      <line x1="12" y1="3" x2="12" y2="15"/>
                    </svg>
                  </div>
                  <div className="home-card-label">Upload your own</div>
                </button>
              </div>
            </div>
          </div>
        )}
      </main>

      <div className="chat-area">
        <ChatPanel
          messages={messages}
          streaming={streaming}
          onSuggestion={content => handleSend(content, null)}
          onRejectAnnotation={handleRejectAnnotation}
        />

        {hasAnnotations && activeId && (
          <div className="downloads-bar">
            <a href={pdfUrl} target="_blank" rel="noopener" className="btn-dl">
              Annotated PDF ↓
            </a>
            <a href={bomUrl} download className="btn-dl btn-dl--primary">
              BOM Excel ↓
            </a>
          </div>
        )}
        <ChatInput
          onSend={handleSend}
          onOpenUpload={handleOpenUpload}
          onClearDrawing={() => setDrawingBbox(null)}
          disabled={disabled}
          drawingBbox={drawingBbox}
          uploadError={uploadError}
        />
      </div>
    </div>
      </SignedIn>
    </>
  )
}
