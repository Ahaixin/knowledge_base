import React, { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { apiFetch, getToken, postForm, setToken, setUnauthorizedHandler, type User } from './api/client'

type AuthContextValue = {
  user: User | null
  loading: boolean
  login: (username: string, password: string) => Promise<User>
  logout: () => Promise<void>
  refresh: () => Promise<void>
  updateUser: (u: User) => void
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    if (!getToken()) {
      setUser(null)
      setLoading(false)
      return
    }
    try {
      const me = await apiFetch<User>('/api/auth/me')
      setUser(me)
    } catch {
      setToken(null)
      setUser(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void refresh()
    setUnauthorizedHandler(() => setUser(null))
  }, [refresh])

  const login = useCallback(async (username: string, password: string) => {
    const result = await postForm<{ access_token: string; user: User }>('/api/auth/login', {
      username,
      password,
    })
    setToken(result.access_token)
    setUser(result.user)
    return result.user
  }, [])

  const updateUser = useCallback((u: User) => setUser(u), [])

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' })
    } catch {
      // 忽略登出审计失败，本地 token 仍需清理
    }
    setToken(null)
    setUser(null)
  }, [])

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refresh, updateUser }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
