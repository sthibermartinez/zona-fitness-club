// Compatibilidad con celulares y tablets viejos, o con la app abierta sin HTTPS.
// crypto.randomUUID solo existe en contextos seguros y desde Safari 15.4 / Chrome 92;
// crypto.getRandomValues funciona sin HTTPS y en navegadores mucho más antiguos.
// Debe importarse antes que cualquier otro módulo de la app (supabase.js lo usa al cargar).

const cripto = globalThis.crypto

function uuidV4() {
  const bytes = new Uint8Array(16)
  if (cripto?.getRandomValues) cripto.getRandomValues(bytes)
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // versión 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // variante RFC 4122
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

if (cripto && typeof cripto.randomUUID !== 'function') {
  try {
    Object.defineProperty(cripto, 'randomUUID', { value: uuidV4, configurable: true, writable: true })
  } catch {
    cripto.randomUUID = uuidV4
  }
} else if (!cripto) {
  globalThis.crypto = { randomUUID: uuidV4 }
}
