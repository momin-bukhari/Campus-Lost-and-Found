import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './app/index.css'
import App from './app/App.jsx'
import SessionProvider from './shared/session/SessionProvider.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <SessionProvider><App /></SessionProvider>
  </StrictMode>,
)
