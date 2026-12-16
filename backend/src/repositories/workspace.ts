import { one, rows, tx } from './db.js'
import type { Member } from '../types/index.js'
import { need, paging } from '../utils/http.js'
export const membership = (user: string, org: string) =>
  one<Member>(
    `SELECT u.id,u.name,u.email,m.role,m.org_id org,o.name organization,o.demo FROM organization_memberships m JOIN users u ON m.user_id=u.id JOIN organizations o ON o.id=m.org_id WHERE m.user_id=$1 AND m.org_id=$2`,
    [user, org],
  )
export async function audit(u: Member, action: string, target?: string, patient?: string) {
  await rows(
    'INSERT INTO audit_logs(org_id,actor,action,target,patient_id,request_id) VALUES($1,$2,$3,$4,$5,$6)',
    [u.org, u.id, action, target ?? null, patient ?? null, u.requestId ?? null],
  )
}
export async function invalidate(org: string) {
  await rows('UPDATE organizations SET revision=revision+1,updated_at=now() WHERE id=$1', [org])
}
export async function change<T>(u: Member, fn: () => Promise<T>) {
  return tx(async () => {
    const r = await fn()
    await invalidate(u.org)
    return r
  })
}
export async function revision(org: string) {
  return (await one('SELECT revision FROM organizations WHERE id=$1', [org])).revision
}
export const patient = async (org: string, id: string) =>
  need(await one('SELECT *,dob::text dob FROM patients WHERE org_id=$1 AND id=$2', [org, id]))
export const doc = async (org: string, id: string) =>
  need(await one('SELECT * FROM documents WHERE org_id=$1 AND id=$2', [org, id]))
export async function paginate(
  sql: string,
  args: unknown[],
  input: unknown,
  order = 'created_at DESC,id',
) {
  const { page, limit } = paging.parse(input)
  const { total } = await one('SELECT count(*)::int total FROM (' + sql + ') source', args)
  const items = await rows(
    sql + ' ORDER BY ' + order + ' LIMIT $' + (args.length + 1) + ' OFFSET $' + (args.length + 2),
    [...args, limit, (page - 1) * limit],
  )
  return { items, total, page, limit }
}
