// Blocking startup script: apply the saved palette before styles or app content paint.
(() => {
  let saved = null
  try {
    const key = location.pathname.startsWith('/v2') ? 'v2:paper-butter-theme' : 'paper-butter-theme'
    saved = localStorage.getItem(key)
  } catch { /* Storage can be unavailable in a webview. */ }
  document.documentElement.dataset.theme = saved === 'light' || saved === 'dark'
    ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
})()
