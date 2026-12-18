// Cálculos del control financiero. Funciones puras: reciben los registros y devuelven
// cifras con su detalle, para que cada número se pueda revisar registro por registro.
// Fechas en formato AAAA-MM-DD, siempre en la zona horaria de Guatemala.

export const ZONA_GYM = 'America/Guatemala'

const formatoFecha = new Intl.DateTimeFormat('en-CA', { timeZone: ZONA_GYM, year: 'numeric', month: '2-digit', day: '2-digit' })
export const fechaGuatemala = (momento = new Date()) => formatoFecha.format(momento)

export const FRECUENCIAS = {
  semanal: 'Semanal',
  quincenal: 'Quincenal',
  mensual: 'Mensual',
  bimestral: 'Bimestral',
  trimestral: 'Trimestral',
  semestral: 'Semestral',
  anual: 'Anual'
}
const MESES_POR_FRECUENCIA = { mensual: 1, bimestral: 2, trimestral: 3, semestral: 6, anual: 12 }
export const DIAS_SEMANA = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

// ── Fechas ────────────────────────────────────────────────────────────────────────
const aUTC = fecha => { const [a, m, d] = fecha.split('-').map(Number); return Date.UTC(a, m - 1, d) }
const deUTC = ms => new Date(ms).toISOString().slice(0, 10)
export const sumarDias = (fecha, dias) => deUTC(aUTC(fecha) + dias * 86400000)
export const diasEntre = (desde, hasta) => Math.round((aUTC(hasta) - aUTC(desde)) / 86400000)
export const diaSemanaISO = fecha => { const d = new Date(aUTC(fecha)).getUTCDay(); return d === 0 ? 7 : d }
export const diasDelMes = (anio, mes) => new Date(Date.UTC(anio, mes, 0)).getUTCDate()
export const inicioMes = fecha => `${fecha.slice(0, 7)}-01`
export const finMes = fecha => { const [a, m] = fecha.split('-').map(Number); return `${fecha.slice(0, 7)}-${String(diasDelMes(a, m)).padStart(2, '0')}` }
const sumarMeses = (fecha, meses) => {
  const [a, m] = fecha.split('-').map(Number)
  const total = a * 12 + (m - 1) + meses
  return `${Math.floor(total / 12)}-${String(total % 12 + 1).padStart(2, '0')}-01`
}
function* cadaDia(desde, hasta) { for (let d = desde; d <= hasta; d = sumarDias(d, 1)) yield d }

export const redondear = n => Math.round((Number(n) || 0) * 100) / 100
export const quetzales = n => {
  const valor = redondear(n)
  return `${valor < 0 ? '−' : ''}Q${Math.abs(valor).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

// ── Períodos ──────────────────────────────────────────────────────────────────────
export const PERIODOS = { hoy: 'Hoy', semana: 'Esta semana', mes: 'Este mes', anterior: 'Mes anterior', rango: 'Personalizado' }

export function rangoPeriodo(clave, hoy, personalizado = {}) {
  if (clave === 'hoy') return { desde: hoy, hasta: hoy }
  if (clave === 'semana') { const desde = sumarDias(hoy, 1 - diaSemanaISO(hoy)); return { desde, hasta: sumarDias(desde, 6) } }
  if (clave === 'anterior') { const desde = sumarMeses(hoy, -1); return { desde, hasta: finMes(desde) } }
  if (clave === 'rango' && personalizado.desde && personalizado.hasta) {
    return personalizado.desde <= personalizado.hasta ? { desde: personalizado.desde, hasta: personalizado.hasta } : { desde: personalizado.hasta, hasta: personalizado.desde }
  }
  return { desde: inicioMes(hoy), hasta: finMes(hoy) }
}

// ── Sueldos ───────────────────────────────────────────────────────────────────────
// La tarifa vigente en una fecha es la fila más reciente con vigente_desde <= fecha.
export function tarifaVigente(sueldos, personalId, fecha) {
  let elegida = null
  for (const fila of sueldos) {
    if (fila.personal_id !== personalId || fila.vigente_desde > fecha) continue
    if (!elegida || fila.vigente_desde > elegida.vigente_desde
      || (fila.vigente_desde === elegida.vigente_desde && fila.creado_en > elegida.creado_en)) elegida = fila
  }
  return elegida
}

export function historialSueldos(sueldos, personalId) {
  return sueldos.filter(fila => fila.personal_id === personalId)
    .sort((a, b) => b.vigente_desde.localeCompare(a.vigente_desde) || String(b.creado_en).localeCompare(String(a.creado_en)))
}

// Sueldo previsto (devengado) de una persona en el período, día por día:
// mensual → monto / días del mes por cada día; diario → monto en los días de la semana
// que trabaja, salvo excepción registrada (0 = no trabajó, otro monto = pago distinto).
export function sueldoPrevisto(persona, sueldos, excepciones, desde, hasta) {
  const propias = new Map(excepciones.filter(e => e.personal_id === persona.id).map(e => [e.fecha, e]))
  let total = 0, diasPagados = 0
  const tarifas = new Set(), detalle = []
  let porConfirmar = false
  for (const dia of cadaDia(desde, hasta)) {
    const tarifa = tarifaVigente(sueldos, persona.id, dia)
    if (!tarifa || !tarifa.activo) continue
    tarifas.add(tarifa)
    if (tarifa.por_confirmar) porConfirmar = true
    if (tarifa.tipo_pago === 'mensual') {
      const [a, m] = dia.split('-').map(Number)
      total += Number(tarifa.monto) / diasDelMes(a, m)
      continue
    }
    const excepcion = propias.get(dia)
    const laborable = (tarifa.dias_semana || [1, 2, 3, 4, 5, 6]).map(Number).includes(diaSemanaISO(dia))
    if (!excepcion && !laborable) continue
    const monto = excepcion ? Number(excepcion.monto) : Number(tarifa.monto)
    if (monto > 0) diasPagados++
    total += monto
    if (excepcion) detalle.push({ fecha: dia, monto, nota: excepcion.nota || (monto === 0 ? 'No trabajó' : 'Pago distinto') })
  }
  return { total: redondear(total), diasPagados, excepciones: detalle, porConfirmar, tarifas: [...tarifas] }
}

// ── Gastos fijos ──────────────────────────────────────────────────────────────────
const fechaVencimientoMes = (mesInicio, dia) => {
  const [a, m] = mesInicio.split('-').map(Number)
  const ultimo = diasDelMes(a, m)
  return `${mesInicio.slice(0, 7)}-${String(Math.min(dia || ultimo, ultimo)).padStart(2, '0')}`
}

// Vencimientos de un gasto dentro del rango. Sin día de vencimiento se usa el último día del período.
export function vencimientosGasto(gasto, desde, hasta) {
  const fechas = []
  const inicio = gasto.inicio || desde
  // Un gasto desactivado deja de generar vencimientos desde su fecha de desactivación.
  const corte = gasto.inactivo_desde || (gasto.activo === false ? '0000-01-01' : null)
  const valida = fecha => fecha >= inicio && fecha >= desde && fecha <= hasta && (!corte || fecha < corte)
  if (gasto.frecuencia === 'semanal') {
    for (let f = inicio; f <= hasta; f = sumarDias(f, 7)) if (valida(f)) fechas.push(f)
    return fechas
  }
  for (let mes = sumarMeses(desde, -12); mes <= hasta; mes = sumarMeses(mes, 1)) {
    if (gasto.frecuencia === 'quincenal') {
      for (const f of [`${mes.slice(0, 7)}-15`, fechaVencimientoMes(mes, null)]) if (valida(f)) fechas.push(f)
      continue
    }
    const salto = MESES_POR_FRECUENCIA[gasto.frecuencia] || 1
    const meses = (Number(mes.slice(0, 4)) - Number(inicio.slice(0, 4))) * 12 + Number(mes.slice(5, 7)) - Number(inicio.slice(5, 7))
    if (meses < 0 || meses % salto !== 0) continue
    const f = fechaVencimientoMes(mes, gasto.dia_vencimiento)
    if (valida(f)) fechas.push(f)
  }
  return fechas
}

// ── Ingresos ──────────────────────────────────────────────────────────────────────
// Misma regla que el resumen mensual: los cobros de caja son la fuente principal; los
// pagos de membresía registrados en administración solo cuentan si no vienen de caja
// (sin ventaId); las hojas diarias antiguas solo en días sin cobros de caja.
// Las ventas de Felynx viven en otras tablas y nunca entran aquí.
export function ingresosPeriodo({ ventas = [], pagosAdmin = [], hojas = [] }, desde, hasta) {
  const enRango = fecha => fecha && fecha >= desde && fecha <= hasta
  const validas = ventas.filter(v => !v.anulada_en)
  const diasConCaja = new Set(validas.map(v => v.fecha))
  const movimientos = [
    ...validas.filter(v => enRango(v.fecha)).map(v => ({
      id: `venta-${v.id}`, fecha: v.fecha, fuente: 'Caja', monto: redondear(v.total),
      concepto: (v.ventas_detalle || []).map(l => l.nombre).filter(Boolean).join(', ') || 'Cobro en caja'
    })),
    ...pagosAdmin.filter(p => !p.ventaId && enRango(p.fecha)).map(p => ({
      id: `membresia-${p.id}`, fecha: p.fecha, fuente: 'Administración', monto: redondear(p.monto),
      concepto: p.concepto
    })),
    ...hojas.filter(h => enRango(h.fecha) && !diasConCaja.has(h.fecha) && Number(h.total) > 0).map(h => ({
      id: `hoja-${h.fecha}`, fecha: h.fecha, fuente: 'Hoja diaria', monto: redondear(h.total), concepto: 'Ventas diarias registradas'
    }))
  ]
  return { total: redondear(movimientos.reduce((s, m) => s + m.monto, 0)), movimientos }
}

// ── Resumen del período ───────────────────────────────────────────────────────────
export function resumenFinanciero({ desde, hasta, hoy, ingresos, personal, sueldos, excepciones, gastos, pagos }) {
  const pagosValidos = pagos.filter(p => !p.anulado_en)
  const pagadosEnRango = pagosValidos.filter(p => p.fecha_pago >= desde && p.fecha_pago <= hasta)
  const suma = lista => redondear(lista.reduce((s, x) => s + Number(x.monto || 0), 0))

  // Sueldos: previsto (devengado en el período) frente a pagado.
  const sueldosDetalle = personal.map(persona => {
    const previsto = sueldoPrevisto(persona, sueldos, excepciones, desde, hasta)
    const pagosPersona = pagadosEnRango.filter(p => p.tipo === 'sueldo' && p.personal_id === persona.id)
    const pagado = suma(pagosPersona)
    return { persona, previsto, pagado, pendiente: redondear(Math.max(0, previsto.total - pagado)), pagos: pagosPersona }
  }).filter(s => s.previsto.total > 0 || s.pagado > 0)

  // Gastos fijos: cada vencimiento del período, pagado o pendiente.
  const vencimientos = gastos.flatMap(gasto => vencimientosGasto(gasto, desde, hasta).map(fecha => {
    const pago = pagosValidos.find(p => p.tipo === 'gasto' && p.gasto_id === gasto.id && p.periodo === fecha)
    return { gasto, fecha, monto: redondear(gasto.monto), pago, vencido: !pago && fecha < hoy }
  })).sort((a, b) => a.fecha.localeCompare(b.fecha))

  const pagosSueldos = pagadosEnRango.filter(p => p.tipo === 'sueldo')
  const pagosGastos = pagadosEnRango.filter(p => p.tipo === 'gasto')
  const pagosOtros = pagadosEnRango.filter(p => p.tipo === 'otro')
  const totalPagado = suma(pagadosEnRango)
  const pendientesGastos = vencimientos.filter(v => !v.pago)
  const pendientesSueldos = sueldosDetalle.filter(s => s.pendiente > 0)
  const totalPendiente = redondear(suma(pendientesGastos) + pendientesSueldos.reduce((s, x) => s + x.pendiente, 0))

  // Ganancia operativa (devengado): el capital del crédito no es gasto; sí sus intereses y comisiones.
  const sueldosPrevistos = redondear(sueldosDetalle.reduce((s, x) => s + x.previsto.total, 0))
  const gastosOperativos = redondear(vencimientos.filter(v => v.gasto.categoria !== 'credito').reduce((s, v) => s + v.monto, 0))
  const pagosCredito = pagosGastos.filter(p => gastos.find(g => g.id === p.gasto_id)?.categoria === 'credito')
  const sinDesglose = pagosCredito.filter(p => p.intereses == null && p.comisiones == null && p.capital == null)
  const creditoPendiente = vencimientos.filter(v => v.gasto.categoria === 'credito' && !v.pago)
  const costoCredito = redondear(pagosCredito.reduce((s, p) => s + Number(p.intereses || 0) + Number(p.comisiones || 0), 0))
  const limitaciones = []
  if (sinDesglose.length) limitaciones.push(`${sinDesglose.length} pago${sinDesglose.length > 1 ? 's' : ''} del crédito sin separar capital, intereses y comisiones.`)
  if (creditoPendiente.length) limitaciones.push('Hay cuotas de crédito sin pagar; sus intereses todavía no se conocen.')
  if (sueldosDetalle.some(s => s.previsto.porConfirmar)) limitaciones.push('Incluye un sueldo marcado como «por confirmar».')
  const ganancia = sinDesglose.length ? null
    : redondear(ingresos.total - sueldosPrevistos - gastosOperativos - suma(pagosOtros) - costoCredito)

  // Proyección de cierre del mes (solo si el período incluye hoy). Es una estimación.
  let proyeccion = null
  if (hoy >= desde && hoy <= hasta) {
    const mesDesde = inicioMes(hoy), mesHasta = finMes(hoy)
    const transcurridos = diasEntre(mesDesde, hoy) + 1, totalDias = diasEntre(mesDesde, mesHasta) + 1
    const ingresosMes = desde === mesDesde && hasta === mesHasta ? ingresos.total : null
    if (ingresosMes != null) {
      const ingresosEstimados = redondear(ingresosMes / transcurridos * totalDias)
      const obligaciones = redondear(sueldosPrevistos + suma(vencimientos) + suma(pagosOtros))
      const egresosEstimados = redondear(Math.max(obligaciones, totalPagado))
      proyeccion = { ingresosEstimados, egresosEstimados, saldo: redondear(ingresosEstimados - egresosEstimados), transcurridos, totalDias }
    }
  }

  return {
    ingresos,
    sueldos: { detalle: sueldosDetalle, previsto: sueldosPrevistos, pagado: suma(pagosSueldos), pagos: pagosSueldos },
    gastos: { vencimientos, previsto: suma(vencimientos), pagado: suma(pagosGastos), pagos: pagosGastos },
    otros: { pagado: suma(pagosOtros), pagos: pagosOtros },
    totalPagado,
    saldo: redondear(ingresos.total - totalPagado),
    pendientes: { total: totalPendiente, gastos: pendientesGastos, sueldos: pendientesSueldos },
    ganancia: { valor: ganancia, limitaciones, sueldosPrevistos, gastosOperativos, costoCredito },
    proyeccion
  }
}

// Serie diaria (o semanal si el rango es largo) para el gráfico de ingresos y egresos.
export function serieFlujo(ingresos, pagos, desde, hasta) {
  const dias = diasEntre(desde, hasta) + 1
  const semanal = dias > 45
  const clave = fecha => semanal ? sumarDias(fecha, 1 - diaSemanaISO(fecha)) : fecha
  const puntos = new Map()
  for (const dia of cadaDia(semanal ? clave(desde) : desde, hasta)) if (!semanal || diaSemanaISO(dia) === 1) puntos.set(dia, { fecha: dia, ingresos: 0, egresos: 0 })
  for (const m of ingresos.movimientos) { const p = puntos.get(clave(m.fecha)); if (p) p.ingresos += m.monto }
  for (const p of pagos) {
    if (p.anulado_en || p.fecha_pago < desde || p.fecha_pago > hasta) continue
    const punto = puntos.get(clave(p.fecha_pago)); if (punto) punto.egresos += Number(p.monto)
  }
  return { semanal, puntos: [...puntos.values()].map(p => ({ ...p, ingresos: redondear(p.ingresos), egresos: redondear(p.egresos) })) }
}
