import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/TextLayer.css'
import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Download, ZoomIn, ZoomOut } from 'lucide-react'
import { Button } from './ui/button'
import { Loading } from './Common'
import { api } from '../services/api'
import { save } from '../utils/format'
import type { Row } from '../types'
pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()
function escapeHTML(s: string) {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
export function Viewer({
  d,
  page,
  go,
  quote,
}: {
  d: Row
  page: number
  go: (n: number) => void
  quote: string
}) {
  const [total, count] = useState(1),
    [zoom, set] = useState(1),
    [width, setWidth] = useState(420),
    box = useRef<HTMLDivElement>(null)
  const query = useQuery({
    queryKey: ['preview', d.id],
    queryFn: async () => {
      let data: Blob = (await api.get('/documents/' + d.id + '/preview', { responseType: 'blob' }))
        .data
      if (data.type.includes('json')) {
        const { url } = JSON.parse(await data.text())
        const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
        if (!r.ok) throw Error('Preview link expired')
        data = await r.blob()
      }
      return data
    },
    staleTime: Infinity,
    gcTime: 0,
  })
  const [url, source] = useState('')
  useEffect(() => {
    if (query.data) {
      const u = URL.createObjectURL(query.data)
      source(u)
      return () => URL.revokeObjectURL(u)
    }
  }, [query.data])
  useEffect(() => {
    const observer = new ResizeObserver(([r]) =>
      setWidth(Math.max(220, Math.floor(r.contentRect.width))),
    )
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [])
  return (
    <section className="viewer">
      <div className="controls">
        <Button
          variant="ghost"
          size="icon"
          disabled={page <= 1}
          aria-label="Previous page"
          onClick={() => go(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <b>
          {page} / {total}
        </b>
        <Button
          variant="ghost"
          size="icon"
          disabled={page >= total}
          aria-label="Next page"
          onClick={() => go(page + 1)}
        >
          <ChevronRight />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={zoom <= 0.6}
          aria-label="Zoom out"
          onClick={() => set((z) => z - 0.2)}
        >
          <ZoomOut />
        </Button>
        <button onClick={() => set(1)} title="Fit page">
          {Math.round(zoom * 100)}%
        </button>
        <Button
          variant="ghost"
          size="icon"
          disabled={zoom >= 2}
          aria-label="Zoom in"
          onClick={() => set((z) => z + 0.2)}
        >
          <ZoomIn />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          disabled={!query.data}
          aria-label="Download original"
          onClick={() => save(query.data!, d.filename)}
        >
          <Download />
        </Button>
      </div>
      <div ref={box} className="paper">
        {url ? (
          d.mime === 'application/pdf' ? (
            <Document
              file={url}
              onLoadSuccess={(pdf) => {
                count(pdf.numPages)
                if (page > pdf.numPages) go(1)
              }}
              error="Unable to render this PDF"
            >
              <Page
                pageNumber={page}
                width={width * zoom}
                renderAnnotationLayer={false}
                customTextRenderer={({ str }) => {
                  const t = escapeHTML(str)
                  return quote &&
                    str.trim().length > 2 &&
                    quote.toLowerCase().includes(str.trim().toLowerCase())
                    ? '<mark>' + t + '</mark>'
                    : t
                }}
              />
            </Document>
          ) : (
            <img alt="Original scan" style={{ width: width * zoom, maxWidth: 'none' }} src={url} />
          )
        ) : (
          <Loading query={query} />
        )}
      </div>
      {quote && (
        <div className="quote">
          Page {page} · {quote}
        </div>
      )}
    </section>
  )
}
