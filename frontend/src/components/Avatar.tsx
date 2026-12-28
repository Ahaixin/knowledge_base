import { useEffect, useState } from 'react'
import type { User } from '../api/client'
import { cn } from '../lib'

type Props = {
  user?: Pick<User, 'display_name' | 'username' | 'avatar_url'> | null
  size?: number
  className?: string
}

/** 头像：优先显示预签名 avatar_url；加载失败或为空时回退到姓名首字。 */
export default function Avatar({ user, size = 36, className }: Props) {
  const [failed, setFailed] = useState(false)
  const url = user?.avatar_url || ''
  useEffect(() => {
    setFailed(false)
  }, [url])

  const initial = (user?.display_name || user?.username || '?').trim().slice(0, 1).toUpperCase()
  const style = { width: size, height: size, fontSize: Math.max(12, Math.round(size * 0.42)) }

  if (url && !failed) {
    return (
      <img
        src={url}
        alt={`${user?.display_name || user?.username || '用户'}的头像`}
        style={style}
        onError={() => setFailed(true)}
        className={cn('shrink-0 rounded-full border border-line object-cover', className)}
      />
    )
  }
  return (
    <span
      style={style}
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-full bg-primary-soft font-semibold text-primary',
        className,
      )}
    >
      {initial}
    </span>
  )
}
