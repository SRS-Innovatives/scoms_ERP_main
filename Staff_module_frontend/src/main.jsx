// a sign-in that was "this browser only" (Remember me left unticked) ends when the browser closes — this must run before anything reads the stored token
import '../../shared/components/sessionScopeBoot.mjs'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import MaintenanceOverlay from './components/common/MaintenanceOverlay.jsx'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
    <MaintenanceOverlay />
  </StrictMode>,
)
