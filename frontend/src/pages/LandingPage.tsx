import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import {
  ArrowRight,
  BookOpen,
  FileSearch,
  Layers,
  Lock,
  MessageSquareText,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react'
import AppHeader from '../components/AppHeader'
import HeroScene from '../components/landing/HeroScene'
import { buttonVariants } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { ROLE_LABELS } from '../constants'
import { useAuth } from '../AuthContext'

const FEATURES = [
  {
    icon: <Layers size={20} aria-hidden />,
    title: '资料全链路处理',
    desc: 'PDF 解析为 Markdown、图片摘要、结构化切分、主体识别与双向量入库，一次上传自动完成。',
  },
  {
    icon: <FileSearch size={20} aria-hidden />,
    title: '四路混合检索',
    desc: '向量检索、HyDE 假设文档检索、联网检索与知识图谱并行召回，经 RRF 融合与重排后生成答案。',
  },
  {
    icon: <ShieldCheck size={20} aria-hidden />,
    title: '分级权限控制',
    desc: '管理员、主任、教师、学生四级角色；资料支持公开、按角色、仅本人三种可见范围。',
  },
  {
    icon: <MessageSquareText size={20} aria-hidden />,
    title: '可溯源的问答',
    desc: '答案基于授权范围内的切片生成，附带来源标注与相关图片，历史会话按用户隔离。',
  },
]

const STEPS = [
  { no: '01', title: '录入资料', desc: '上传 PDF / Markdown，选择资料类型与可见范围。' },
  { no: '02', title: '自动建库', desc: '系统解析、切分、向量化并写入向量库与资料目录。' },
  { no: '03', title: '授权问答', desc: '在权限范围内提问，获得带出处的答案与参考图片。' },
]

const ROLES = [
  { role: 'admin' as const, scope: '全量资料、用户管理与系统配置' },
  { role: 'director' as const, scope: '大纲、教案、题库的录入与查询，管理本人上传资料' },
  { role: 'teacher' as const, scope: '教案、题库录入；查阅公开、授权及本人资料' },
  { role: 'student' as const, scope: '查阅公开开放的资料，与知识库问答' },
]

const STACK = ['FastAPI', 'LangGraph', 'Milvus', 'BGE-M3', 'BGE-Reranker', 'MinerU', 'MongoDB', 'MinIO', 'React', 'Three.js']

function SectionTitle({ eyebrow, title, desc }: { eyebrow: string; title: string; desc?: string }) {
  return (
    <div className="max-w-2xl">
      <p className="eyebrow">{eyebrow}</p>
      <h2 className="mt-2 font-serif text-3xl font-semibold tracking-tight text-ink sm:text-4xl">{title}</h2>
      {desc && <p className="mt-3 text-base leading-relaxed text-muted">{desc}</p>}
    </div>
  )
}

export default function LandingPage() {
  const { user } = useAuth()
  const primaryTo = user ? (user.role === 'student' ? '/documents' : '/dashboard') : '/login'

  return (
    <div className="min-h-dvh bg-paper">
      <AppHeader />
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            className="pointer-events-none absolute -right-32 -top-24 h-[420px] w-[420px] rounded-full bg-primary-soft blur-3xl"
            aria-hidden
          />
          <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-2 lg:gap-6">
            <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}>
              <p className="eyebrow">ENTERPRISE KNOWLEDGE BASE · 知识库</p>
              <h1 className="mt-4 font-serif text-4xl font-semibold leading-[1.15] tracking-tight text-ink sm:text-5xl lg:text-[3.4rem]">
                把分散的资料，
                <br />
                变成可问答的知识。
              </h1>
              <p className="mt-5 max-w-lg text-base leading-relaxed text-muted">
                面向教学资料与设备手册的企业级知识库：分级授权录入、自动解析建库、带出处的智能问答。
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to={primaryTo} className={buttonVariants({ size: 'lg' })}>
                  {user ? '进入工作台' : '开始使用'}
                  <ArrowRight size={18} aria-hidden />
                </Link>
                <a href="#workflow" className={buttonVariants({ variant: 'secondary', size: 'lg' })}>
                  了解工作流程
                </a>
              </div>
              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6">
                <div>
                  <dt className="text-xs text-muted">角色分级</dt>
                  <dd className="mt-1 font-serif text-2xl font-semibold text-ink">4 级</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">检索通道</dt>
                  <dd className="mt-1 font-serif text-2xl font-semibold text-ink">4 路</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">可见范围</dt>
                  <dd className="mt-1 font-serif text-2xl font-semibold text-ink">3 种</dd>
                </div>
              </dl>
            </motion.div>
            <motion.div
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="h-[300px] sm:h-[380px] lg:h-[460px]"
            >
              <HeroScene />
            </motion.div>
          </div>
        </section>

        {/* Features */}
        <section className="border-t border-line bg-surface/60 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle eyebrow="FEATURES · 核心能力" title="从录入到问答，一套完整的知识闭环" />
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f, i) => (
                <motion.div
                  key={f.title}
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-60px' }}
                  transition={{ duration: 0.4, delay: i * 0.06 }}
                >
                  <Card className="h-full p-5">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                      {f.icon}
                    </span>
                    <h3 className="mt-4 font-semibold text-ink">{f.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted">{f.desc}</p>
                  </Card>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Workflow */}
        <section id="workflow" className="scroll-mt-20 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle eyebrow="WORKFLOW · 工作流程" title="三步完成知识沉淀与使用" />
            <div className="mt-10 grid gap-4 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <motion.div
                  key={s.no}
                  initial={{ opacity: 0, y: 14 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-60px' }}
                  transition={{ duration: 0.4, delay: i * 0.08 }}
                >
                  <Card className="h-full p-6">
                    <div className="flex items-center gap-3">
                      <span className="font-serif text-3xl font-semibold text-amber">{s.no}</span>
                      <span className="h-px flex-1 bg-line" aria-hidden />
                    </div>
                    <h3 className="mt-4 text-lg font-semibold text-ink">{s.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted">{s.desc}</p>
                  </Card>
                </motion.div>
              ))}
            </div>
          </div>
        </section>

        {/* Roles */}
        <section className="border-y border-line bg-surface/60 py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle eyebrow="ROLES · 角色权限" title="谁可以看什么，由角色与可见范围共同决定" />
            <div className="mt-10 overflow-hidden rounded-2xl border border-line bg-surface">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line bg-paper/70 text-left text-xs text-muted">
                    <th className="px-5 py-3 font-medium">角色</th>
                    <th className="px-5 py-3 font-medium">权限范围</th>
                  </tr>
                </thead>
                <tbody>
                  {ROLES.map(r => (
                    <tr key={r.role} className="border-b border-line/60 last:border-0">
                      <td className="whitespace-nowrap px-5 py-4">
                        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                          <Lock size={14} className="text-primary" aria-hidden />
                          {ROLE_LABELS[r.role]}
                        </span>
                      </td>
                      <td className="px-5 py-4 text-muted">{r.scope}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* Tech stack */}
        <section className="py-16 sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <SectionTitle eyebrow="TECH · 技术栈" title="现代化、可本地部署的技术组合" />
            <div className="mt-8 flex flex-wrap gap-2">
              {STACK.map(t => (
                <span
                  key={t}
                  className="rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm font-medium text-ink"
                >
                  {t}
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* CTA */}
        <section className="pb-16 sm:pb-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="relative overflow-hidden rounded-3xl bg-primary px-6 py-12 text-center text-white sm:px-12 sm:py-16">
              <div className="pointer-events-none absolute -left-16 -top-16 h-64 w-64 rounded-full bg-white/10 blur-3xl" aria-hidden />
              <div className="pointer-events-none absolute -bottom-20 -right-10 h-64 w-64 rounded-full bg-amber/25 blur-3xl" aria-hidden />
              <p className="eyebrow !text-white/70">GET STARTED</p>
              <h2 className="relative mt-3 font-serif text-3xl font-semibold sm:text-4xl">
                现在就把你的资料变成知识库
              </h2>
              <p className="relative mx-auto mt-3 max-w-lg text-sm text-white/75">
                登录后上传第一份资料，或注册学生账号开始提问。
              </p>
              <div className="relative mt-8 flex flex-wrap justify-center gap-3">
                <Link
                  to={primaryTo}
                  className="inline-flex h-12 items-center gap-2 rounded-lg bg-white px-6 text-sm font-medium text-primary transition-colors hover:bg-paper"
                >
                  <Sparkles size={16} aria-hidden />
                  {user ? '进入工作台' : '登录开始使用'}
                </Link>
                <Link
                  to="/register"
                  className="inline-flex h-12 items-center gap-2 rounded-lg border border-white/40 px-6 text-sm font-medium text-white transition-colors hover:bg-white/10"
                >
                  <Upload size={16} aria-hidden />
                  学生注册
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line py-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 text-sm text-muted sm:px-6">
          <span className="inline-flex items-center gap-2">
            <BookOpen size={16} className="text-primary" aria-hidden />
            掌柜智库 · 企业知识库
          </span>
          <span>© {new Date().getFullYear()} 掌柜智库 · 本地部署版本</span>
        </div>
      </footer>
    </div>
  )
}
