import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText, Pencil, RefreshCw, Search, Trash2 } from 'lucide-react'
import { apiFetch, patchJson, type DocumentItem, type Role, type Visibility } from '../api/client'
import { useAuth } from '../AuthContext'
import { DOC_TYPE_LABELS, ROLE_LABELS, STATUS_LABELS, VISIBILITY_LABELS } from '../constants'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { Input, Select } from '../components/ui/input'
import { Skeleton } from '../components/ui/skeleton'

const ROLE_OPTIONS: Role[] = ['admin', 'director', 'teacher', 'student']

function statusTone(status: string): 'green' | 'amber' | 'red' | 'neutral' {
  if (status === 'completed') return 'green'
  if (status === 'failed') return 'red'
  if (status === 'processing' || status === 'pending') return 'amber'
  return 'neutral'
}

export default function DocumentsPage() {
  const { user } = useAuth()
  const [docs, setDocs] = useState<DocumentItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [keyword, setKeyword] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [editing, setEditing] = useState<DocumentItem | null>(null)
  const [editVisibility, setEditVisibility] = useState<Visibility>('private')
  const [editRoles, setEditRoles] = useState<Role[]>([])
  const [saving, setSaving] = useState(false)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const data = await apiFetch<{ items: DocumentItem[]; total: number }>('/api/import/documents')
      setDocs(data.items)
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载资料失败')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return docs.filter(d => {
      if (typeFilter && d.doc_type !== typeFilter) return false
      if (!kw) return true
      return [d.file_title, d.item_name, d.owner_username, d.department].some(v => (v || '').toLowerCase().includes(kw))
    })
  }, [docs, keyword, typeFilter])

  function openEdit(doc: DocumentItem) {
    setEditing(doc)
    setEditVisibility(doc.visibility)
    setEditRoles(doc.allowed_roles || [])
  }

  async function saveEdit() {
    if (!editing) return
    setSaving(true)
    setError('')
    try {
      await patchJson(`/api/import/documents/${editing.doc_id}`, {
        visibility: editVisibility,
        allowed_roles: editVisibility === 'role' ? editRoles : [],
      })
      setEditing(null)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(doc: DocumentItem) {
    if (!window.confirm(`确定删除「${doc.file_title}」吗？该资料的切片与图片将一并清理。`)) return
    setError('')
    try {
      await apiFetch(`/api/import/documents/${doc.doc_id}`, { method: 'DELETE' })
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败')
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">资料目录</p>
          <h1 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">资料目录</h1>
          <p className="mt-1.5 text-sm text-muted">展示你当前有权查阅的全部资料；可管理的资料支持调整可见范围或删除。</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={() => void load()}>
            <RefreshCw size={15} aria-hidden />
            刷新
          </Button>
          {user && user.role !== 'student' && (
            <Link
              to="/upload"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white hover:bg-primary-dark"
            >
              录入资料
            </Link>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
        <div className="relative">
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" aria-hidden />
          <Input
            className="pl-9"
            placeholder="搜索标题、主体名称、上传人…"
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            aria-label="搜索资料"
          />
        </div>
        <Select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} aria-label="按资料类型筛选">
          <option value="">全部类型</option>
          {Object.entries(DOC_TYPE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </div>

      <Card className="overflow-hidden">
        {loading ? (
          <div className="space-y-3 p-5">
            {[0, 1, 2, 3].map(i => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-4 py-16 text-center">
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <FileText size={22} aria-hidden />
            </span>
            <p className="font-medium text-ink">{docs.length === 0 ? '暂无可查阅的资料' : '没有符合筛选条件的资料'}</p>
            <p className="mt-1 text-sm text-muted">
              {docs.length === 0 ? '资料被录入并完成处理后，会出现在这里。' : '试试调整关键词或类型筛选。'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-line bg-paper/60 text-left text-xs text-muted">
                  <th className="px-5 py-3 font-medium">资料标题</th>
                  <th className="px-3 py-3 font-medium">类型</th>
                  <th className="px-3 py-3 font-medium">可见范围</th>
                  <th className="px-3 py-3 font-medium">上传人</th>
                  <th className="px-3 py-3 font-medium">状态</th>
                  <th className="px-3 py-3 text-right font-medium">切片</th>
                  <th className="px-5 py-3 text-right font-medium">操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map(doc => (
                  <tr key={doc.doc_id} className="border-b border-line/60 last:border-0 hover:bg-paper/50">
                    <td className="max-w-72 px-5 py-3">
                      <div className="truncate font-medium text-ink" title={doc.file_title}>
                        {doc.file_title}
                      </div>
                      {doc.item_name && <div className="truncate text-xs text-muted">{doc.item_name}</div>}
                    </td>
                    <td className="px-3 py-3 text-muted">{DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}</td>
                    <td className="px-3 py-3">
                      <Badge tone={doc.visibility === 'public' ? 'green' : doc.visibility === 'role' ? 'blue' : 'neutral'}>
                        {VISIBILITY_LABELS[doc.visibility] || doc.visibility}
                      </Badge>
                      {doc.visibility === 'role' && (doc.allowed_roles || []).length > 0 && (
                        <div className="mt-1 text-xs text-muted">
                          {doc.allowed_roles.map(r => ROLE_LABELS[r] || r).join('、')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-muted">
                      {doc.owner_username || '-'}
                      {doc.department && <div className="text-xs">{doc.department}</div>}
                    </td>
                    <td className="px-3 py-3">
                      <Badge tone={statusTone(doc.status)}>{STATUS_LABELS[doc.status] || doc.status}</Badge>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-ink">{doc.chunk_count ?? 0}</td>
                    <td className="px-5 py-3">
                      <div className="flex justify-end gap-1">
                        {doc.can_manage && (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => openEdit(doc)} aria-label={`调整 ${doc.file_title} 的权限`}>
                              <Pencil size={14} aria-hidden />
                            </Button>
                            <Button variant="ghost" size="sm" onClick={() => void handleDelete(doc)} aria-label={`删除 ${doc.file_title}`}>
                              <Trash2 size={14} aria-hidden />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4" role="dialog" aria-modal="true" aria-label="调整可见范围">
          <Card className="w-full max-w-md p-5">
            <h2 className="font-serif text-lg font-semibold text-ink">调整可见范围</h2>
            <p className="mt-1 truncate text-sm text-muted">{editing.file_title}</p>
            <div className="mt-4">
              <label htmlFor="edit-visibility" className="mb-1.5 block text-sm font-medium text-ink">
                可见范围
              </label>
              <Select
                id="edit-visibility"
                className="w-full"
                value={editVisibility}
                onChange={e => setEditVisibility(e.target.value as Visibility)}
              >
                {Object.entries(VISIBILITY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </div>
            {editVisibility === 'role' && (
              <fieldset className="mt-4">
                <legend className="mb-1.5 text-sm font-medium text-ink">允许查阅的角色</legend>
                <div className="flex flex-wrap gap-3">
                  {ROLE_OPTIONS.map(role => (
                    <label key={role} className="inline-flex items-center gap-1.5 text-sm text-ink">
                      <input
                        type="checkbox"
                        checked={editRoles.includes(role)}
                        onChange={e =>
                          setEditRoles(prev => (e.target.checked ? [...prev, role] : prev.filter(r => r !== role)))
                        }
                      />
                      {ROLE_LABELS[role]}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setEditing(null)}>
                取消
              </Button>
              <Button size="sm" disabled={saving} onClick={() => void saveEdit()}>
                {saving ? '保存中…' : '保存'}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
