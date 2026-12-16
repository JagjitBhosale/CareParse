export type User = {
  id: string
  name: string
  email: string
  role: 'ADMIN' | 'REVIEWER' | 'STAFF'
  org: string
  organization: string
  demo: boolean
  memberships: { id: string; name: string }[]
}
export type Row = Record<string, any>
export type Page = { items: Row[]; total: number; page: number; limit: number }
