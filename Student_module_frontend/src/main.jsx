// a sign-in that was "this browser only" (Remember me left unticked) ends when the browser closes — this must run before anything reads the stored token
import '../../shared/components/sessionScopeBoot.mjs'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import MaintenanceOverlay from './components/common/MaintenanceOverlay.jsx'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
    <MaintenanceOverlay />
  </React.StrictMode>,
)
