import { StrictMode } from 'react'
import type { Root } from 'react-dom/client'
import App from './app/App'
import VisualQaPage from './visual-qa/VisualQaPage'
import './style.css'
import { initializeTheme } from './theme/useTheme'

export function mount(root: Root) {
  initializeTheme()
  if (import.meta.env.DEV) {
    void import('vconsole').then(({ default: VConsole }) => new VConsole())
  }
  root.render(
    <StrictMode>
      {window.location.pathname === '/visual-qa' || window.location.pathname === '/v1/visual-qa' ? <VisualQaPage /> : <App />}
    </StrictMode>,
  )
}
