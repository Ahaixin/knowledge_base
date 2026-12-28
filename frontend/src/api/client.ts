export type Role = 'admin' | 'director' | 'teacher' | 'student'
export type DocType = 'outline' | 'lesson_plan' | 'question_bank' | 'other'
export type Visibility = 'public' | 'role' | 'private'

export interface User {
  user_id: string
  username: string
  email: string
  display_name: string
  role: Role
  department: string
  is_active: boolean
  created_at?: string
  last_login_at?: string
  avatar_url?: string | null
}

export interface TokenOut {
  access_token: string
  token_type: string
  user: User
}

export interface AuthMeta {
  roles: Role[]
  doc_types: DocType[]
  visibilities: Visibility[]
}

export interface DocumentItem {
  doc_id: string
  file_title: string
  doc_type: DocType
  visibility: Visibility
  allowed_roles: Role[]
  owner_id: string
  owner_username: string
  department?: string
  status: string
  chunk_count?: number
  item_name?: string
  task_id?: string
  created_at?: string
  can_manage?: boolean
}

export interface ChatMessage {
  _id: string
  session_id: string
  role: string
  text: string
  rewritten_query?: string
  item_names?: string[]
  ts?: string
}

const TOKEN_KEY = 'kb_access_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

let onUnauthorized: (() => void) | null = null

export function setUnauthorizedHandler(fn: () => void): void {
  onUnauthorized = fn
}

function authHeaders(extra?: HeadersInit): Headers {
  const headers = new Headers(extra)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  return headers
}

async function parseError(res: Response): Promise<string> {
  try {
    const data = await res.json()
    const detail = data?.detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) return detail.map((d: { msg?: string }) => d.msg ?? '').join('; ')
  } catch {
    // ignore parse failures
  }
  return `请求失败 (${res.status})`
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, { ...init, headers: authHeaders(init.headers) })
  if (res.status === 401) {
    setToken(null)
    onUnauthorized?.()
    throw new ApiError(401, '未登录或登录已过期')
  }
  if (!res.ok) throw new ApiError(res.status, await parseError(res))
  return (await res.json()) as T
}

export function postForm<T>(path: string, data: Record<string, string>): Promise<T> {
  const body = new URLSearchParams(data)
  return apiFetch<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  })
}

export function postJson<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export function patchJson<T>(path: string, body: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

/** SSE 使用 fetch ReadableStream，因为 EventSource 无法携带 Authorization Header。 */
export async function streamQuery(
  sessionId: string,
  onEvent: (event: string, data: Record<string, unknown>) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(`/api/query/stream/${encodeURIComponent(sessionId)}`, {
    headers: authHeaders(),
    signal,
  })
  if (res.status === 401) {
    setToken(null)
    onUnauthorized?.()
    throw new ApiError(401, '未登录或登录已过期')
  }
  if (!res.ok || !res.body) throw new ApiError(res.status, await parseError(res))

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const frames = buffer.split('\n\n')
    buffer = frames.pop() ?? ''
    for (const frame of frames) {
      let event = 'message'
      const dataLines: string[] = []
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
      }
      if (!dataLines.length) continue
      try {
        onEvent(event, JSON.parse(dataLines.join('\n')) as Record<string, unknown>)
      } catch {
        onEvent(event, { raw: dataLines.join('\n') })
      }
      if (event === '__close__') return
    }
  }
}


export async function updateProfile(body: { display_name?: string; department?: string }): Promise<User> {
  return patchJson<User>('/api/auth/me', body)
}

export function uploadAvatar(file: File): Promise<User> {
  const form = new FormData()
  form.append('file', file)
  return apiFetch<User>('/api/auth/avatar', { method: 'POST', body: form })
}

export function deleteAvatar(): Promise<User> {
  return apiFetch<User>('/api/auth/avatar', { method: 'DELETE' })
}

export function changePassword(current_password: string, new_password: string): Promise<{ ok: boolean }> {
  return postJson<{ ok: boolean }>('/api/auth/change-password', { current_password, new_password })
}

export interface TrendPoint {
  date: string
  count: number
}

export interface RecentDocument {
  doc_id: string
  file_title: string
  doc_type: DocType
  visibility: Visibility
  status: string
  chunk_count: number
  created_at?: string
}

export interface MineStats {
  documents: { total: number; by_type: Record<string, number>; by_status: Record<string, number>; chunk_total: number }
  questions: { total: number; sessions: number }
  trend: TrendPoint[]
  recent_documents: RecentDocument[]
}

export interface LibraryStats {
  total: number
  by_type: Record<string, number>
  by_visibility: Record<string, number>
  by_status: Record<string, number>
  chunk_total: number
  recent_documents: RecentDocument[]
}

export interface SystemStats {
  users: { total: number; active: number; by_role: Record<string, number> }
  documents: {
    total: number
    by_type: Record<string, number>
    by_visibility: Record<string, number>
    by_status: Record<string, number>
    chunk_total: number
    item_names: number
  }
  qa: { sessions: number; questions: number; trend: TrendPoint[] }
  recent_documents: RecentDocument[]
  recent_audit_logs: Array<{ ts?: string | number; action: string; actor_username: string; target_type: string; detail: string }>
}

export interface DashboardStats {
  role: Role
  scope: string[]
  mine: MineStats
  library?: LibraryStats
  system?: SystemStats
}

export function fetchDashboard(): Promise<DashboardStats> {
  return apiFetch<DashboardStats>('/api/stats/dashboard')
}
