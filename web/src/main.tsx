import { createRoot } from 'react-dom/client'

const root = createRoot(document.getElementById('app')!)
const version = window.location.pathname.startsWith('/v2') ? 'v2' : 'v1'

void (version === 'v2' ? import('./v2/main') : import('./v1/main')).then(({ mount }) => mount(root))
