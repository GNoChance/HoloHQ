import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/rajdhani/500.css'
import '@fontsource/rajdhani/600.css'
import '@fontsource/rajdhani/700.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/600.css'
import './styles.css'
import { App } from './App'

// Fenêtre sans focus : html.unfocused fige les animations CSS (styles.css), comme le globe ralentit son rendu.
const root = document.documentElement
root.classList.toggle('unfocused', !document.hasFocus())
window.addEventListener('blur', () => root.classList.add('unfocused'))
window.addEventListener('focus', () => root.classList.remove('unfocused'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
