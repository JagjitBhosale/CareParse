import { createAdminClient } from '@supabase/server/core'
import { env } from '../config/env.js'
import { mkdir, readFile, writeFile, rm, stat } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { Failure } from '../utils/http.js'
import { rows } from '../repositories/db.js'
const supabaseSecretKey = env.SUPABASE_SECRET_KEY || env.SUPABASE_SERVICE_ROLE_KEY
const supa = env.SUPABASE_URL && supabaseSecretKey ? createAdminClient() : null
const bucket = supa?.storage.from(env.SUPABASE_STORAGE_BUCKET)
const path = (k: string) => join(env.DATA_DIR, 'private', k)
// Earlier development uploads remain on disk when cloud storage is enabled later.
async function storedLocally(key: string) {
  if (env.NODE_ENV !== 'development') return false
  try {
    return (await stat(path(key))).isFile()
  } catch (error: any) {
    if (error.code === 'ENOENT') return false
    throw error
  }
}
export async function checkStorage() {
  if (supa) {
    const { data, error } = await supa.storage.getBucket(env.SUPABASE_STORAGE_BUCKET)
    if (error || !data || data.public) throw Error('A private Supabase Storage bucket is required')
  }
}
const testFiles = new Map<string, Buffer>()
export async function store(key: string, bytes: Buffer, mime: string) {
  if (env.NODE_ENV === 'test') {
    testFiles.set(key, bytes)
    return
  }
  if (bucket) {
    const { error } = await bucket.upload(key, bytes, {
      contentType: mime,
      upsert: false,
      cacheControl: '0',
    })
    if (error) throw new Failure(502, 'Private storage upload failed')
  } else {
    await mkdir(dirname(path(key)), { recursive: true })
    await writeFile(path(key), bytes, { flag: 'wx', mode: 0o600 })
  }
}
export async function read(key: string, signal: AbortSignal = AbortSignal.timeout(45000)) {
  if (env.NODE_ENV === 'test') {
    const b = testFiles.get(key)
    if (!b) throw Error('File unavailable')
    return b
  }
  if (!bucket || (await storedLocally(key))) return readFile(path(key))
  const { data, error } = await bucket.download(key, {}, { signal })
  if (error) throw new Failure(502, 'File unavailable')
  return Buffer.from(await data.arrayBuffer())
}
export async function remove(key: string) {
  if (env.NODE_ENV === 'test') {
    testFiles.delete(key)
    return
  }
  if (bucket && !(await storedLocally(key))) {
    const { error } = await bucket.remove([key])
    if (error) throw Error('Removal failed')
  } else await rm(path(key), { force: true })
}
export async function preview(key: string) {
  if (!bucket || (await storedLocally(key))) return null
  const { data, error } = await bucket.createSignedUrl(key, 60)
  if (error) throw new Failure(502, 'Could not sign preview')
  return data.signedUrl
}
export async function purge() {
  for (const d of await rows('SELECT * FROM deletion_queue LIMIT 100')) {
    try {
      await remove(d.object_key)
      await rows('DELETE FROM deletion_queue WHERE org_id=$1 AND id=$2', [d.org_id, d.id])
    } catch {
      /* retained for reconciliation */
    }
  }
}
