import { useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, CloudUpload, FileUp, XCircle } from 'lucide-react'
import { apiFetch, type Role, type Visibility } from '../api/client'
import { useAuth } from '../AuthContext'
import { DOC_TYPE_LABELS, NODE_NAME_TO_CN, ROLE_LABELS, UPLOAD_TYPES_BY_ROLE, VISIBILITY_LABELS } from '../constants'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Select } from '../components/ui/input'
import { Spinner } from '../components/Spinner'

type TaskProgress = {
  task_id: string
  file: string
  doc_id?: string
  status: string
  done_list: string[]
  running_list: string[]
  error?: string
}

const TASK_STATUS_LABELS: Record<string, string> = {
  pending: '等待中',
  processing: '处理中',
  completed: '已完成',
  failed: '失败',
}

export default function UploadPage() {
  const { user } = useAuth()
  const role = (user?.role || 'student') as Role
  const allowedTypes = UPLOAD_TYPES_BY_ROLE[role] || []
  const fileRef = useRef<HTMLInputElement>(null)

  const [files, setFiles] = useState<File[]>([])
  const [docType, setDocType] = useState<string>(allowedTypes[0] || 'lesson_plan')
  const [visibility, setVisibility] = useState<Visibility>('private')
  const [allowedRoles, setAllowedRoles] = useState<Role[]>(['teacher'])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [tasks, setTasks] = useState<TaskProgress[]>([])

  useEffect(() => {
    if (allowedTypes.length && !allowedTypes.includes(docType as never)) setDocType(allowedTypes[0])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role])

  const polling = tasks.some(t => t.status === 'pending' || t.status === 'processing' || t.status === 'unknown')

  useEffect(() => {
    if (!polling) return
    const timer = window.setInterval(async () => {
      const active = tasks.filter(t => ['pending', 'processing', 'unknown'].includes(t.status))
      if (active.length === 0) return
      const updates = await Promise.all(
        active.map(async t => {
          try {
            const data = await apiFetch<{
              status: string
              done_list: string[]
              running_list: string[]
              doc_id?: string
            }>(`/api/import/status/${t.task_id}`)
            return {
              ...t,
              doc_id: data.doc_id || t.doc_id,
              status: data.status || 'processing',
              done_list: data.done_list || [],
              running_list: data.running_list || [],
            }
          } catch (err) {
            return { ...t, status: 'failed', error: err instanceof Error ? err.message : '状态查询失败' }
          }
        }),
      )
      setTasks(prev =>
        prev.map(t => {
          const u = updates.find(x => x.task_id === t.task_id)
          return u || t
        }),
      )
    }, 2000)
    return () => window.clearInterval(timer)
  }, [polling, tasks])

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files || [])
    setFiles(prev => {
      const names = new Set(prev.map(f => f.name))
      return [...prev, ...picked.filter(f => !names.has(f.name))]
    })
    e.target.value = ''
  }

  const canSubmit = useMemo(() => files.length > 0 && !!docType && !submitting, [files, docType, submitting])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return
    setError('')
    if (visibility === 'role' && allowedRoles.length === 0) {
      setError('按角色可见时至少选择一个角色')
      return
    }
    setSubmitting(true)
    try {
      const form = new FormData()
      files.forEach(f => form.append('files', f))
      form.append('doc_type', docType)
      form.append('visibility', visibility)
      if (visibility === 'role') allowedRoles.forEach(r => form.append('allowed_roles', r))
      const res = await apiFetch<{ message: string; task_ids: string[]; doc_ids: string[] }>('/api/import/upload', {
        method: 'POST',
        body: form,
      })
      const submitted = res.task_ids.map((task_id, i) => ({
        task_id,
        doc_id: res.doc_ids?.[i],
        file: files[i]?.name || `文件 ${i + 1}`,
        status: 'pending',
        done_list: [],
        running_list: [],
      }))
      setTasks(prev => [...submitted, ...prev])
      setFiles([])
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  function toggleRole(r: Role) {
    setAllowedRoles(prev => (prev.includes(r) ? prev.filter(x => x !== r) : [...prev, r]))
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">录入资料</p>
        <h1 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">录入资料</h1>
        <p className="mt-1.5 text-sm text-muted">
          支持 PDF 与 Markdown；录入后系统会依次完成解析、图片处理、切分、主体识别与向量入库。
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>上传与设置</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-5">
              <div>
                <span className="mb-1.5 block text-sm font-medium text-ink">选择文件</span>
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept=".pdf,.md"
                  className="hidden"
                  onChange={onPick}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-muted/40 bg-paper/50 px-4 py-8 text-center transition-colors hover:border-primary/50 hover:bg-primary-soft/50 cursor-pointer"
                >
                  <CloudUpload size={26} className="text-primary" aria-hidden />
                  <span className="mt-2 text-sm font-medium text-ink">点击选择 PDF 或 Markdown 文件</span>
                  <span className="mt-1 text-xs text-muted">支持一次选择多个文件，单文件最大 100MB</span>
                </button>
                {files.length > 0 && (
                  <ul className="mt-3 space-y-1.5">
                    {files.map(f => (
                      <li key={f.name} className="flex items-center justify-between gap-2 rounded-lg bg-paper px-3 py-2 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <FileUp size={15} className="shrink-0 text-muted" aria-hidden />
                          <span className="truncate text-ink">{f.name}</span>
                        </span>
                        <span className="shrink-0 text-xs text-muted">{(f.size / 1024 / 1024).toFixed(2)} MB</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="up-type" className="mb-1.5 block text-sm font-medium text-ink">
                    资料类型
                  </label>
                  <Select id="up-type" className="w-full" value={docType} onChange={e => setDocType(e.target.value)}>
                    {allowedTypes.map(t => (
                      <option key={t} value={t}>
                        {DOC_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <label htmlFor="up-visibility" className="mb-1.5 block text-sm font-medium text-ink">
                    可见范围
                  </label>
                  <Select
                    id="up-visibility"
                    className="w-full"
                    value={visibility}
                    onChange={e => setVisibility(e.target.value as Visibility)}
                  >
                    {Object.entries(VISIBILITY_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {visibility === 'role' && (
                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium text-ink">允许查阅的角色</legend>
                  <div className="flex flex-wrap gap-3">
                    {(['admin', 'director', 'teacher', 'student'] as Role[]).map(r => (
                      <label key={r} className="inline-flex items-center gap-1.5 text-sm text-ink">
                        <input type="checkbox" checked={allowedRoles.includes(r)} onChange={() => toggleRole(r)} />
                        {ROLE_LABELS[r]}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}

              {error && (
                <p className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
                  {error}
                </p>
              )}

              <Button type="submit" disabled={!canSubmit} className="w-full sm:w-auto">
                {submitting ? (
                  <>
                    <Spinner className="h-4 w-4" />
                    正在上传…
                  </>
                ) : (
                  `开始录入${files.length ? `（${files.length} 个文件）` : ''}`
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>处理进度</CardTitle>
          </CardHeader>
          <CardContent>
            {tasks.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted">提交文件后，这里会显示每个文件的处理阶段。</p>
            ) : (
              <ul className="space-y-4">
                {tasks.map(t => (
                  <li key={t.task_id} className="rounded-xl border border-line p-3">
                    <div className="flex items-start justify-between gap-2">
                      <span className="min-w-0 truncate text-sm font-medium text-ink">{t.file}</span>
                      <Badge
                        tone={
                          t.status === 'completed'
                            ? 'green'
                            : t.status === 'failed'
                              ? 'red'
                              : t.status === 'pending'
                                ? 'neutral'
                                : 'amber'
                        }
                      >
                        {t.status === 'processing' && <Spinner className="mr-1 h-3 w-3" />}
                        {TASK_STATUS_LABELS[t.status] || t.status}
                      </Badge>
                    </div>
                    {t.error && (
                      <p className="mt-2 flex items-center gap-1 text-xs text-danger">
                        <XCircle size={13} aria-hidden />
                        {t.error}
                      </p>
                    )}
                    {t.done_list.length > 0 && (
                      <ol className="mt-2 space-y-1">
                        {t.done_list.map(name => (
                          <li key={name} className="flex items-center gap-1.5 text-xs text-primary">
                            <CheckCircle2 size={13} aria-hidden />
                            {NODE_NAME_TO_CN[name] || name}
                          </li>
                        ))}
                        {t.running_list.map(name => (
                          <li key={name} className="flex items-center gap-1.5 text-xs text-muted">
                            <Spinner className="h-3 w-3" />
                            {NODE_NAME_TO_CN[name] || name}
                          </li>
                        ))}
                      </ol>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
