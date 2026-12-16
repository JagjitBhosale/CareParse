import type { RequestHandler } from 'express'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { membership } from '../repositories/workspace.js'
import { one } from '../repositories/db.js'
import { denied } from '../services/auth.js'
import { Failure } from '../utils/http.js'
import type { Role } from '../types/index.js'
export const authenticate: RequestHandler = async (req, res, next) => {
  let payload: jwt.JwtPayload
  try {
    payload = jwt.verify(
      req.headers.authorization?.replace(/^Bearer /, '') || '',
      env.JWT_ACCESS_SECRET,
      { algorithms: ['HS256'] },
    ) as jwt.JwtPayload
  } catch {
    throw denied()
  }
  const u = await membership(payload.sub!, payload.org)
  if (
    !u ||
    (u.demo && !env.DEMO_MODE) ||
    !(await one(
      'SELECT id FROM refresh_tokens WHERE family=$1 AND user_id=$2 AND org_id=$3 AND revoked_at IS NULL AND expires_at>now()',
      [payload.family, u.id, u.org],
    ))
  )
    throw denied()
  req.member = { ...u, requestId: req.trace }
  next()
}
export const permit =
  (...roles: Role[]): RequestHandler =>
  (req, res, next) => {
    if (!roles.includes(req.member.role)) throw new Failure(403, 'Insufficient permissions')
    next()
  }
export const admin = permit('ADMIN'),
  review = permit('ADMIN', 'REVIEWER')
