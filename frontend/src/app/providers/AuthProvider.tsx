import { useCallback, useEffect, useMemo, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SESSION_EXPIRED_EVENT } from '@/shared/api/client'
import type { Session } from '@/shared/api/types'
import { AuthContext, type AuthContextValue } from '@/shared/context/auth'
import { fetchSession, logout as logoutRequest, sessionKey } from '@/features/auth/api'

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: ({ signal }) => fetchSession(signal),
    staleTime: 5 * 60_000,
    retry: 1,
  })

  const clearPrivateData = useCallback(() => {
    // Ningún dato de negocio sobrevive a un cambio de identidad.
    queryClient.removeQueries({ predicate: (cached) => cached.queryKey[0] !== sessionKey[0] })
    queryClient.setQueryData(sessionKey, null)
  }, [queryClient])

  useEffect(() => {
    window.addEventListener(SESSION_EXPIRED_EVENT, clearPrivateData)
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, clearPrivateData)
  }, [clearPrivateData])

  const signIn = useCallback((session: Session) => {
    queryClient.removeQueries({ predicate: (cached) => cached.queryKey[0] !== sessionKey[0] })
    queryClient.setQueryData(sessionKey, session)
  }, [queryClient])

  const signOut = useCallback(async () => {
    try {
      await logoutRequest()
    } finally {
      clearPrivateData()
    }
  }, [clearPrivateData])

  const { data, isPending, isError, error, refetch } = query
  const value = useMemo<AuthContextValue>(() => ({
    session: data ?? null,
    status: isPending ? 'loading' : isError ? 'error' : 'ready',
    error,
    retry: () => { void refetch() },
    signIn,
    signOut,
    refresh: () => queryClient.invalidateQueries({ queryKey: sessionKey }),
  }), [data, isPending, isError, error, refetch, signIn, signOut, queryClient])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
