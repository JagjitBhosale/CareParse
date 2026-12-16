import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import { Send, Plus, BookOpen } from 'lucide-react'
import { useAction, useData } from '../hooks/data'
import { api } from '../services/api'
import { Empty, Heading, Loading, PatientSelect } from '../components/Common'
import { Button } from '../components/ui/button'
import type { Row } from '../types'
export function Assistant() {
  const [params] = useSearchParams(),
    [patient, set] = useState(params.get('patient') || ''),
    [cid, open] = useState(''),
    [input, write] = useState('')
  const list = useData<Row[]>(patient ? '/chat/conversations?patientId=' + patient : ''),
    thread = useData(cid ? '/chat/conversations/' + cid : '')
  const { act, busy } = useAction()
  function ask(question: string) {
    void act(async () => {
      const r = await api.post('/chat/query', {
        patientId: patient,
        question,
        conversationId: cid || undefined,
      })
      open(r.data.conversationId)
      write('')
    }, '')
  }
  return (
    <>
      <Heading
        text="AI Assistant"
        sub="Search one patient’s records. Source text may contain unverified values. For AI-assisted files, questions and relevant passages may be sent to Google. No medical advice."
      />
      <div className="assistant">
        <aside className="panel stack">
          <PatientSelect
            disabled={busy}
            value={patient}
            change={(id) => {
              set(id)
              open('')
              write('')
            }}
          />
          <Button disabled={!patient || busy} variant="outline" onClick={() => open('')}>
            <Plus />
            New conversation
          </Button>
          <h3>History</h3>
          {list.data?.map((c) => (
            <button
              key={c.id}
              disabled={busy}
              className={'source ' + (cid === c.id ? 'current' : '')}
              onClick={() => open(c.id)}
            >
              {c.title}
            </button>
          ))}
        </aside>
        <section className="panel chat">
          <div className="messages">
            {cid ? (
              thread.data ? (
                [...thread.data.messages].reverse().map((m: Row) => (
                  <article key={m.id}>
                    <div className="question">{m.question}</div>
                    <ReactMarkdown
                      skipHtml
                      allowedElements={['p', 'strong', 'em', 'ul', 'li', 'ol', 'br', 'code']}
                      unwrapDisallowed
                    >
                      {m.answer}
                    </ReactMarkdown>
                    <div className="citations">
                      {m.citations.map((c: Row) => (
                        <Link key={c.id} to={'/review/' + c.document_id + '?page=' + c.page}>
                          <BookOpen size={16} />
                          <div>
                            <b>
                              {c.filename} · p. {c.page}
                            </b>
                            <small>
                              {c.review === 'APPROVED' ? 'Approved record' : 'Unverified'} ·{' '}
                              {c.mode === 'demo'
                                ? 'Simulated'
                                : c.mode === 'local'
                                  ? 'Local fallback'
                                  : 'AI-assisted'}{' '}
                              · At query time
                            </small>
                            <p>{c.excerpt}</p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </article>
                ))
              ) : (
                <Loading query={thread} />
              )
            ) : (
              <Empty
                text={patient ? 'Ask about documented information' : 'Select a patient to begin'}
              />
            )}
            {busy && <p aria-live="polite">Retrieving source passages…</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {[
              'What medications are documented?',
              'Are any allergies documented?',
              'What information is missing?',
              'What conditions are mentioned?',
            ].map((s) => (
              <Button
                key={s}
                variant="outline"
                size="sm"
                disabled={!patient || busy}
                onClick={() => ask(s)}
              >
                {s}
              </Button>
            ))}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              ask(input)
            }}
          >
            <input
              placeholder="Ask about this patient’s documents"
              required
              minLength={3}
              maxLength={500}
              value={input}
              onChange={(e) => write(e.target.value)}
            />
            <Button disabled={busy || !patient}>
              <Send />
              Ask
            </Button>
          </form>
        </section>
      </div>
    </>
  )
}
