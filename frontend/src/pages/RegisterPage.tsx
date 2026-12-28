import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, CheckCircle2 } from 'lucide-react'
import { postJson } from '../api/client'
import { Button } from '../components/ui/button'
import { Input, Label } from '../components/ui/input'

export default function RegisterPage() {
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [department, setDepartment] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [done, setDone] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    if (username.trim().length < 3) {
      setError('用户名长度需为 3–32 位')
      return
    }
    if (password.length < 8) {
      setError('密码长度至少 8 位')
      return
    }
    if (password !== confirm) {
      setError('两次输入的密码不一致')
      return
    }
    setSubmitting(true)
    try {
      await postJson('/api/auth/register', {
        username: username.trim(),
        password,
        email: email.trim() || undefined,
        display_name: displayName.trim() || undefined,
        department: department.trim() || undefined,
      })
      setDone(true)
      window.setTimeout(() => navigate('/login', { replace: true }), 1200)
    } catch (err) {
      setError(err instanceof Error ? err.message : '注册失败，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-2">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-ink p-12 text-paper lg:flex">
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-96 w-96 rounded-full bg-primary/40 blur-3xl" aria-hidden />
        <p className="eyebrow !text-amber">STUDENT ACCESS</p>
        <div className="relative">
          <h1 className="font-serif text-4xl font-semibold leading-tight">自助注册</h1>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-paper/70">
            自助注册默认获得「学生」身份，可查阅被设为公开开放的资料并与知识库问答。
          </p>
          <ul className="mt-6 space-y-2 text-sm text-paper/80">
            <li>· 主任、教师及管理员账号由管理员在后台创建</li>
            <li>· 你的会话记录仅本人可见</li>
            <li>· 如需查阅限定范围资料，请联系管理员调整角色</li>
          </ul>
        </div>
        <p className="relative text-xs text-paper/50">© {new Date().getFullYear()} 掌柜智库 · 企业知识库</p>
      </aside>

      <main className="flex flex-col px-5 py-8 sm:px-10">
        <Link to="/" className="mb-8 inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink">
          <ArrowLeft size={15} aria-hidden />
          返回首页
        </Link>
        <div className="mx-auto w-full max-w-sm flex-1">
          <p className="eyebrow">注册</p>
          <h2 className="mt-2 font-serif text-3xl font-semibold text-ink">创建学生账号</h2>

          {done ? (
            <div className="mt-8 flex items-start gap-3 rounded-xl border border-primary/20 bg-primary-soft p-4 text-sm text-primary">
              <CheckCircle2 size={18} className="mt-0.5 shrink-0" aria-hidden />
              <div>
                注册成功，正在跳转到登录页…
                <Link to="/login" className="ml-1 font-medium underline">
                  立即登录
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-8 space-y-4" noValidate>
              <div>
                <Label htmlFor="reg-username">用户名 *</Label>
                <Input
                  id="reg-username"
                  autoComplete="username"
                  placeholder="3–32 位，登录时使用"
                  value={username}
                  onChange={e => setUsername(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="reg-display">显示名称</Label>
                <Input
                  id="reg-display"
                  placeholder="例如：张三"
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label htmlFor="reg-email">邮箱</Label>
                  <Input
                    id="reg-email"
                    type="email"
                    placeholder="可选"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="reg-dept">院系/部门</Label>
                  <Input
                    id="reg-dept"
                    placeholder="可选"
                    value={department}
                    onChange={e => setDepartment(e.target.value)}
                  />
                </div>
              </div>
              <div>
                <Label htmlFor="reg-password">密码 *</Label>
                <Input
                  id="reg-password"
                  type="password"
                  autoComplete="new-password"
                  placeholder="至少 8 位"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="reg-confirm">确认密码 *</Label>
                <Input
                  id="reg-confirm"
                  type="password"
                  autoComplete="new-password"
                  placeholder="再次输入密码"
                  value={confirm}
                  onChange={e => setConfirm(e.target.value)}
                />
              </div>
              {error && (
                <p className="rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
                  {error}
                </p>
              )}
              <Button type="submit" className="w-full" disabled={submitting}>
                {submitting ? '正在注册…' : '注册学生账号'}
              </Button>
            </form>
          )}

          <p className="mt-6 text-center text-sm text-muted">
            已有账号？
            <Link to="/login" className="ml-1 font-medium text-primary hover:underline">
              去登录
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}
