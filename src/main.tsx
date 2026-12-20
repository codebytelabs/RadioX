import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App, { type AppSurface } from './App.tsx'

function detectSurface(): AppSurface {
  if (document.body.dataset.surface === 'sidepanel') return 'sidepanel'
  const params = new URLSearchParams(window.location.search)
  return params.get('surface') === 'sidepanel' ? 'sidepanel' : 'popup'
}

const surface = detectSurface()
if (surface === 'sidepanel') {
  document.body.dataset.surface = 'sidepanel'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App surface={surface} />
  </StrictMode>,
)