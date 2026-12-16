import request from 'supertest'
import { createApp } from '../src/app.js'
export const app = createApp()
export const client = request(app)
export const post = (path: string, token = '') =>
  client
    .post('/api/' + path)
    .set('X-CareParse', '1')
    .set('Authorization', 'Bearer ' + token)
export const get = (path: string, token: string) =>
  client.get('/api/' + path).set('Authorization', 'Bearer ' + token)
export const patch = (path: string, token: string) =>
  client
    .patch('/api/' + path)
    .set('X-CareParse', '1')
    .set('Authorization', 'Bearer ' + token)
export const register = async (key: string) =>
  (
    await post('auth/register')
      .send({
        name: 'Alex',
        email: key + '@example.org',
        organization: key,
        password: 'test-only-password',
      })
      .expect(201)
  ).body
