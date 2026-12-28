import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, BookOpen } from 'lucide-react'
import { useAuth } from '../AuthContext'
import { Button } from '../components/ui/button'
import { Input, Label } from '../components/ui/input'

export default function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (!username.trim() || !password) {
      setError('请输入用户名和密码')
      return
    }
    setSubmitting(true)
    try {
      const loggedIn = await login(username.trim(), password)
      navigate(loggedIn.role === 'student' ? '/documents' : '/dashboard', { replace: true })
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-primary p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" aria-hidden />
        <div className="pointer-events-none absolute -bottom-32 -left-20 h-80 w-80 rounded-full bg-amber/20 blur-3xl" aria-hidden />
        <Link to="/" className="relative flex items-center gap-2 text-white">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
            <BookOpen size={18} aria-hidden />
          </span>
          <span className="font-serif text-xl font-semibold">掌柜智库</span>
        </Link>
        <div className="relative">
          <p className="eyebrow !text-white/70">KNOWLEDGE BASE</p>
          <h1 className="mt-3 font-serif text-4xl font-semibold leading-tight">
            把分散的资料，
            <br />
            变成可问答的知识。
          </h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/75">
            分级授权 · 资料录入 · 知识问答，让每一份大纲与教案都能被需要的人找到。
          </p>
        </div>
        <p className="relative text-xs text-white/60">© {new Date().getFullYear()} 掌柜智库 · 企业知识库</p>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <Link to="/" className="mb-8 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeft size={15} aria-hidden />
          返回首页
        </Link>
        <div className="mx-auto w-full max-w-sm flex-1">
          <p className="eyebrow">登录</p>
          <h2 className="mt-2 font-serif text-3xl font-semibold text-ink">欢迎回来</h2>
          <p className="mt-2 text-sm text-muted">使用账号密码登录，进入你的知识空间。</p>

          <form onSubmit={handleSubmit} className="mt-8 space-y-4" noValidate>
            <div>
              <Label htmlFor="username">用户名</Label>
              <Input
                id="username"
                name="username"
                autoComplete="username"
                placeholder="请输入用户名"
                value={username}
                onChange={e => setUsername(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="password">密码</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="请输入密码"
                value={password}
                onChange={e => setPassword(e.target.value)}
              />
            </div>
            {error && (
              <p className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={submitting}>
              {submitting ? '正在登录…' : '登录'}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted">
            还没有账号？
            <Link to="/register" className="ml-1 font-medium text-primary hover:underline">
              学生自助注册
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}
