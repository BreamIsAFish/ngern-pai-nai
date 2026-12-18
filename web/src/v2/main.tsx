import { StrictMode, lazy, Suspense } from 'react'
import type { Root } from 'react-dom/client'
import './style.css'
import { initializeTheme } from './theme/useTheme'
import LazyFallback from './ui/LazyFallback'

const App = lazy(() => import('./app/App'))
const VisualQaPage = lazy(() => import('./visual-qa/VisualQaPage'))

export function mount(root: Root) {
  initializeTheme()
  if (import.meta.env.DEV) {
    void import('vconsole').then(({ default: VConsole }) => new VConsole())
  }
  const isVisualQa = window.location.pathname === '/v2/visual-qa'
  root.render(
    <StrictMode>
      <Suspense fallback={<LazyFallback />}>
        {isVisualQa ? <VisualQaPage /> : <App />}
      </Suspense>
    </StrictMode>,
  )
}
