import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, FileText, MessageSquare, ScrollText, Users } from 'lucide-react'
import { fetchDashboard, type DashboardStats, type RecentDocument } from '../api/client'
import { useAuth } from '../AuthContext'
import { DOC_TYPE_LABELS, ROLE_LABELS, STATUS_LABELS, VISIBILITY_LABELS } from '../constants'
import { Badge } from '../components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Skeleton } from '../components/ui/skeleton'
import KpiCard from '../components/dashboard/KpiCard'
import { DocTypeChart, RoleChart, StatusChart, TrendChart, VisibilityChart } from '../components/dashboard/Charts'

function statusTone(status: string): 'green' | 'amber' | 'red' | 'neutral' {
  if (status === 'completed') return 'green'
  if (status === 'failed') return 'red'
  if (status === 'processing' || status === 'pending') return 'amber'
  return 'neutral'
}

function RecentDocs({ docs }: { docs: RecentDocument[] }) {
  if (docs.length === 0) {
    return <p className="py-6 text-center text-sm text-muted">暂无资料记录</p>
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs text-muted">
            <th className="py-2 pr-3 font-medium">资料标题</th>
            <th className="py-2 pr-3 font-medium">类型</th>
            <th className="py-2 pr-3 font-medium">可见范围</th>
            <th className="py-2 pr-3 font-medium">状态</th>
            <th className="py-2 text-right font-medium">切片数</th>
          </tr>
        </thead>
        <tbody>
          {docs.map(doc => (
            <tr key={doc.doc_id} className="border-b border-line/60 last:border-0">
              <td className="max-w-56 truncate py-2.5 pr-3 font-medium text-ink">{doc.file_title || doc.doc_id}</td>
              <td className="py-2.5 pr-3 text-muted">{DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}</td>
              <td className="py-2.5 pr-3 text-muted">{VISIBILITY_LABELS[doc.visibility] || doc.visibility}</td>
              <td className="py-2.5 pr-3">
                <Badge tone={statusTone(doc.status)}>{STATUS_LABELS[doc.status] || doc.status}</Badge>
              </td>
              <td className="py-2.5 text-right tabular-nums text-ink">{doc.chunk_count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default function DashboardPage() {
  const { user } = useAuth()
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let alive = true
    setLoading(true)
    setError('')
    fetchDashboard()
      .then(data => {
        if (alive) setStats(data)
      })
      .catch(err => {
        if (alive) setError(err instanceof Error ? err.message : '加载统计数据失败')
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [reloadKey])

  const scopeText = stats
    ? stats.scope.includes('system')
      ? '全系统范围（全量数据与系统配置）'
      : stats.scope.includes('library')
        ? '我的工作 + 可查阅资料库'
        : '我的工作'
    : ''

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">工作台</p>
          <h1 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">
            {user?.display_name || user?.username}，欢迎回来
          </h1>
          {stats && (
            <p className="mt-1.5 text-sm text-muted">
              当前角色：{ROLE_LABELS[stats.role]} · 数据范围：{scopeText}
            </p>
          )}
        </div>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setReloadKey(k => k + 1)}
            className="text-sm font-medium text-primary hover:underline cursor-pointer"
          >
            刷新数据
          </button>
          <Link to="/upload" className="text-sm font-medium text-primary hover:underline">
            录入新资料 →
          </Link>
        </div>
      </div>

      {loading && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map(i => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      )}

      {!loading && error && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-danger/20 bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setReloadKey(k => k + 1)}
            className="rounded-lg border border-danger/30 px-3 py-1 text-xs font-medium hover:bg-danger hover:text-white cursor-pointer"
          >
            重试
          </button>
        </div>
      )}

      {!loading && stats && (
        <>
          {/* 我的工作 */}
          <section className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <KpiCard
                label="我上传的资料"
                value={stats.mine.documents.total}
                hint={`切片总数 ${stats.mine.documents.chunk_total}`}
                icon={<FileText size={18} aria-hidden />}
              />
              <KpiCard
                label="我的提问"
                value={stats.mine.questions.total}
                hint={`会话数 ${stats.mine.questions.sessions}`}
                icon={<MessageSquare size={18} aria-hidden />}
              />
              <KpiCard
                label="近 7 天活跃"
                value={stats.mine.trend.reduce((s, p) => s + p.count, 0)}
                hint="近 7 天提问次数"
                icon={<Activity size={18} aria-hidden />}
              />
              <KpiCard
                label="我完成的资料"
                value={stats.mine.documents.by_status.completed || 0}
                hint={`失败 ${stats.mine.documents.by_status.failed || 0} · 处理中 ${(stats.mine.documents.by_status.processing || 0) + (stats.mine.documents.by_status.pending || 0)}`}
                icon={<ScrollText size={18} aria-hidden />}
              />
            </div>
            <div className="grid gap-4 lg:grid-cols-3">
              <Card className="lg:col-span-2">
                <CardHeader>
                  <CardTitle>近 7 天提问趋势</CardTitle>
                </CardHeader>
                <CardContent>
                  <TrendChart data={stats.mine.trend} />
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle>我的资料类型分布</CardTitle>
                </CardHeader>
                <CardContent>
                  <DocTypeChart data={stats.mine.documents.by_type} />
                </CardContent>
              </Card>
            </div>
            {stats.mine.documents.total > 0 && (
              <Card>
                <CardHeader>
                  <CardTitle>我最近上传的资料</CardTitle>
                </CardHeader>
                <CardContent>
                  <RecentDocs docs={stats.mine.recent_documents} />
                </CardContent>
              </Card>
            )}
          </section>

          {/* 主任：可查阅资料库 */}
          {stats.library && (
            <section className="space-y-4 border-t border-line pt-6">
              <div>
                <h2 className="font-serif text-xl font-semibold text-ink">资料库概览</h2>
                <p className="text-sm text-muted">统计范围为你当前有权查阅的全部资料（公开、按角色授权及本人上传）。</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <KpiCard label="可见资料总数" value={stats.library.total} icon={<FileText size={18} aria-hidden />} />
                <KpiCard label="切片总数" value={stats.library.chunk_total} />
                <KpiCard label="已完成资料" value={stats.library.by_status.completed || 0} />
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>资料类型分布</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <DocTypeChart data={stats.library.by_type} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>可见范围分布</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <VisibilityChart data={stats.library.by_visibility} />
                  </CardContent>
                </Card>
              </div>
              <Card>
                <CardHeader>
                  <CardTitle>最近可见资料</CardTitle>
                </CardHeader>
                <CardContent>
                  <RecentDocs docs={stats.library.recent_documents} />
                </CardContent>
              </Card>
            </section>
          )}

          {/* 管理员：全系统 */}
          {stats.system && (
            <section className="space-y-4 border-t border-line pt-6">
              <div>
                <h2 className="font-serif text-xl font-semibold text-ink">全系统概览</h2>
                <p className="text-sm text-muted">统计范围覆盖全部用户、全部资料与全站问答。</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  label="系统用户"
                  value={stats.system.users.total}
                  hint={`启用 ${stats.system.users.active} 人`}
                  icon={<Users size={18} aria-hidden />}
                />
                <KpiCard
                  label="全站资料"
                  value={stats.system.documents.total}
                  hint={`切片 ${stats.system.documents.chunk_total} · 商品/资料主体 ${stats.system.documents.item_names}`}
                  icon={<FileText size={18} aria-hidden />}
                />
                <KpiCard
                  label="全站提问"
                  value={stats.system.qa.questions}
                  hint={`会话 ${stats.system.qa.sessions}`}
                  icon={<MessageSquare size={18} aria-hidden />}
                />
                <KpiCard
                  label="近 7 天提问"
                  value={stats.system.qa.trend.reduce((s, p) => s + p.count, 0)}
                  hint="全站"
                  icon={<Activity size={18} aria-hidden />}
                />
              </div>
              <div className="grid gap-4 lg:grid-cols-3">
                <Card className="lg:col-span-2">
                  <CardHeader>
                    <CardTitle>全站近 7 天提问趋势</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <TrendChart data={stats.system.qa.trend} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>用户角色分布</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <RoleChart data={stats.system.users.by_role} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>全站资料类型</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <DocTypeChart data={stats.system.documents.by_type} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>全站可见范围</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <VisibilityChart data={stats.system.documents.by_visibility} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>资料处理状态</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <StatusChart data={stats.system.documents.by_status} />
                  </CardContent>
                </Card>
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <Card>
                  <CardHeader>
                    <CardTitle>最近上传资料</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <RecentDocs docs={stats.system.recent_documents} />
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader>
                    <CardTitle>最近审计日志</CardTitle>
                  </CardHeader>
                  <CardContent>
                    {stats.system.recent_audit_logs.length === 0 ? (
                      <p className="py-6 text-center text-sm text-muted">暂无审计记录</p>
                    ) : (
                      <ul className="divide-y divide-line/60 text-sm">
                        {stats.system.recent_audit_logs.map((log, i) => (
                          <li key={i} className="flex items-start justify-between gap-3 py-2.5">
                            <div className="min-w-0">
                              <div className="font-medium text-ink">{log.action}</div>
                              <div className="truncate text-xs text-muted">
                                {log.actor_username} · {log.target_type} · {log.detail}
                              </div>
                            </div>
                            <span className="shrink-0 text-xs text-muted">
                              {log.ts ? String(log.ts).slice(0, 16).replace('T', ' ') : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              </div>
            </section>
          )}
        </>
      )}
    </div>
  )
}
