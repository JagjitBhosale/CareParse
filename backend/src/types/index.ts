export type Role = 'ADMIN' | 'REVIEWER' | 'STAFF'
export type Member = {
  id: string
  org: string
  role: Role
  name: string
  email: string
  organization: string
  demo: boolean
  requestId?: string
}
declare global {
  namespace Express {
    interface Request {
      member: Member
      trace: string
    }
  }
}
