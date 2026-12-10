import { Suspense, useState, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from 'react-router'
import { ApiError } from '@/shared/api/client'
import { ToastProvider } from '@/shared/components/feedback/Toast'
import { LoadingState } from '@/shared/components/feedback/States'
import { AuthProvider } from './providers/AuthProvider'
import { ThemeProvider } from './providers/ThemeProvider'
import { createAppRouter } from './router'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: true,
        // Solo se reintentan lecturas ante fallas transitorias, nunca 4xx.
        retry: (failureCount, error) =>
          failureCount < 2 && error instanceof ApiError && (error.kind === 'network' || error.kind === 'unavailable'),
      },
      mutations: {
        // Las escrituras no se reintentan automáticamente (idempotencia explícita).
        retry: false,
      },
    },
  })
}

export function AppProviders({ children, client }: { children: ReactNode; client: QueryClient }) {
  return (
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>{children}</AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}

export default function App() {
  const [client] = useState(createQueryClient)
  const [router] = useState(createAppRouter)
  return (
    <AppProviders client={client}>
      <Suspense fallback={<div className="full-screen-state"><LoadingState /></div>}>
        <RouterProvider router={router} />
      </Suspense>
    </AppProviders>
  )
}
