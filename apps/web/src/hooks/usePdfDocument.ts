import { useState, useEffect } from 'react'

interface UsePdfDocumentResult {
  pdfDoc: any | null
  numPages: number
  error: string | null
}

export function usePdfDocument(
  pdfUrl: string | null,
  onPageCount: (n: number) => void
): UsePdfDocumentResult {
  const [pdfDoc, setPdfDoc] = useState<any>(null)
  const [numPages, setNumPages] = useState(0)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!pdfUrl) {
      setPdfDoc(null)
      setNumPages(0)
      setError(null)
      return
    }

    let cancelled = false

    import('pdfjs-dist')
      .then(({ getDocument }) => {
        return getDocument(pdfUrl).promise
      })
      .then(doc => {
        if (cancelled) return
        setPdfDoc(doc)
        setNumPages(doc.numPages)
        onPageCount(doc.numPages)
        setError(null)
      })
      .catch(err => {
        if (cancelled) return
        setError(`Failed to load PDF: ${err.message}`)
        setPdfDoc(null)
        setNumPages(0)
      })

    return () => {
      cancelled = true
    }
  }, [pdfUrl, onPageCount])

  return { pdfDoc, numPages, error }
}

// Made with Bob
