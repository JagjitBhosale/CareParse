import type { Router, Express } from 'express'
import swagger from 'swagger-ui-express'
const string = { type: 'string' },
  uuid = { type: 'string', format: 'uuid' },
  date = { type: 'string', format: 'date' }
const credentials = {
  email: { ...string, format: 'email' },
  password: { ...string, format: 'password' },
}
const patient = {
  first_name: string,
  last_name: string,
  dob: date,
  mrn: string,
  gender: { enum: ['male', 'female', 'other', 'unknown'] },
  contact: string,
}
const team = { role: { type: 'string', enum: ['ADMIN', 'REVIEWER', 'STAFF'] } }
const referral = { reviewer: { ...uuid, nullable: true }, notes: string, missing: string }
const bodies: Record<string, Record<string, unknown>> = {
  '/auth/login': credentials,
  '/auth/register': { name: string, organization: string, ...credentials },
  '/auth/demo': team,
  '/auth/switch': { orgId: uuid },
  '/users': { name: string, ...credentials, ...team },
  '/users/{id}': team,
  '/patients': patient,
  '/patients/{id}': patient,
  '/documents/upload': {
    patientId: uuid,
    mode: {
      type: 'string',
      enum: ['auto', 'demo'],
      default: 'auto',
      description: 'Automatic extraction, or demo for local rules only',
    },
    synthetic: { enum: ['true'] },
    file: { type: 'string', format: 'binary' },
  },
  '/findings/{id}': { action: { enum: ['PENDING', 'REJECTED'] }, value: string, note: string },
  '/findings/{id}/verify': { note: string },
  '/records/{id}/verify-all': {
    pendingVersion: {
      ...string,
      description: 'From the latest extraction response',
      pattern: '^[a-f0-9]{64}$',
    },
    note: { ...string, description: 'Required if any pending quote is unsupported' },
  },
  '/records/{id}/approve': { note: string },
  '/records/{id}/notes': { note: string },
  '/records/{id}/findings': {
    category: string,
    page: { type: 'integer' },
    quote: string,
    value: string,
    note: string,
  },
  '/referrals': {
    ...referral,
    referrer: string,
    specialty: string,
    date,
    patientId: uuid,
    documents: { type: 'array', items: uuid },
  },
  '/referrals/{id}': referral,
  '/referrals/{id}/status': { status: string },
  '/chat/query': { patientId: uuid, question: string, conversationId: uuid },
}
export function openAPI(api: Router) {
  const paths: Record<string, any> = {}
  function inspect(stack: any[]) {
    for (const layer of stack) {
      if (layer.handle?.stack) inspect(layer.handle.stack)
      if (!layer.route) continue
      const path = layer.route.path.replace(':id', '{id}')
      const url = '/api' + path
      for (const method of Object.keys(layer.route.methods)) {
        const params: any[] = path.includes('{id}')
          ? [{ in: 'path', name: 'id', required: true, schema: uuid }]
          : []
        if (
          method === 'get' &&
          ['/patients', '/documents', '/jobs', '/referrals', '/audit-logs'].includes(path)
        )
          for (const name of ['page', 'limit', 'q', 'status', 'type', 'patientId'])
            params.push({ in: 'query', name, schema: string })
        if (path === '/chat/conversations')
          params.push({ in: 'query', name: 'patientId', required: true, schema: uuid })
        const write = method === 'post' || method === 'patch'
        const properties = write ? bodies[path] : null
        const contentType =
          path === '/documents/upload' ? 'multipart/form-data' : 'application/json'
        const status =
          method === 'delete' || path === '/auth/logout'
            ? 204
            : path.endsWith('/retry') || path.endsWith('/upload')
              ? 202
              : method === 'post' &&
                  [
                    '/auth/register',
                    '/users',
                    '/patients',
                    '/referrals',
                    '/records/{id}/findings',
                    '/records/{id}/notes',
                  ].includes(path)
                ? 201
                : 200
        const responses: any = {
          [status]: { description: 'Success' },
          400: { description: 'Invalid input' },
          401: { description: 'Session required' },
          403: { description: 'Permission denied' },
          404: { description: 'Not found' },
          409: { description: 'Conflict' },
        }
        if (path === '/documents/upload')
          responses[200] = { description: 'Duplicate, existing document and job returned' }
        if (method !== 'get')
          params.push({
            in: 'header',
            name: 'X-CareParse',
            required: true,
            schema: { ...string, default: '1' },
          })
        const operation = {
          tags: [path.split('/')[1]],
          parameters: params,
          responses,
          security:
            path.startsWith('/auth/') && !['/auth/me', '/auth/switch'].includes(path)
              ? []
              : [{ bearer: [] }],
          ...(properties
            ? {
                requestBody: {
                  content: {
                    [contentType]: {
                      schema: {
                        type: 'object',
                        properties,
                        ...(path === '/records/{id}/verify-all'
                          ? { required: ['pendingVersion'] }
                          : {}),
                      },
                    },
                  },
                },
              }
            : {}),
        }
        ;(paths[url] ??= {})[method] = operation
      }
    }
  }
  inspect(api.stack)
  for (const path of ['/health', '/ready'])
    paths[path] = {
      get: {
        responses: { 200: { description: 'Service status' }, 503: { description: 'Unavailable' } },
      },
    }
  return {
    openapi: '3.0.3',
    info: { title: 'CareParse • Synthetic training data only', version: '1.0.0' },
    components: {
      securitySchemes: { bearer: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    },
    paths,
  }
}
export function docs(app: Express, api: Router) {
  const spec = openAPI(api)
  app.get('/openapi.json', (_req, res) => {
    res.json(spec)
  })
  app.use(
    '/docs',
    swagger.serve,
    swagger.setup(spec, { swaggerOptions: { supportedSubmitMethods: [] } }),
  )
}
