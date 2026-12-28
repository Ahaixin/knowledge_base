import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, CheckCircle2, KeyRound, Trash2, UserRound } from 'lucide-react'
import { changePassword, deleteAvatar, updateProfile, uploadAvatar } from '../api/client'
import { useAuth } from '../AuthContext'
import { ROLE_LABELS } from '../constants'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Input, Label } from '../components/ui/input'
import Avatar from '../components/Avatar'
import { Spinner } from '../components/Spinner'
import { compressAvatar } from '../utils/image'

export default function ProfilePage() {
  const { user, updateUser, logout } = useAuth()
  const navigate = useNavigate()
  const fileRef = useRef<HTMLInputElement>(null)

  const [displayName, setDisplayName] = useState(user?.display_name || '')
  const [department, setDepartment] = useState(user?.department || '')
  const [profileMsg, setProfileMsg] = useState('')
  const [profileErr, setProfileErr] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)

  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarMsg, setAvatarMsg] = useState('')
  const [avatarErr, setAvatarErr] = useState('')

  const [currentPwd, setCurrentPwd] = useState('')
  const [newPwd, setNewPwd] = useState('')
  const [confirmPwd, setConfirmPwd] = useState('')
  const [pwdMsg, setPwdMsg] = useState('')
  const [pwdErr, setPwdErr] = useState('')
  const [savingPwd, setSavingPwd] = useState(false)

  if (!user) return null

  async function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setAvatarMsg('')
    setAvatarErr('')
    setAvatarBusy(true)
    try {
      const compressed = await compressAvatar(file)
      const updated = await uploadAvatar(compressed)
      updateUser(updated)
      setAvatarMsg('头像已更新')
    } catch (err) {
      setAvatarErr(err instanceof Error ? err.message : '头像上传失败')
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleAvatarDelete() {
    setAvatarMsg('')
    setAvatarErr('')
    setAvatarBusy(true)
    try {
      const updated = await deleteAvatar()
      updateUser(updated)
      setAvatarMsg('头像已移除')
    } catch (err) {
      setAvatarErr(err instanceof Error ? err.message : '移除头像失败')
    } finally {
      setAvatarBusy(false)
    }
  }

  async function handleProfileSubmit(e: React.FormEvent) {
    e.preventDefault()
    setProfileMsg('')
    setProfileErr('')
    if (!displayName.trim()) {
      setProfileErr('显示名称不能为空')
      return
    }
    setSavingProfile(true)
    try {
      const updated = await updateProfile({
        display_name: displayName.trim(),
        department: department.trim(),
      })
      updateUser(updated)
      setProfileMsg('资料已保存')
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : '保存失败')
    } finally {
      setSavingProfile(false)
    }
  }

  async function handlePwdSubmit(e: React.FormEvent) {
    e.preventDefault()
    setPwdMsg('')
    setPwdErr('')
    if (newPwd.length < 8) {
      setPwdErr('新密码长度至少 8 位')
      return
    }
    if (newPwd !== confirmPwd) {
      setPwdErr('两次输入的新密码不一致')
      return
    }
    setSavingPwd(true)
    try {
      await changePassword(currentPwd, newPwd)
      setPwdMsg('密码已修改，请重新登录')
      window.setTimeout(async () => {
        await logout()
        navigate('/login', { replace: true })
      }, 900)
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : '修改密码失败')
      setSavingPwd(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="eyebrow">个人资料</p>
        <h1 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">账号与安全</h1>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader>
            <CardTitle>头像</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col items-center text-center">
            <div className="relative">
              <Avatar user={user} size={112} />
              {avatarBusy && (
                <span className="absolute inset-0 flex items-center justify-center rounded-full bg-ink/40">
                  <Spinner className="h-6 w-6 text-white" />
                </span>
              )}
            </div>
            <div className="mt-3">
              <div className="font-semibold text-ink">{user.display_name || user.username}</div>
              <div className="mt-1 flex items-center justify-center gap-1.5 text-xs text-muted">
                <Badge tone="green">{ROLE_LABELS[user.role]}</Badge>
                <span>@{user.username}</span>
              </div>
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={handleAvatarChange}
            />
            <div className="mt-5 flex w-full flex-col gap-2">
              <Button variant="secondary" disabled={avatarBusy} onClick={() => fileRef.current?.click()}>
                <Camera size={16} aria-hidden />
                更换头像
              </Button>
              {user.avatar_url && (
                <Button variant="ghost" size="sm" disabled={avatarBusy} onClick={() => void handleAvatarDelete()}>
                  <Trash2 size={15} aria-hidden />
                  移除头像
                </Button>
              )}
            </div>
            <p className="mt-3 text-xs text-muted">支持 jpeg / png / webp，上传前自动压缩至 512px，不超过 2MB。</p>
            {avatarMsg && (
              <p className="mt-2 flex items-center gap-1 text-sm text-primary">
                <CheckCircle2 size={15} aria-hidden />
                {avatarMsg}
              </p>
            )}
            {avatarErr && <p className="mt-2 text-sm text-danger" role="alert">{avatarErr}</p>}
          </CardContent>
        </Card>

        <div className="space-y-6 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>基本信息</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleProfileSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
                <div>
                  <Label htmlFor="pf-username">用户名</Label>
                  <Input id="pf-username" value={user.username} disabled />
                </div>
                <div>
                  <Label htmlFor="pf-role">角色</Label>
                  <Input id="pf-role" value={ROLE_LABELS[user.role]} disabled />
                </div>
                <div>
                  <Label htmlFor="pf-display">显示名称</Label>
                  <Input id="pf-display" value={displayName} onChange={e => setDisplayName(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="pf-dept">院系/部门</Label>
                  <Input id="pf-dept" value={department} onChange={e => setDepartment(e.target.value)} />
                </div>
                <div className="sm:col-span-2">
                  <Label htmlFor="pf-email">邮箱</Label>
                  <Input id="pf-email" value={user.email || '未填写'} disabled />
                </div>
                {profileErr && (
                  <p className="sm:col-span-2 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
                    {profileErr}
                  </p>
                )}
                {profileMsg && (
                  <p className="sm:col-span-2 flex items-center gap-1 text-sm text-primary">
                    <CheckCircle2 size={15} aria-hidden />
                    {profileMsg}
                  </p>
                )}
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={savingProfile}>
                    <UserRound size={16} aria-hidden />
                    {savingProfile ? '保存中…' : '保存资料'}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>修改密码</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handlePwdSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
                <div className="sm:col-span-2">
                  <Label htmlFor="pwd-current">当前密码</Label>
                  <Input
                    id="pwd-current"
                    type="password"
                    autoComplete="current-password"
                    value={currentPwd}
                    onChange={e => setCurrentPwd(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="pwd-new">新密码</Label>
                  <Input
                    id="pwd-new"
                    type="password"
                    autoComplete="new-password"
                    placeholder="至少 8 位"
                    value={newPwd}
                    onChange={e => setNewPwd(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="pwd-confirm">确认新密码</Label>
                  <Input
                    id="pwd-confirm"
                    type="password"
                    autoComplete="new-password"
                    value={confirmPwd}
                    onChange={e => setConfirmPwd(e.target.value)}
                  />
                </div>
                {pwdErr && (
                  <p className="sm:col-span-2 rounded-lg border border-danger/20 bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">
                    {pwdErr}
                  </p>
                )}
                {pwdMsg && (
                  <p className="sm:col-span-2 flex items-center gap-1 text-sm text-primary">
                    <CheckCircle2 size={15} aria-hidden />
                    {pwdMsg}
                  </p>
                )}
                <div className="sm:col-span-2">
                  <Button type="submit" disabled={savingPwd}>
                    <KeyRound size={16} aria-hidden />
                    {savingPwd ? '修改中…' : '修改密码'}
                  </Button>
                  <p className="mt-2 text-xs text-muted">修改成功后所有已登录会话（含当前设备）将立即失效，需要重新登录。</p>
                </div>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
