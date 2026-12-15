// Reglas de precios compartidas por el panel administrativo y recepción.
// La base de datos aplica las mismas reglas en renovar_en_recepcion
// (supabase/migrations/20261215100000_precio_especial_y_promocion_enero.sql).

export const ZONA_HORARIA_GYM = 'America/Guatemala'
export const PRECIO_MENSUAL = 200
export const PRECIO_QUINCENAL = 125
export const CUOTA_INSCRIPCION = 50
export const PRECIO_MEDICION = 35
export const TIPO_PROMOCION_INSCRIPCION = 'Inscripción'

// Configuración oficial de la Promoción de Enero. Los campos `beneficios`,
// `elegibilidadMedicion` y `diasMedicion` permiten ajustar el beneficio sin tocar código:
// - elegibilidadMedicion 'nuevos': la medición gratis es solo para quien se inscribe nuevo
//   con la promoción.
// - diasMedicion: días, desde la inscripción, para usar la medición gratis. Un beneficio
//   otorgado conserva su fecha límite aunque la promoción termine.
export const PROMOCION_ENERO = Object.freeze({
  id: 'promocion-enero-2027',
  nombre: 'Promoción de Enero',
  aplicaA: TIPO_PROMOCION_INSCRIPCION,
  precio: '0',
  fechaInicio: '2026-12-16',
  fechaFin: '2027-01-31',
  activa: true,
  sistema: true,
  descripcion: 'Inscripción gratis y medición corporal gratis para nuevos inscritos.',
  beneficios: Object.freeze({ inscripcionGratis: true, medicionGratis: true }),
  elegibilidadMedicion: 'nuevos',
  diasMedicion: 60
})

const formatoFechaGym = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONA_HORARIA_GYM, year: 'numeric', month: '2-digit', day: '2-digit'
})

// Fecha AAAA-MM-DD en Guatemala, sin depender de la zona horaria del dispositivo.
export function fechaGuatemala(momento = new Date()) {
  return formatoFechaGym.format(momento)
}

export function esPromocionInscripcion(promo) {
  return promo?.aplicaA === TIPO_PROMOCION_INSCRIPCION
}

// Agrega las promociones del sistema que todavía no existen, sin tocar las guardadas.
export function asegurarPromocionesSistema(promociones) {
  const lista = Array.isArray(promociones) ? promociones : []
  if (lista.some(promo => promo?.id === PROMOCION_ENERO.id)) return lista
  return [...lista, { ...PROMOCION_ENERO, beneficios: { ...PROMOCION_ENERO.beneficios } }]
}

const fechaValida = valor => /^\d{4}-\d{2}-\d{2}$/.test(valor || '')
const montoValido = valor => /^\d{1,6}(\.\d{1,2})?$/.test(String(valor ?? '').trim())

// Promoción de inscripción vigente en una fecha (inclusive en ambos extremos).
export function promocionInscripcionVigente(promociones, fecha) {
  if (!fechaValida(fecha)) return null
  return (Array.isArray(promociones) ? promociones : [])
    .filter(promo => esPromocionInscripcion(promo) && promo.activa !== false
      && fechaValida(promo.fechaInicio) && fechaValida(promo.fechaFin)
      && fecha >= promo.fechaInicio && fecha <= promo.fechaFin
      && montoValido(promo.precio ?? '0') && Number(promo.precio ?? 0) <= CUOTA_INSCRIPCION)
    .sort((a, b) => Number(a.precio ?? 0) - Number(b.precio ?? 0)
      || String(a.fechaInicio).localeCompare(String(b.fechaInicio))
      || String(a.id).localeCompare(String(b.id)))[0] || null
}

export function estadoVigencia(promo, hoy = fechaGuatemala()) {
  if (promo?.activa === false) return 'Desactivada'
  if (!fechaValida(promo?.fechaInicio) || !fechaValida(promo?.fechaFin)) return 'Activa'
  if (hoy < promo.fechaInicio) return 'Próximamente'
  if (hoy > promo.fechaFin) return 'Finalizada'
  return 'Activa'
}

// Datos que se guardan en la ficha y en el recibo cuando se usa la promoción al inscribir.
export function registroPromocionInscripcion(promo, fecha) {
  if (!promo) return null
  return {
    id: promo.id,
    nombre: promo.nombre,
    fecha,
    cuotaNormal: CUOTA_INSCRIPCION,
    cuotaCobrada: Number(promo.precio ?? 0),
    medicionGratis: promo.beneficios?.medicionGratis === true
  }
}

export function validarPrecioEspecial(texto) {
  const limpio = String(texto ?? '').trim().replace(',', '.')
  if (!limpio) return { valido: false, error: 'Escribe el precio especial en quetzales.' }
  if (!montoValido(limpio)) return { valido: false, error: 'Usa solo números, con hasta dos decimales.' }
  const monto = Number(limpio)
  if (!(monto > 0)) return { valido: false, error: 'El precio especial debe ser mayor que Q0.' }
  return { valido: true, monto }
}

// Precio especial vigente de un cliente, o null si usa la tarifa habitual.
export function precioEspecialDe(cliente) {
  if (cliente?.precioEspecialActivo !== true) return null
  const resultado = validarPrecioEspecial(cliente.precioEspecial)
  return resultado.valido ? resultado.monto : null
}

// Importe de una membresía. Una promoción reemplaza la tarifa (también el precio especial):
// nunca se acumulan descuentos.
export function calcularImporteMembresia({ tipo, cliente = null, precioPromocion = null }) {
  if (precioPromocion !== null && precioPromocion !== undefined && precioPromocion !== '') {
    return { importe: Number(precioPromocion), origen: 'promocion', precioEspecialOmitido: tipo === 'Mensual' ? precioEspecialDe(cliente) : null }
  }
  if (tipo === 'Mensual') {
    const especial = precioEspecialDe(cliente)
    if (especial !== null) return { importe: especial, origen: 'especial', precioEspecialOmitido: null }
    return { importe: PRECIO_MENSUAL, origen: 'habitual', precioEspecialOmitido: null }
  }
  return { importe: PRECIO_QUINCENAL, origen: 'habitual', precioEspecialOmitido: null }
}

export const moneda = valor => `Q${Number(valor || 0).toFixed(2)}`
