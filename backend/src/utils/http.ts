import { z } from 'zod'
import type { Request, Response, NextFunction } from 'express'
import { log } from '../config/env.js'
import { MulterError } from 'multer'
export class Failure extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}
export function need<T>(value: T, msg = 'Record not found'): NonNullable<T> {
  if (value == null) throw new Failure(404, msg)
  return value
}
export const id = z.string().uuid()
export const label = z.string().trim().min(1).max(140)
export const day = z
  .string()
  .date()
  .refine((d) => d <= new Date().toISOString().slice(0, 10), 'Date is in the future')
export const password = z
  .string()
  .min(12)
  .refine((v) => Buffer.byteLength(v) <= 72)
export const paging = z.object({
  q: z.string().trim().max(150).default(''),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(12),
  patientId: id.optional(),
  status: z.string().max(80).optional(),
  type: z.string().max(100).optional(),
})
export function errorHandler(e: any, req: Request, res: Response, _next: NextFunction) {
  let status = 500,
    message = 'Unable to complete this operation'
  if (e instanceof Failure) {
    status = e.status
    message = e.message
  } else if (e instanceof z.ZodError) {
    status = 400
    message = e.issues.map((i) => i.path.join('.') + ' ' + i.message).join(', ')
  } else if (e instanceof MulterError) {
    status = 413
    message = e.code === 'LIMIT_FILE_SIZE' ? 'File exceeds size limit' : 'Invalid upload'
  } else if (e.code === '23505') {
    status = 409
    message = 'Record already exists'
  } else if (e.code === '23503') {
    status = 400
    message = 'Invalid association'
  } else if (e.status === 400 || e.status === 413) {
    status = e.status
    message = 'Invalid request body'
  }

  if (status >= 500) log.error({ requestId: req.trace, code: e.code || e.name }, 'Operation failed')
  res.status(status).json({ error: message, requestId: req.trace })
}
