import { Router } from 'express'
import { z } from 'zod'
import { rows, one, tx } from '../repositories/db.js'
import { patient, audit, revision } from '../repositories/workspace.js'
import { answer } from '../services/retrieval.js'
import { Failure, id, need } from '../utils/http.js'
export const chat = Router()
chat.get('/chat/conversations', async (req, res) => {
  const pid = id.parse(req.query.patientId),
    u = req.member
  await patient(u.org, pid)
  res.json(
    await rows(
      'SELECT * FROM conversations WHERE org_id=$1 AND patient_id=$2 AND user_id=$3 ORDER BY updated_at DESC LIMIT 100',
      [u.org, pid, u.id],
    ),
  )
})
chat.get('/chat/conversations/:id', async (req, res) => {
  const u = req.member,
    c = need(
      await one('SELECT * FROM conversations WHERE org_id=$1 AND user_id=$2 AND id=$3', [
        u.org,
        u.id,
        id.parse(req.params.id),
      ]),
    )
  res.json({
    ...c,
    messages: await rows(
      'SELECT * FROM messages WHERE org_id=$1 AND conversation_id=$2 ORDER BY created_at',
      [u.org, c.id],
    ),
  })
})
chat.post('/chat/query', async (req, res) => {
  const b = z
    .object({
      patientId: id,
      question: z.string().trim().min(3).max(500),
      conversationId: id.optional(),
    })
    .parse(req.body)
  const u = req.member
  await patient(u.org, b.patientId)
  const rev = await revision(u.org)
  if (b.conversationId)
    need(
      await one(
        'SELECT id FROM conversations WHERE org_id=$1 AND user_id=$2 AND patient_id=$3 AND id=$4',
        [u.org, u.id, b.patientId, b.conversationId],
      ),
    )
  const result = await answer(u, b.patientId, b.question)
  res.json(
    await tx(async () => {
      const o = await one('SELECT revision FROM organizations WHERE id=$1 FOR SHARE', [u.org])
      if (o.revision !== rev)
        throw new Failure(409, 'Records changed. Ask again for current evidence.')
      const cid =
        b.conversationId ??
        (
          await one(
            'INSERT INTO conversations(org_id,user_id,patient_id,title) VALUES($1,$2,$3,$4) RETURNING id',
            [u.org, u.id, b.patientId, b.question.slice(0, 80)],
          )
        ).id
      await rows(
        'INSERT INTO messages(org_id,conversation_id,question,answer,citations) VALUES($1,$2,$3,$4,$5)',
        [u.org, cid, b.question, result.answer, JSON.stringify(result.citations)],
      )
      await rows('UPDATE conversations SET updated_at=now() WHERE org_id=$1 AND id=$2', [
        u.org,
        cid,
      ])
      await audit(u, 'Queried patient sources', cid, b.patientId)
      return { ...result, conversationId: cid }
    }),
  )
})
