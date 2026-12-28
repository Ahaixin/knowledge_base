import { useCallback, useEffect, useRef, useState } from 'react'
import { MessageSquarePlus, Send, Square, Trash2 } from 'lucide-react'
import { apiFetch, postJson, streamQuery, type ChatMessage } from '../api/client'
import { useAuth } from '../AuthContext'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { Textarea } from '../components/ui/input'
import { Spinner } from '../components/Spinner'
import { cn } from '../lib'

type SessionItem = {
  session_id: string
  first_query?: string
  last_active_at?: string
  created_at?: string
}

type UiMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  imageUrls?: string[]
  streaming?: boolean
  error?: string
}

function toUiMessages(items: ChatMessage[]): UiMessage[] {
  return items.map((m, i) => ({
    id: m._id || `${i}-${m.ts || ''}`,
    role: m.role === 'user' ? 'user' : 'assistant',
    text: m.text || '',
  }))
}

export default function ChatPage() {
  const { user } = useAuth()
  const [sessions, setSessions] = useState<SessionItem[]>([])
  const [activeSession, setActiveSession] = useState<string | null>(null)
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [loadingHistory, setLoadingHistory] = useState(false)
  const [error, setError] = useState('')
  const abortRef = useRef<AbortController | null>(null)
  const bottomRef = useRef<HTMLDivElement>(null)

  const loadSessions = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: SessionItem[]; total: number }>('/api/query/sessions')
      setSessions(data.items)
    } catch {
      // 会话列表加载失败不阻塞问答
    }
  }, [])

  useEffect(() => {
    void loadSessions()
  }, [loadSessions])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages])

  async function openSession(sessionId: string) {
    if (sending) return
    setActiveSession(sessionId)
    setLoadingHistory(true)
    setError('')
    try {
      const data = await apiFetch<{ items: ChatMessage[] }>(
        `/api/query/history/${encodeURIComponent(sessionId)}?limit=50`,
      )
      setMessages(toUiMessages(data.items || []))
    } catch (err) {
      setMessages([])
      setError(err instanceof Error ? err.message : '加载历史记录失败')
    } finally {
      setLoadingHistory(false)
    }
  }

  function newSession() {
    if (sending) return
    setActiveSession(null)
    setMessages([])
    setError('')
  }

  async function deleteSession(sessionId: string) {
    if (sending) return
    if (!window.confirm('确定删除该会话的历史记录吗？')) return
    try {
      await apiFetch(`/api/query/history/${encodeURIComponent(sessionId)}`, { method: 'DELETE' })
      if (activeSession === sessionId) {
        setActiveSession(null)
        setMessages([])
      }
      void loadSessions()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除会话失败')
    }
  }

  async function handleSend(e?: React.FormEvent) {
    e?.preventDefault()
    const query = input.trim()
    if (!query || sending) return
    if (!user) return

    const sessionId = activeSession || (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`)
    if (!activeSession) setActiveSession(sessionId)
    setInput('')
    setError('')
    setSending(true)

    const userMsg: UiMessage = { id: `u-${Date.now()}`, role: 'user', text: query }
    const assistantId = `a-${Date.now()}`
    setMessages(prev => [...prev, userMsg, { id: assistantId, role: 'assistant', text: '', streaming: true }])

    const controller = new AbortController()
    abortRef.current = controller

    try {
      await postJson('/api/query/query', { query, session_id: sessionId, is_stream: true })
      await streamQuery(
        sessionId,
        (event, data) => {
          if (event === 'delta') {
            const delta = typeof data.delta === 'string' ? data.delta : ''
            setMessages(prev =>
              prev.map(m => (m.id === assistantId ? { ...m, text: m.text + delta, streaming: true } : m)),
            )
          } else if (event === 'final') {
            const answer = typeof data.answer === 'string' ? data.answer : undefined
            const images = Array.isArray(data.image_urls) ? (data.image_urls as string[]) : []
            setMessages(prev =>
              prev.map(m =>
                m.id === assistantId
                  ? { ...m, text: answer !== undefined ? answer : m.text, imageUrls: images, streaming: false }
                  : m,
              ),
            )
          } else if (event === 'error') {
            const msg = typeof data.error === 'string' ? data.error : '回答生成失败'
            setMessages(prev => prev.map(m => (m.id === assistantId ? { ...m, streaming: false, error: msg } : m)))
          }
        },
        controller.signal,
      )
      setMessages(prev => prev.map(m => (m.id === assistantId ? { ...m, streaming: false } : m)))
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        setMessages(prev => prev.map(m => (m.id === assistantId ? { ...m, streaming: false } : m)))
      } else {
        const msg = err instanceof Error ? err.message : '请求失败，请稍后重试'
        setMessages(prev =>
          prev.map(m => (m.id === assistantId ? { ...m, streaming: false, error: msg } : m)),
        )
      }
    } finally {
      setSending(false)
      abortRef.current = null
      void loadSessions()
    }
  }

  function stopGenerating() {
    abortRef.current?.abort()
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="eyebrow">知识问答</p>
        <h1 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">知识问答</h1>
        <p className="mt-1.5 text-sm text-muted">基于你有权查阅的资料回答问题，回答会标注检索来源并附带相关图片。</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <Card className="flex h-fit flex-col p-3">
          <Button variant="secondary" className="w-full" onClick={newSession} disabled={sending}>
            <MessageSquarePlus size={16} aria-hidden />
            新建对话
          </Button>
          <div className="mt-3 max-h-[60vh] space-y-1 overflow-y-auto">
            {sessions.length === 0 ? (
              <p className="px-2 py-4 text-center text-xs text-muted">暂无历史会话</p>
            ) : (
              sessions.map(s => (
                <div
                  key={s.session_id}
                  className={cn(
                    'group flex items-center gap-1 rounded-lg px-2.5 py-2 text-sm transition-colors',
                    activeSession === s.session_id ? 'bg-primary-soft text-primary' : 'text-ink hover:bg-paper',
                  )}
                >
                  <button
                    className="min-w-0 flex-1 truncate text-left"
                    onClick={() => void openSession(s.session_id)}
                    title={s.first_query || s.session_id}
                  >
                    {s.first_query || '新的对话'}
                  </button>
                  <button
                    className="shrink-0 rounded p-1 text-muted opacity-0 hover:bg-danger-soft hover:text-danger group-hover:opacity-100"
                    onClick={() => void deleteSession(s.session_id)}
                    aria-label="删除会话"
                  >
                    <Trash2 size={13} aria-hidden />
                  </button>
                </div>
              ))
            )}
          </div>
        </Card>

        <Card className="flex min-h-[60vh] flex-col overflow-hidden">
          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {loadingHistory && (
              <div className="flex justify-center py-8">
                <Spinner className="h-6 w-6 text-primary" />
              </div>
            )}
            {!loadingHistory && messages.length === 0 && (
              <div className="flex h-full flex-col items-center justify-center py-16 text-center">
                <p className="font-serif text-xl font-semibold text-ink">开始提问</p>
                <p className="mt-2 max-w-sm text-sm text-muted">
                  例如：「这份教案的教学目标是什么？」「题库里有哪些关于函数单调性的题目？」
                </p>
              </div>
            )}
            {messages.map(m => (
              <div key={m.id} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
                <div
                  className={cn(
                    'max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words',
                    m.role === 'user'
                      ? 'rounded-br-md bg-primary text-white'
                      : 'rounded-bl-md border border-line bg-paper text-ink',
                  )}
                >
                  {m.text}
                  {m.streaming && <span className="ml-1 inline-block h-4 w-1.5 animate-pulse bg-current align-middle" aria-label="生成中" />}
                  {m.error && <div className="mt-2 text-xs text-danger">{m.error}</div>}
                  {m.imageUrls && m.imageUrls.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {m.imageUrls.map((url, i) => (
                        <a key={i} href={url} target="_blank" rel="noreferrer">
                          <img
                            src={url}
                            alt={`参考图片 ${i + 1}`}
                            className="max-h-40 rounded-lg border border-line object-cover"
                          />
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          {error && (
            <div className="mx-4 mb-2 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleSend} className="border-t border-line bg-surface p-3 sm:p-4">
            <div className="flex items-end gap-2">
              <Textarea
                rows={2}
                className="min-h-12 resize-none"
                placeholder="输入你的问题，Enter 发送，Shift+Enter 换行"
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void handleSend()
                  }
                }}
                aria-label="输入问题"
              />
              {sending ? (
                <Button type="button" variant="secondary" onClick={stopGenerating}>
                  <Square size={15} aria-hidden />
                  停止
                </Button>
              ) : (
                <Button type="submit" disabled={!input.trim()}>
                  <Send size={15} aria-hidden />
                  发送
                </Button>
              )}
            </div>
          </form>
        </Card>
      </div>
    </div>
  )
}
