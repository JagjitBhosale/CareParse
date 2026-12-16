import { parentPort, workerData } from 'node:worker_threads'
import { PDFParse } from 'pdf-parse'

import { createWorker } from 'tesseract.js'
import english from '@tesseract.js-data/eng'
let ocr, parser
async function recognize(bytes, page) {
  const png = Buffer.from(bytes)
  ocr ??= await createWorker('eng', 1, {
    langPath: english.langPath,
    gzip: true,
    cacheMethod: 'none',
  })
  return { page, method: 'OCR', content: (await ocr.recognize(png)).data.text }
}
try {
  const pages = []
  if (workerData.mime === 'application/pdf') {
    parser = new PDFParse({ data: new Uint8Array(workerData.data), isEvalSupported: false })
    const info = await parser.getInfo()
    if (info.total > 30) throw Error('PAGE_LIMIT')
    for (const p of (await parser.getText()).pages) {
      if (p.text.trim()) pages.push({ page: p.num, method: 'PDF', content: p.text })
      else {
        const shot = await parser.getScreenshot({
          partial: [p.num],
          desiredWidth: 1450,
          imageDataUrl: false,
        })
        pages.push(await recognize(shot.pages[0].data, p.num))
      }
    }
  } else pages.push(await recognize(workerData.data, 1))
  if (pages.reduce((s, p) => s + p.content.length, 0) > 160000) throw Error('TEXT_LIMIT')
  parentPort.postMessage({ pages })
} catch (e) {
  parentPort.postMessage({
    error: ['TEXT_LIMIT', 'PAGE_LIMIT'].includes(e.message) ? e.message : 'UNREADABLE',
  })
} finally {
  await parser?.destroy()
  await ocr?.terminate()
}
