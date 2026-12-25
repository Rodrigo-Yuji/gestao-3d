import { prepararAndroid } from './ui/android'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import './estilo.css'

// Pede ao navegador para não descartar os dados quando faltar espaço.
void navigator.storage?.persist?.()
createRoot(document.getElementById('raiz')!).render(<StrictMode><App /></StrictMode>)
prepararAndroid()
