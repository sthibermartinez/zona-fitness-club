import { supabase } from './supabase'

const ZONA = 'America/Guatemala'

// Todo el cálculo del navegador se hace en centavos enteros; el esperado siempre lo calcula el servidor.
export function centavos(texto) {
  const limpio = String(texto ?? '').replace(/^\s*Q/i, '').replace(/\s/g, '')
  let normal
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(limpio)) normal = limpio.replaceAll(',', '')
  else if (/^\d+([.,]\d{1,2})?$/.test(limpio)) normal = limpio.replace(',', '.')
  else return null
  const [quetzales, decimales = ''] = normal.split('.')
  const total = Number(quetzales) * 100 + Number(decimales.padEnd(2, '0'))
  return total <= 999999999999 ? total : null
}

export const montoTexto = total => `${Math.floor(total / 100)}.${String(total % 100).padStart(2, '0')}`

export const moneda = monto => {
  const valor = Number(monto || 0)
  const texto = Math.abs(valor).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return `${valor < 0 ? '− ' : ''}Q ${texto}`
}

export function resultado(diferencia) {
  const valor = Number(diferencia)
  const monto = moneda(Math.abs(valor))
  if (valor === 0) return { tono: 'ok', texto: 'Cuadra', pasado: 'Cuadró' }
  if (valor > 0) return { tono: 'aviso', texto: `Sobran ${monto}`, pasado: `Sobraron ${monto}` }
  return { tono: 'error', texto: `Faltan ${monto}`, pasado: `Faltaron ${monto}` }
}

export const fechaCorta = fecha => String(fecha).split('-').reverse().join('/')
export const nombreTurno = turno => `${fechaCorta(turno.fecha)} · ${turno.nombre || turno.turno_nombre || `Turno ${turno.numero}`}`
export const horaLocal = instante => new Date(instante).toLocaleTimeString('es-GT', { timeZone: ZONA, hour: '2-digit', minute: '2-digit' })
export const momento = instante => `${new Date(instante).toLocaleDateString('es-GT', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric' })}, ${horaLocal(instante)}`

// Decisión del dueño (23 dic 2026): el efectivo se cierra dos veces al día, no por turno.
export const TIPOS_CORTE = { tarde: 'Corte 15:00', dia: 'Cierre del día' }
// Un corte se identifica por su fecha y su tipo: «AAAA-MM-DD|tarde».
export const claveCorte = corte => `${String(corte.fecha).slice(0, 10)}|${corte.tipo}`
export const corteDeClave = clave => {
  const [fecha, tipo] = String(clave || '').split('|')
  return /^\d{4}-\d{2}-\d{2}$/.test(fecha) && TIPOS_CORTE[tipo] ? { fecha, tipo } : null
}
// Sirve para los cortes y para los cierres del historial; los del sistema anterior no tienen corte_tipo.
export function nombreCorte(corte) {
  const tipo = corte.tipo || corte.corte_tipo
  if (tipo) return `${fechaCorta(String(corte.fecha).slice(0, 10))} · ${corte.nombre || TIPOS_CORTE[tipo] || tipo}`
  return `${nombreTurno(corte)} · por turno`
}
export const periodoTexto = (desde, hasta) => (desde
  ? `De ${momento(desde)} a ${hasta ? momento(hasta) : 'ahora'}`
  : '')
// Guatemala no cambia de horario (UTC−6): las 15:00 del corte son un instante fijo.
export const faltaParaLas15 = corte => corte.tipo === 'tarde'
  && Date.now() < Date.parse(`${String(corte.fecha).slice(0, 10)}T15:00:00-06:00`)

export const TIPOS_MOVIMIENTO = {
  membresia: 'Membresía cobrada en efectivo',
  otro_ingreso: 'Otra entrada de efectivo',
  gasto: 'Gasto pagado de caja',
  retiro: 'Retiro de efectivo',
  deposito: 'Depósito al banco',
  otra_salida: 'Otra salida de efectivo',
}

export const DENOMINACIONES = [
  ['200', 20000], ['100', 10000], ['50', 5000], ['20', 2000], ['10', 1000], ['5', 500],
  ['1', 100], ['0.50', 50], ['0.25', 25], ['0.10', 10], ['0.05', 5],
]

// Decisión del dueño: el cierre de efectivo empieza el 23 dic 2026. Lo anterior no se cuenta, salvo que ya
// tenga un conteo o una corrección en curso (no se pierde lo empezado). La fecha llega 'AAAA-MM-DD'.
export const FECHA_INICIO_CIERRE = '2026-12-23'
export const pendientesDesdeCorte = lista => (lista || [])
  .filter(p => String(p.fecha).slice(0, 10) >= FECHA_INICIO_CIERRE || p.contado || p.correccion)

// Los mensajes de las reglas (P0001) ya vienen escritos para la persona; el resto se explica aquí.
export async function llamar(nombre, datos = {}) {
  let respuesta
  // AbortController + setTimeout en lugar de AbortSignal.timeout, que no existe antes de Safari 16 / Chrome 103.
  const control = new AbortController()
  const espera = setTimeout(() => control.abort(), 20000)
  try {
    respuesta = await supabase.rpc(nombre, datos).abortSignal(control.signal)
  } catch {
    respuesta = { error: { code: '' } }
  } finally {
    clearTimeout(espera)
  }
  if (!respuesta.error) return respuesta.data
  const { code, message } = respuesta.error
  const deRegla = code === 'P0001'
  const error = new Error(deRegla ? message
    : code === 'PGRST202' ? 'Falta aplicar la actualización de la base de datos para usar este cierre.'
      : code === '42501' ? 'Tu usuario no tiene permiso para esta acción.'
        : 'No se pudo completar por un problema de conexión. Lo que escribiste sigue aquí: vuelve a intentarlo, no se duplicará.')
  error.deRegla = deRegla
  throw error
}
