import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'
import { initializeTheme } from './theme/useTheme'
import { resolveSkin } from './theme/skins'
import LazyFallback from './ui/LazyFallback'

const App = lazy(() => import('./app/App'))
const VisualQaPage = lazy(() => import('./visual-qa/VisualQaPage'))

initializeTheme()
void resolveSkin(document.documentElement.dataset.skin).load?.()
if (import.meta.env.DEV) {
  void import('vconsole').then(({ default: VConsole }) => new VConsole())
}
const isVisualQa = window.location.pathname === '/visual-qa'
const root = createRoot(document.getElementById('app')!)
root.render(
  <StrictMode>
    <Suspense fallback={<LazyFallback />}>
      {isVisualQa ? <VisualQaPage /> : <App />}
    </Suspense>
  </StrictMode>,
)
