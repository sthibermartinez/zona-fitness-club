export const diaDelMes = fecha => Number(fecha?.slice(8, 10))

export function sumarMesesCalendario(fecha, meses, dia = diaDelMes(fecha)) {
  if (!fecha) return ''
  const [anio, mes] = fecha.split('-').map(Number)
  const destino = new Date(Date.UTC(anio, mes - 1 + meses, 1))
  const ultimoDia = new Date(Date.UTC(anio, mes + meses, 0)).getUTCDate()
  destino.setUTCDate(Math.min(dia, ultimoDia))
  return destino.toISOString().slice(0, 10)
}

export function calcularCicloMensual({ fechaPago, inicioAlternativo, anterior, inicioManual, reactivacion }) {
  if (!inicioManual && !reactivacion && anterior?.tipo === 'Mensual' && anterior.fechaFin) {
    const guardado = Number(anterior.diaCobro)
    const diaCobro = Number.isInteger(guardado) && guardado >= 1 && guardado <= 31
      ? guardado : diaDelMes(anterior.fechaInicio || anterior.fechaFin)
    const finSegunCalendario = sumarMesesCalendario(anterior.fechaInicio, 1, diaCobro)
    const fechaInicio = anterior.fechaFin > finSegunCalendario ? anterior.fechaFin : finSegunCalendario
    const fechaFin = sumarMesesCalendario(fechaInicio, 1, diaCobro)
    if (fechaFin > fechaPago) return { fechaInicio, fechaFin, diaCobro }
  }
  const fechaInicio = inicioManual || inicioAlternativo
  return { fechaInicio, fechaFin: sumarMesesCalendario(fechaInicio, 1), diaCobro: diaDelMes(fechaInicio) }
}
