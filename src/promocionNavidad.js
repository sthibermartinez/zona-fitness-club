import { sumarMesesCalendario } from './vigenciaMembresia'

export const tipoPaqueteNavidad = 'Paquete navideño · 3 meses'
export const precioNavidad = '480'

export function promocionDisponible(promo, tipo, fechaInicio) {
  if (promo.aplicaA === tipoPaqueteNavidad) {
    return tipo === 'Mensual' && promo.activa !== false
  }
  return (promo.aplicaA === tipo || promo.aplicaA === 'Ambas')
    && fechaInicio >= promo.fechaInicio && fechaInicio <= promo.fechaFin
}

export function registrarPaquete(cliente, promocion, fechaPago) {
  const anterior = cliente?.vencimiento
  const fechaInicio = anterior && anterior >= fechaPago ? anterior : fechaPago
  return {
    tipo: tipoPaqueteNavidad,
    promocion: promocion.nombre,
    fechaInicio,
    fechaFin: sumarMesesCalendario(fechaInicio, 3),
    ...(anterior ? { vigenciaAnteriorHasta: anterior } : {})
  }
}
