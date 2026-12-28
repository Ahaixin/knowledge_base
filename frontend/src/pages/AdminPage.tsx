import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, UserPlus } from 'lucide-react'
import { apiFetch, patchJson, postJson, type Role, type User } from '../api/client'
import { ROLE_LABELS } from '../constants'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Input, Label, Select } from '../components/ui/input'
import { Skeleton } from '../components/ui/skeleton'

type AuditLog = {
  ts?: string
  action: string
  actor_username: string
  target_type: string
  target_id?: string
  detail?: string
}

const CREATABLE_ROLES: Role[] = ['director', 'teacher', 'student']

export default function AdminPage() {
  const [users, setUsers] = useState<User[]>([])
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState({ username: '', password: '', email: '', display_name: '', department: '', role: 'teacher' as Role })
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [u, a] = await Promise.all([
        apiFetch<User[]>('/api/auth/admin/users'),
        apiFetch<{ items: AuditLog[]; total: number }>('/api/auth/admin/audit-logs?limit=50'),
      ])
      setUsers(u)
      setLogs(a.items || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载管理数据失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setNotice('')
    setCreating(true)
    try {
      await postJson('/api/auth/admin/users', form)
      setNotice(`已创建账号 ${form.username}`)
      setForm({ username: '', password: '', email: '', display_name: '', department: '', role: form.role })
      setShowCreate(false)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '创建账号失败')
    } finally {
      setCreating(false)
    }
  }

  async function patchUser(u: User, body: { role?: Role; is_active?: boolean }) {
    setError('')
    setNotice('')
    try {
      await patchJson(`/api/auth/admin/users/${u.user_id}`, body)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新账号失败')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">系统管理</p>
          <h1 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">系统管理</h1>
          <p className="mt-1.5 text-sm text-muted">管理用户角色与账号状态，查看系统操作审计日志。</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden />
            刷新
          </Button>
          <Button size="sm" onClick={() => setShowCreate(v => !v)}>
            <UserPlus size={15} aria-hidden />
            新建账号
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-primary/20 bg-primary-soft px-4 py-3 text-sm text-primary">{notice}</div>
      )}

      {showCreate && (
        <Card>
          <CardHeader>
            <CardTitle>新建账号</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" noValidate>
              <div>
                <Label htmlFor="cu-username">用户名 *</Label>
                <Input id="cu-username" value={form.username} onChange={e => setForm({ ...form, username: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="cu-password">初始密码 *</Label>
                <Input
                  id="cu-password"
                  type="password"
                  value={form.password}
                  onChange={e => setForm({ ...form, password: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="cu-email">邮箱 *</Label>
                <Input id="cu-email" type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="cu-display">显示名称</Label>
                <Input id="cu-display" value={form.display_name} onChange={e => setForm({ ...form, display_name: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="cu-dept">院系/部门</Label>
                <Input id="cu-dept" value={form.department} onChange={e => setForm({ ...form, department: e.target.value })} />
              </div>
              <div>
                <Label htmlFor="cu-role">角色</Label>
                <Select
                  id="cu-role"
                  className="w-full"
                  value={form.role}
                  onChange={e => setForm({ ...form, role: e.target.value as Role })}
                >
                  {CREATABLE_ROLES.map(r => (
                    <option key={r} value={r}>
                      {ROLE_LABELS[r]}
                    </option>
                  ))}
                </Select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <Button type="submit" disabled={creating}>
                  {creating ? '创建中…' : '创建账号'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>用户列表（{users.length}）</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map(i => (
                <Skeleton key={i} className="h-10" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-medium">用户</th>
                    <th className="py-2 pr-3 font-medium">邮箱 / 部门</th>
                    <th className="py-2 pr-3 font-medium">角色</th>
                    <th className="py-2 pr-3 font-medium">状态</th>
                    <th className="py-2 text-right font-medium">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map(u => (
                    <tr key={u.user_id} className="border-b border-line/60 last:border-0">
                      <td className="py-3 pr-3">
                        <div className="font-medium text-ink">{u.display_name || u.username}</div>
                        <div className="text-xs text-muted">@{u.username}</div>
                      </td>
                      <td className="py-3 pr-3 text-muted">
                        <div>{u.email || '-'}</div>
                        <div className="text-xs">{u.department || '-'}</div>
                      </td>
                      <td className="py-3 pr-3">
                        <Select
                          className="h-8 text-xs"
                          value={u.role}
                          disabled={u.role === 'admin'}
                          onChange={e => void patchUser(u, { role: e.target.value as Role })}
                          aria-label={`调整 ${u.username} 的角色`}
                        >
                          {(['admin', 'director', 'teacher', 'student'] as Role[]).map(r => (
                            <option key={r} value={r}>
                              {ROLE_LABELS[r]}
                            </option>
                          ))}
                        </Select>
                      </td>
                      <td className="py-3 pr-3">
                        <Badge tone={u.is_active ? 'green' : 'neutral'}>{u.is_active ? '启用' : '停用'}</Badge>
                      </td>
                      <td className="py-3 text-right">
                        {u.role === 'admin' ? (
                          <span className="text-xs text-muted">-</span>
                        ) : (
                          <Button
                            variant={u.is_active ? 'danger' : 'secondary'}
                            size="sm"
                            onClick={() => void patchUser(u, { is_active: !u.is_active })}
                          >
                            {u.is_active ? '停用' : '启用'}
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>审计日志（最近 50 条）</CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-32" />
          ) : logs.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted">暂无审计记录</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-sm">
                <thead>
                  <tr className="border-b border-line text-left text-xs text-muted">
                    <th className="py-2 pr-3 font-medium">时间</th>
                    <th className="py-2 pr-3 font-medium">操作</th>
                    <th className="py-2 pr-3 font-medium">操作人</th>
                    <th className="py-2 font-medium">详情</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.map((log, i) => (
                    <tr key={i} className="border-b border-line/60 last:border-0">
                      <td className="whitespace-nowrap py-2.5 pr-3 text-xs text-muted">
                        {log.ts ? String(log.ts).slice(0, 19).replace('T', ' ') : '-'}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-ink">{log.action}</td>
                      <td className="py-2.5 pr-3 text-muted">{log.actor_username}</td>
                      <td className="py-2.5 text-muted">
                        {log.target_type}
                        {log.target_id ? ` · ${log.target_id}` : ''}
                        {log.detail ? ` · ${log.detail}` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
