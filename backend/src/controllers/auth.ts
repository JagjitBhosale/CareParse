import { Router, type Response } from 'express'
import { z } from 'zod'
import { env, prod } from '../config/env.js'
import { one, rows, tx } from '../repositories/db.js'
import { addUser, issue, login, rotate } from '../services/auth.js'
import { admin, authenticate } from '../middleware/auth.js'
import { audit, change, membership } from '../repositories/workspace.js'
import { Failure, id, label, need, password } from '../utils/http.js'
const email = z.string().trim().email().max(180).toLowerCase()
const profile = z.object({
  email: email.refine(
    (s) => !s.endsWith('@north.example') && !s.endsWith('@harbor.example'),
    'Reserved demo email',
  ),
  password,
  name: label,
})
const role = z.enum(['ADMIN', 'REVIEWER', 'STAFF'])
const cookie = {
  httpOnly: true,
  path: '/api/auth',
  sameSite: prod ? ('none' as const) : ('lax' as const),
  secure: prod,
}
function send(res: Response, s: Awaited<ReturnType<typeof issue>>, status = 200) {
  const { refresh, ...body } = s
  res
    .cookie('cp_session', refresh, { ...cookie, maxAge: 604800000 })
    .status(status)
    .json(body)
}
export const auth = Router()
auth.get('/auth/options', (_req, res) => {
  res.json({ demo: env.DEMO_MODE, aiAvailable: !!env.GEMINI_API_KEY, limit: env.MAX_FILE_SIZE_MB })
})
auth.post('/auth/register', async (req, res) => {
  const b = profile.extend({ organization: label }).parse(req.body)
  const session = await tx(async () => {
    const o = await one('INSERT INTO organizations(name) VALUES($1) RETURNING id', [b.organization])
    const u = await addUser(b.name, b.email, b.password, o.id, 'ADMIN')
    await audit(u, 'Registered workspace')
    return issue(u)
  })
  send(res, session, 201)
})
auth.post('/auth/login', async (req, res) => {
  const b = z.object({ email, password: z.string().max(72) }).parse(req.body)
  send(res, await login(b.email, b.password))
})
auth.post('/auth/demo', async (req, res) => {
  if (!env.DEMO_MODE) throw new Failure(404, 'Demo is disabled')
  const { role: r } = z.object({ role: role.default('ADMIN') }).parse(req.body ?? {})
  const m = await one(
    'SELECT u.id,m.org_id FROM users u JOIN organization_memberships m ON u.id=m.user_id JOIN organizations o ON o.id=m.org_id WHERE o.demo AND u.email=$1 AND m.role=$2',
    [r.toLowerCase() + '@north.example', r],
  )
  if (!m) throw new Failure(503, 'The demo workspace is unavailable. Try again shortly.')
  send(res, await issue(await membership(m.id, m.org_id)))
})
auth.post('/auth/refresh', async (req, res) =>
  send(res, (await rotate(req.cookies.cp_session || ''))!),
)
auth.post('/auth/logout', async (req, res) => {
  await rotate(req.cookies.cp_session || '', true)
  res.clearCookie('cp_session', cookie).status(204).end()
})
auth.use(authenticate)
auth.get('/auth/me', async (req, res) => {
  res.json({
    ...req.member,
    memberships: await rows(
      'SELECT o.id,o.name,m.role FROM organization_memberships m JOIN organizations o ON o.id=m.org_id WHERE m.user_id=$1',
      [req.member.id],
    ),
  })
})
auth.post('/auth/switch', async (req, res) => {
  const u = need(await membership(req.member.id, id.parse(req.body.orgId)))
  await rotate(req.cookies.cp_session || '', true)
  send(res, await issue(u))
})
auth.get('/users', async (req, res) => {
  res.json(
    await rows(
      `SELECT u.id,u.name,CASE WHEN $2='ADMIN' THEN u.email END email,m.role FROM users u JOIN organization_memberships m ON u.id=m.user_id WHERE m.org_id=$1 ORDER BY u.name`,
      [req.member.org, req.member.role],
    ),
  )
})
auth.post('/users', admin, async (req, res) => {
  const b = profile.extend({ role }).parse(req.body),
    u = req.member
  if (u.demo) throw new Failure(403, 'Demo memberships are fixed')
  res.status(201).json(
    await change(u, async () => {
      const m = await addUser(b.name, b.email, b.password, u.org, b.role)
      await audit(u, 'Created member', m.id)
      return m
    }),
  )
})
auth.patch('/users/:id', admin, async (req, res) => {
  const u = req.member,
    uid = id.parse(req.params.id),
    r = role.parse(req.body.role)
  if (uid === u.id || u.demo) throw new Failure(409, 'Self and demo role changes are disabled')
  res.json(
    await change(u, async () => {
      const m = need(
        await one(
          'UPDATE organization_memberships SET role=$1,updated_at=now() WHERE org_id=$2 AND user_id=$3 RETURNING role',
          [r, u.org, uid],
        ),
      )
      await rows('UPDATE refresh_tokens SET revoked_at=now() WHERE org_id=$1 AND user_id=$2', [
        u.org,
        uid,
      ])
      await audit(u, 'Updated role to ' + r, uid)
      return m
    }),
  )
})
