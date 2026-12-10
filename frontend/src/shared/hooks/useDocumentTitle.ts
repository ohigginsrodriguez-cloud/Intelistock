import { useEffect } from 'react'

/** Título del documento predecible: «Página · Contexto · IntelliStock». */
export function useDocumentTitle(...parts: (string | null | undefined)[]): void {
  const title = [...parts.filter(Boolean), 'IntelliStock'].join(' · ')
  useEffect(() => {
    document.title = title
  }, [title])
}
