import { randomUUID, createHmac } from 'node:crypto'
import bcrypt from 'bcrypt'
import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { one, rows, tx } from '../repositories/db.js'
import { membership, audit } from '../repositories/workspace.js'
import { Failure } from '../utils/http.js'
import type { Member } from '../types/index.js'
export const denied = () => new Failure(401, 'Please sign in again')
const digest = (s: string) => createHmac('sha256', env.JWT_REFRESH_SECRET).update(s).digest('hex')
const hash = (s: string) => bcrypt.hash(s, env.NODE_ENV === 'test' ? 4 : 12)
export async function addUser(
  name: string,
  email: string,
  password: string,
  org: string,
  role: string,
) {
  const encoded = await hash(password)
  return tx(async () => {
    const user = await one(
      'INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id',
      [name, email, encoded],
    )
    await rows('INSERT INTO organization_memberships(org_id,user_id,role) VALUES($1,$2,$3)', [
      org,
      user.id,
      role,
    ])
    return membership(user.id, org)
  })
}
export async function issue(u: Member, family = randomUUID() as string) {
  const refresh = jwt.sign({ jti: randomUUID(), family }, env.JWT_REFRESH_SECRET, {
    algorithm: 'HS256',
    expiresIn: '7d',
  })
  await rows(
    "INSERT INTO refresh_tokens(org_id,user_id,digest,family,expires_at) VALUES($1,$2,$3,$4,now()+interval '7 days')",
    [u.org, u.id, digest(refresh), family],
  )
  const token = jwt.sign({ sub: u.id, org: u.org, family }, env.JWT_ACCESS_SECRET, {
    algorithm: 'HS256',
    expiresIn: '10m',
  })
  return { refresh, token, user: u }
}
export async function rotate(token: string, logout = false) {
  const result = await tx(async () => {
    const r = await one(
      'SELECT *,expires_at>now() valid FROM refresh_tokens WHERE digest=$1 FOR UPDATE',
      [digest(token)],
    )
    if (!r) return
    if (logout || r.revoked_at || !r.valid) {
      await rows('UPDATE refresh_tokens SET revoked_at=now() WHERE family=$1 AND user_id=$2', [
        r.family,
        r.user_id,
      ])
      return
    }
    await rows('UPDATE refresh_tokens SET revoked_at=now() WHERE id=$1', [r.id])
    return issue(await membership(r.user_id, r.org_id), r.family)
  })
  if (!result && !logout) throw denied()
  return result
}
export async function login(email: string, password: string) {
  const r = await one(
    'SELECT u.id,u.password_hash,m.org_id FROM users u JOIN organization_memberships m ON m.user_id=u.id WHERE u.email=$1 ORDER BY m.created_at LIMIT 1',
    [email],
  )
  if (!r || !(await bcrypt.compare(password, r.password_hash)))
    throw new Failure(401, 'Incorrect email or password')
  const u = await membership(r.id, r.org_id)
  if (u.demo && !env.DEMO_MODE) throw denied()
  await audit(u, 'Signed in')
  return issue(u)
}
