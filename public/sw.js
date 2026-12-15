// Service worker de Zona Fitness Club.
// Solo guarda la "cáscara" de la app (HTML, JS, CSS e íconos) para que abra rápido
// y se pueda instalar. Nunca guarda datos de Supabase ni peticiones que no sean GET:
// clientes, cobros y caja siempre van directo a la red.
const VERSION = 'zfc-v1'
const BASICOS = ['/', '/manifest.webmanifest', '/favicon.svg', '/icono-192.png', '/icono-512.png']

self.addEventListener('install', evento => {
  evento.waitUntil(caches.open(VERSION).then(cache => cache.addAll(BASICOS)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', evento => {
  evento.waitUntil(caches.keys()
    .then(nombres => Promise.all(nombres.filter(nombre => nombre !== VERSION).map(nombre => caches.delete(nombre))))
    .then(() => self.clients.claim()))
})

self.addEventListener('fetch', evento => {
  const { request } = evento
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  // Páginas: primero la red (siempre la versión más nueva); sin conexión, la última guardada.
  if (request.mode === 'navigate') {
    evento.respondWith(fetch(request)
      .then(respuesta => {
        const copia = respuesta.clone()
        if (respuesta.ok) caches.open(VERSION).then(cache => cache.put('/', copia))
        return respuesta
      })
      .catch(() => caches.match('/')))
    return
  }

  // Archivos con huella de Vite (/assets/…): no cambian, se sirven desde caché.
  if (url.pathname.startsWith('/assets/') || BASICOS.includes(url.pathname)) {
    evento.respondWith(caches.match(request).then(guardada => guardada || fetch(request).then(respuesta => {
      if (respuesta.ok) {
        const copia = respuesta.clone()
        caches.open(VERSION).then(cache => cache.put(request, copia))
      }
      return respuesta
    })))
  }
})
