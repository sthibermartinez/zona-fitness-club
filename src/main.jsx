// Primero: alternativas para navegadores viejos o sin HTTPS (crypto.randomUUID).
import './compatibilidad'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Bootstrap: solo la cuadrícula y las utilidades (sin reinicio global ni componentes),
// para no alterar los estilos existentes. Se carga primero para que el sistema visual mande.
import 'bootstrap/dist/css/bootstrap-grid.min.css'
import 'bootstrap/dist/css/bootstrap-utilities.min.css'
import './index.css'
import App from './App.jsx'
import './estilos/sistema.css'
import './estilos/tablasMoviles.css'
import { iniciarTablasMoviles } from './tablasMoviles'

iniciarTablasMoviles()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// PWA: solo en producción, para no interferir con la recarga en caliente de Vite.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(error => console.error('No se pudo registrar el service worker:', error))
  })
}
