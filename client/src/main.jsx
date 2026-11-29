import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AppProvider } from './lib/app'
import { ErrorBoundary } from './lib/ui'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode><ErrorBoundary><BrowserRouter><AppProvider><App /></AppProvider></BrowserRouter></ErrorBoundary></StrictMode>,
)
