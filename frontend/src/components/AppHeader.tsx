import { useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import * as Dialog from '@radix-ui/react-dialog'
import { BookOpen, ChevronDown, House, LayoutDashboard, Library, LogIn, LogOut, Menu, MessageSquare, Shield, Upload, UserRound, X } from 'lucide-react'
import { useAuth } from '../AuthContext'
import { ROLE_LABELS } from '../constants'
import { buttonVariants } from './ui/button'
import { cn } from '../lib'
import Avatar from './Avatar'

export type NavItem = { to: string; label: string; icon: React.ReactNode }

export function navItemsFor(role?: string | null): NavItem[] {
  const items: NavItem[] = []
  if (!role) {
    return items
  }
  if (['admin', 'director', 'teacher'].includes(role)) {
    items.push({ to: '/dashboard', label: '工作台', icon: <LayoutDashboard size={16} aria-hidden /> })
  }
  items.push({ to: '/documents', label: '资料目录', icon: <Library size={16} aria-hidden /> })
  if (role && role !== 'student') {
    items.push({ to: '/upload', label: '录入资料', icon: <Upload size={16} aria-hidden /> })
  }
  items.push({ to: '/chat', label: '知识问答', icon: <MessageSquare size={16} aria-hidden /> })
  if (role === 'admin') {
    items.push({ to: '/admin', label: '系统管理', icon: <Shield size={16} aria-hidden /> })
  }
  return items
}

export default function AppHeader() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [drawerOpen, setDrawerOpen] = useState(false)

  async function handleLogout() {
    await logout()
    navigate('/login', { replace: true })
  }

  const nav = navItemsFor(user?.role)
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    cn(
      'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
      isActive ? 'bg-primary-soft text-primary' : 'text-muted hover:bg-paper hover:text-ink',
    )

  return (
    <header className="sticky top-0 z-40 border-b border-line/80 bg-paper/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2" aria-label="掌柜智库首页">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-white">
            <BookOpen size={18} aria-hidden />
          </span>
          <span className="font-serif text-xl font-semibold tracking-tight text-ink">掌柜智库</span>
        </Link>

        {user && (
          <nav className="hidden items-center gap-1 lg:flex" aria-label="主导航">
            {nav.map(item => (
              <NavLink key={item.to} to={item.to} end={item.to === '/'} className={linkClass}>
                {item.icon}
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}

        <div className="flex items-center gap-2">
          {user ? (
            <>
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    className="inline-flex items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-2.5 text-sm transition-colors hover:border-primary/40 cursor-pointer"
                    aria-label="账号菜单"
                  >
                    <Avatar user={user} size={30} />
                    <span className="hidden max-w-24 truncate font-medium text-ink sm:inline">
                      {user.display_name || user.username}
                    </span>
                    <ChevronDown size={14} className="text-muted" aria-hidden />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="end"
                    sideOffset={8}
                    className="z-50 min-w-48 rounded-xl border border-line bg-surface p-1.5 card-shadow"
                  >
                    <div className="px-2.5 py-2">
                      <div className="truncate text-sm font-semibold text-ink">{user.display_name || user.username}</div>
                      <div className="text-xs text-muted">
                        {ROLE_LABELS[user.role]} · {user.username}
                      </div>
                    </div>
                    <DropdownMenu.Separator className="my-1 h-px bg-line" />
                    <DropdownMenu.Item asChild>
                      <Link
                        to="/profile"
                        className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-ink outline-none hover:bg-primary-soft"
                      >
                        <UserRound size={15} aria-hidden />
                        个人资料
                      </Link>
                    </DropdownMenu.Item>
                    <DropdownMenu.Item
                      onSelect={() => void handleLogout()}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-danger outline-none hover:bg-danger-soft"
                    >
                      <LogOut size={15} aria-hidden />
                      退出登录
                    </DropdownMenu.Item>
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
              <button
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-ink lg:hidden"
                onClick={() => setDrawerOpen(true)}
                aria-label="打开导航菜单"
              >
                <Menu size={18} aria-hidden />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className={cn(
                  buttonVariants({ variant: 'ghost', size: 'sm' }),
                  location.pathname === '/login' && 'bg-primary-soft text-primary',
                )}
              >
                <LogIn size={15} aria-hidden />
                登录
              </Link>
              <Link to="/register" className={buttonVariants({ variant: 'primary', size: 'sm' })}>
                注册
              </Link>
              <button
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-line text-ink lg:hidden"
                onClick={() => setDrawerOpen(true)}
                aria-label="打开导航菜单"
              >
                <Menu size={18} aria-hidden />
              </button>
            </div>
          )}
        </div>
      </div>

      <Dialog.Root open={drawerOpen} onOpenChange={setDrawerOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/30" />
          <Dialog.Content className="fixed inset-y-0 right-0 z-50 flex w-72 max-w-[85vw] flex-col bg-surface p-4 card-shadow">
            <div className="mb-4 flex items-center justify-between">
              <Dialog.Title className="font-serif text-lg font-semibold">导航</Dialog.Title>
              <Dialog.Close asChild>
                <button className="inline-flex h-9 w-9 items-center justify-center rounded-lg hover:bg-paper" aria-label="关闭导航">
                  <X size={18} aria-hidden />
                </button>
              </Dialog.Close>
            </div>
            <nav className="flex flex-col gap-1" aria-label="移动端导航">
              <NavLink
                to="/"
                end
                onClick={() => setDrawerOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium',
                    isActive ? 'bg-primary-soft text-primary' : 'text-ink hover:bg-paper',
                  )
                }
              >
                <House size={16} aria-hidden />
                首页
              </NavLink>
              {nav.map(item => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/'}
                  onClick={() => setDrawerOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium',
                      isActive ? 'bg-primary-soft text-primary' : 'text-ink hover:bg-paper',
                    )
                  }
                >
                  {item.icon}
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="mt-auto border-t border-line pt-3">
              {user && (
                <Link
                  to="/profile"
                  onClick={() => setDrawerOpen(false)}
                  className="flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-ink hover:bg-paper"
                >
                  <Avatar user={user} size={26} />
                  {user.display_name || user.username}
                </Link>
              )}
              {user ? (
                <button
                  onClick={() => {
                    setDrawerOpen(false)
                    void handleLogout()
                  }}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-danger hover:bg-danger-soft"
                >
                  <LogOut size={15} aria-hidden />
                  退出登录
                </button>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setDrawerOpen(false)}
                  className="mt-1 flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-ink hover:bg-paper"
                >
                  <LogIn size={15} aria-hidden />
                  登录
                </Link>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </header>
  )
}
