import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@/shared/styles/index.css'
import App from '@/app/App'
import { initTheme } from '@/app/providers/ThemeProvider'

initTheme()

const root = document.getElementById('root')
if (!root) throw new Error('Falta el contenedor #root')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
