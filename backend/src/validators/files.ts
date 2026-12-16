import { Failure } from '../utils/http.js'
import { env } from '../config/env.js'
import sharp from 'sharp'
export async function validateFile(data: Buffer, type: string) {
  if (!data.length || data.length > env.MAX_FILE_SIZE_MB * 1048576)
    throw new Failure(413, 'Invalid file size')
  if (
    type === 'application/pdf' &&
    data.subarray(0, 5).toString() === '%PDF-' &&
    data.subarray(-2048).includes('%%EOF')
  )
    return
  if (['image/png', 'image/jpeg'].includes(type)) {
    const meta = await sharp(data, { limitInputPixels: 20_000_000 })
      .metadata()
      .catch(() => null)
    if (meta && type === 'image/' + meta.format && meta.width * meta.height <= 20_000_000) return
  }
  throw new Failure(415, 'Choose a valid PDF, PNG or JPEG matching its file type')
}
