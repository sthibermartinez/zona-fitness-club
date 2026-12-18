import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Ban, Check, ChevronRight, History, Pencil, Plus, Receipt, Users, Wallet, X } from 'lucide-react'
import { supabase } from './supabase'
import {
  DIAS_SEMANA, FRECUENCIAS, PERIODOS, diasEntre, fechaGuatemala, finMes, historialSueldos, ingresosPeriodo, inicioMes,
  quetzales, rangoPeriodo, redondear, resumenFinanciero, serieFlujo, sueldoPrevisto, sumarDias, tarifaVigente, vencimientosGasto
} from './calculosFinanzas'
import './Finanzas.css'

const PESTANAS = [
  { id: 'resumen', nombre: 'Resumen', icono: Wallet },
  { id: 'sueldos', nombre: 'Sueldos', icono: Users },
  { id: 'gastos', nombre: 'Gastos fijos', icono: Receipt },
  { id: 'pagos', nombre: 'Pagos registrados', icono: History }
]
const METODOS = ['Efectivo', 'Transferencia', 'Depósito', 'Tarjeta', 'Cheque', 'Otro']
const ORIGENES = { fuera_caja: 'Fuera de caja', banco: 'Cuenta bancaria', caja: 'Efectivo de caja' }
const TABLA_FALTANTE = new Set(['42P01', 'PGRST205', 'PGRST202'])

const formatoLargo = new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const formatoCorto = new Intl.DateTimeFormat('es-GT', { day: '2-digit', month: 'short', timeZone: 'UTC' })
const fechaLarga = fecha => fecha ? formatoLargo.format(new Date(`${fecha}T00:00:00Z`)) : ''
const fechaCorta = fecha => fecha ? formatoCorto.format(new Date(`${fecha}T00:00:00Z`)).replace('.', '') : ''
const nombreMes = fecha => new Intl.DateTimeFormat('es-GT', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${fecha}T00:00:00Z`))
const numero = texto => Number(String(texto ?? '').replace(',', '.'))
const montoValido = (texto, { cero = false } = {}) => {
  const valor = numero(texto)
  return String(texto ?? '').trim() !== '' && /^\d+([.,]\d{1,2})?$/.test(String(texto).trim()) && Number.isFinite(valor) && (cero ? valor >= 0 : valor > 0)
}
const describirTarifa = tarifa => !tarifa ? 'Sin sueldo registrado'
  : !tarifa.activo ? 'Inactivo'
    : tarifa.tipo_pago === 'diario'
      ? `${quetzales(tarifa.monto)} diarios · ${(tarifa.dias_semana || []).map(d => DIAS_SEMANA[d]).join(', ')}`
      : `${quetzales(tarifa.monto)} mensuales`

async function leerPaginas(consulta) {
  const filas = []
  for (let inicio = 0; ; inicio += 500) {
    const { data, error } = await consulta().range(inicio, inicio + 499)
    if (error) throw error
    filas.push(...data)
    if (data.length < 500) return filas
  }
}

function mensajeError(error, respaldo) {
  if (!error) return respaldo
  if (error.code === '23505') {
    if (String(error.message).includes('gasto_periodo')) return 'Ese vencimiento ya tiene un pago registrado.'
    if (String(error.message).includes('nombre')) return 'Ya existe un registro con ese nombre.'
    if (String(error.message).includes('perfil')) return 'Esa cuenta de instructor ya está vinculada a otra persona.'
  }
  if (error.code === '42501') return 'Tu cuenta no tiene permiso para modificar las finanzas.'
  if (error.code === 'P0001') return error.message
  return respaldo
}

// ── Ventana emergente común ───────────────────────────────────────────────────────
function Ventana({ titulo, descripcion, alCerrar, children, ancho }) {
  const idTitulo = useId()
  useEffect(() => {
    const alPresionar = evento => { if (evento.key === 'Escape') alCerrar() }
    document.addEventListener('keydown', alPresionar)
    return () => document.removeEventListener('keydown', alPresionar)
  }, [alCerrar])
  return (
    <div className="modal-overlay" onClick={alCerrar}>
      <div className={`confirmation-modal fin-ventana${ancho ? ' fin-ventana-ancha' : ''}`} role="dialog" aria-modal="true" aria-labelledby={idTitulo} onClick={e => e.stopPropagation()}>
        <button type="button" className="modal-close" aria-label="Cerrar" onClick={alCerrar}><X size={18} /></button>
        <h2 id={idTitulo}>{titulo}</h2>
        {descripcion && <p className="modal-description">{descripcion}</p>}
        {children}
      </div>
    </div>
  )
}

function Campo({ etiqueta, ayuda, error, children }) {
  return <label className="fin-campo">{etiqueta}{children}{error ? <span className="campo-error">{error}</span> : ayuda && <span className="campo-ayuda">{ayuda}</span>}</label>
}

function Interruptor({ titulo, ayuda, activo, alCambiar }) {
  const id = useId()
  return <div className="campo-interruptor fin-interruptor">
    <div><span className="campo-interruptor-titulo" id={id}>{titulo}</span><span className="campo-interruptor-ayuda">{ayuda}</span></div>
    <label className="switch-control"><input type="checkbox" role="switch" aria-checked={activo} aria-labelledby={id} checked={activo} onChange={e => alCambiar(e.target.checked)} /><span className="switch-slider" /></label>
  </div>
}

function CampoMonto({ valor, alCambiar, invalido, ...resto }) {
  return <span className="campo-moneda"><span aria-hidden="true">Q</span>
    <input inputMode="decimal" autoComplete="off" value={valor} onChange={e => alCambiar(e.target.value)} aria-invalid={invalido || undefined} {...resto} /></span>
}

// ── Gráfico: ingresos arriba, egresos abajo ──────────────────────────────────────────
function GraficoFlujo({ serie }) {
  const { puntos, semanal } = serie
  const maximo = Math.max(1, ...puntos.map(p => Math.max(p.ingresos, p.egresos)))
  const ancho = Math.max(puntos.length * 14, 280)
  const alto = 180, medio = alto / 2, barra = Math.max(4, Math.min(18, ancho / puntos.length - 4))
  const paso = Math.ceil(puntos.length / 6)
  const etiquetas = puntos.length <= 8 ? puntos : puntos.filter((_, i) => i === puntos.length - 1 || (i % paso === 0 && puntos.length - 1 - i >= paso / 2))
  if (!puntos.some(p => p.ingresos || p.egresos)) return <p className="fin-vacio">Sin movimientos en este período.</p>
  return (
    <figure className="fin-grafico">
      <div className="fin-grafico-lienzo">
        <svg viewBox={`0 0 ${ancho} ${alto + 22}`} role="img" preserveAspectRatio="none"
          aria-label={`Ingresos y egresos por ${semanal ? 'semana' : 'día'}`}>
          <line x1="0" x2={ancho} y1={medio} y2={medio} className="fin-grafico-eje" />
          {puntos.map((p, i) => {
            const x = (i + 0.5) * (ancho / puntos.length) - barra / 2
            const hi = p.ingresos / maximo * (medio - 6), he = p.egresos / maximo * (medio - 6)
            return <g key={p.fecha}>
              <title>{`${semanal ? 'Semana del ' : ''}${fechaCorta(p.fecha)}: ingresos ${quetzales(p.ingresos)}, egresos ${quetzales(p.egresos)}`}</title>
              {hi > 0 && <rect className="fin-barra-ingreso" x={x} y={medio - hi} width={barra} height={hi} rx="2" />}
              {he > 0 && <rect className="fin-barra-egreso" x={x} y={medio + 1} width={barra} height={he} rx="2" />}
            </g>
          })}
          {etiquetas.map(p => {
            const i = puntos.indexOf(p)
            return <text key={p.fecha} x={i === 0 ? 2 : i === puntos.length - 1 ? ancho - 2 : (i + 0.5) * (ancho / puntos.length)} y={alto + 16} textAnchor={i === 0 ? 'start' : i === puntos.length - 1 ? 'end' : 'middle'} className="fin-grafico-texto">{fechaCorta(p.fecha)}</text>
          })}
        </svg>
      </div>
      <figcaption><span className="fin-leyenda fin-leyenda-ingreso">Ingresos recibidos</span><span className="fin-leyenda fin-leyenda-egreso">Egresos pagados</span>
        <span className="fin-leyenda-nota">{semanal ? 'Por semana' : 'Por día'} · máximo {quetzales(maximo)}</span></figcaption>
    </figure>
  )
}

// ── Componente principal ─────────────────────────────────────────────────────────
export default function Finanzas({ pagosAdmin, hojas, SelectorOpcion, SelectorFecha, notificar }) {
  const [hoy] = useState(() => fechaGuatemala())
  const [pestana, setPestana] = useState('resumen')
  const [periodo, setPeriodo] = useState('mes')
  const [personalizado, setPersonalizado] = useState(() => ({ desde: inicioMes(fechaGuatemala()), hasta: fechaGuatemala() }))
  const [datos, setDatos] = useState(null)
  const [errorCarga, setErrorCarga] = useState('')
  const [ventas, setVentas] = useState({ clave: '', filas: [], error: false })
  const [revision, setRevision] = useState(0)
  const [detalle, setDetalle] = useState(null)
  const [filtroMovimientos, setFiltroMovimientos] = useState('todos')
  const [formSueldo, setFormSueldo] = useState(null)
  const [formExcepciones, setFormExcepciones] = useState(null)
  const [formGasto, setFormGasto] = useState(null)
  const [formPago, setFormPago] = useState(null)
  const [formAnular, setFormAnular] = useState(null)
  const [historial, setHistorial] = useState(null)
  const [guardando, setGuardando] = useState(false)
  const [errorForm, setErrorForm] = useState('')
  const operacionPago = useRef(null)

  const { desde, hasta } = rangoPeriodo(periodo, hoy, personalizado)
  const claveRango = `${desde}|${hasta}`

  const recargar = useCallback(() => setRevision(valor => valor + 1), [])

  useEffect(() => {
    let vigente = true
    Promise.all([
      supabase.from('finanzas_personal').select('*').order('nombre'),
      supabase.from('finanzas_sueldos').select('*').order('vigente_desde'),
      supabase.from('finanzas_dias_excepcion').select('*').order('fecha'),
      supabase.from('finanzas_gastos').select('*').order('nombre'),
      supabase.from('finanzas_pagos').select('*').order('fecha_pago', { ascending: false }),
      supabase.from('perfiles').select('id, nombre_completo, rol, activo').order('nombre_completo')
    ]).then(respuestas => {
      if (!vigente) return
      const fallo = respuestas.find(r => r.error)
      if (fallo) {
        setErrorCarga(TABLA_FALTANTE.has(fallo.error.code)
          ? 'Falta aplicar la migración de finanzas (20261218100000_finanzas_sueldos_gastos.sql) en Supabase.'
          : 'No se pudieron cargar los datos financieros. Revisa la conexión y vuelve a intentarlo.')
        return
      }
      const [personal, sueldos, excepciones, gastos, pagos, perfiles] = respuestas.map(r => r.data || [])
      setErrorCarga('')
      setDatos({ personal, sueldos, excepciones, gastos, pagos, perfiles })
    })
    return () => { vigente = false }
  }, [revision])

  // Cobros de caja del período (se consultan por rango, en hora de Guatemala).
  useEffect(() => {
    let vigente = true
    leerPaginas(() => supabase.from('ventas')
      .select('id,cobrada_en,total,anulada_en,ventas_detalle(nombre,subtotal)')
      .gte('cobrada_en', `${desde}T00:00:00-06:00`).lt('cobrada_en', `${sumarDias(hasta, 1)}T00:00:00-06:00`).order('id'))
      .then(filas => { if (vigente) setVentas({ clave: claveRango, filas: filas.map(v => ({ ...v, fecha: fechaGuatemala(new Date(v.cobrada_en)) })), error: false }) })
      .catch(() => { if (vigente) setVentas({ clave: claveRango, filas: [], error: true }) })
    return () => { vigente = false }
  }, [claveRango, desde, hasta, revision])

  const ventasListas = ventas.clave === claveRango
  const ingresos = useMemo(() => ingresosPeriodo({ ventas: ventas.filas, pagosAdmin, hojas }, desde, hasta), [ventas.filas, pagosAdmin, hojas, desde, hasta])
  const resumen = useMemo(() => datos && resumenFinanciero({ desde, hasta, hoy, ingresos, ...datos }), [datos, desde, hasta, hoy, ingresos])
  const serie = useMemo(() => datos && serieFlujo(ingresos, datos.pagos, desde, hasta), [datos, ingresos, desde, hasta])

  const personaPorId = useMemo(() => new Map((datos?.personal || []).map(p => [p.id, p])), [datos])
  const gastoPorId = useMemo(() => new Map((datos?.gastos || []).map(g => [g.id, g])), [datos])

  function cerrarFormularios() {
    setFormSueldo(null); setFormExcepciones(null); setFormGasto(null); setFormPago(null); setFormAnular(null); setErrorForm('')
    operacionPago.current = null
  }

  async function ejecutar(accion, exito, respaldo) {
    setGuardando(true); setErrorForm('')
    try {
      const error = await accion()
      if (error) { setErrorForm(mensajeError(error, respaldo)); return false }
      notificar?.(exito)
      cerrarFormularios()
      recargar()
      return true
    } finally {
      setGuardando(false)
    }
  }

  // ── Movimientos para la tabla y el detalle de cada cifra ────────────────────────
  const conceptoPago = pago => pago.tipo === 'sueldo' ? `Sueldo · ${personaPorId.get(pago.personal_id)?.nombre || 'Personal'}`
    : pago.tipo === 'gasto' ? `${gastoPorId.get(pago.gasto_id)?.nombre || 'Gasto'} · ${pago.concepto}` : pago.concepto
  const filaPago = pago => ({ id: pago.id, fecha: pago.fecha_pago, concepto: conceptoPago(pago), sub: `${pago.metodo} · ${ORIGENES[pago.origen]}`, monto: -Number(pago.monto), estado: 'Pagado' })
  const filaIngreso = m => ({ id: m.id, fecha: m.fecha, concepto: m.concepto, sub: m.fuente, monto: m.monto, estado: 'Recibido' })

  function abrirDetalle(clave) {
    if (!resumen) return
    const r = resumen
    const mapa = {
      ingresos: { titulo: 'Ingresos del período', descripcion: 'Cobros de caja, pagos de membresía registrados en administración y hojas diarias antiguas (solo en días sin caja). No incluye ventas de Felynx.', filas: r.ingresos.movimientos.map(filaIngreso), total: r.ingresos.total },
      sueldos: { titulo: 'Sueldos', descripcion: 'Previsto según el sueldo vigente de cada día del período, y lo efectivamente pagado.',
        filas: [...r.sueldos.detalle.map(s => ({ id: s.persona.id, fecha: null, concepto: s.persona.nombre,
          sub: `Previsto ${quetzales(s.previsto.total)}${s.previsto.diasPagados ? ` · ${s.previsto.diasPagados} días` : ''} · pagado ${quetzales(s.pagado)}`,
          monto: -s.previsto.total, estado: s.previsto.porConfirmar ? 'Por confirmar' : s.pendiente > 0 ? 'Pendiente' : 'Al día' }))], total: -r.sueldos.previsto },
      gastos: { titulo: 'Gastos fijos', descripcion: 'Vencimientos del período y su estado de pago.',
        filas: r.gastos.vencimientos.map(v => ({ id: `${v.gasto.id}-${v.fecha}`, fecha: v.fecha, concepto: v.gasto.nombre, sub: FRECUENCIAS[v.gasto.frecuencia],
          monto: -v.monto, estado: v.pago ? 'Pagado' : v.vencido ? 'Vencido' : 'Pendiente' })), total: -r.gastos.previsto },
      otros: { titulo: 'Otros egresos', descripcion: 'Pagos registrados que no son sueldos ni gastos fijos.', filas: r.otros.pagos.map(filaPago), total: -r.otros.pagado },
      pagado: { titulo: 'Total pagado', descripcion: 'Todo el dinero que salió en el período (sueldos, gastos fijos, créditos y otros). Los pagos anulados no cuentan.',
        filas: [...r.sueldos.pagos, ...r.gastos.pagos, ...r.otros.pagos].sort((a, b) => b.fecha_pago.localeCompare(a.fecha_pago)).map(filaPago), total: -r.totalPagado },
      pendientes: { titulo: 'Pagos pendientes', descripcion: 'Vencimientos de gastos sin pagar y diferencia entre sueldo previsto y pagado en el período.',
        filas: [...r.pendientes.gastos.map(v => ({ id: `${v.gasto.id}-${v.fecha}`, fecha: v.fecha, concepto: v.gasto.nombre, sub: v.vencido ? 'Vencido' : 'Por vencer', monto: -v.monto, estado: v.vencido ? 'Vencido' : 'Pendiente' })),
          ...r.pendientes.sueldos.map(s => ({ id: s.persona.id, fecha: null, concepto: `Sueldo · ${s.persona.nombre}`, sub: `Previsto ${quetzales(s.previsto.total)} · pagado ${quetzales(s.pagado)}`, monto: -s.pendiente, estado: 'Pendiente' }))],
        total: -r.pendientes.total }
    }
    setDetalle(mapa[clave])
  }

  const movimientos = !resumen ? [] : [
    ...resumen.ingresos.movimientos.map(filaIngreso),
    ...datos.pagos.filter(p => p.fecha_pago >= desde && p.fecha_pago <= hasta)
      .map(p => ({ ...filaPago(p), estado: p.anulado_en ? 'Anulado' : 'Pagado', anulado: Boolean(p.anulado_en) }))
  ].filter(f => filtroMovimientos === 'todos' || (filtroMovimientos === 'ingresos' ? f.monto > 0 : f.monto < 0))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))

  // ── Formularios ───────────────────────────────────────────────────────────────
  function abrirSueldo(persona) {
    const tarifa = persona ? tarifaVigente(datos.sueldos, persona.id, hoy) || historialSueldos(datos.sueldos, persona.id)[0] : null
    setErrorForm('')
    setFormSueldo({
      id: persona?.id || null, nombre: persona?.nombre || '', perfil_id: persona?.perfil_id || '',
      tipo_pago: tarifa?.tipo_pago || 'mensual', monto: tarifa ? String(Number(tarifa.monto)) : '',
      dias_semana: tarifa?.dias_semana?.map(Number) || [1, 2, 3, 4, 5, 6], activo: tarifa ? tarifa.activo : true,
      vigente_desde: hoy, por_confirmar: false, nota: '', tarifaActual: tarifa, confirmando: false
    })
  }

  async function guardarSueldo(evento) {
    evento.preventDefault()
    const f = formSueldo
    const nombre = f.nombre.trim().replace(/\s+/g, ' ')
    if (nombre.length < 2) return setErrorForm('Escribe el nombre del trabajador.')
    if (f.activo && !montoValido(f.monto)) return setErrorForm('Escribe un monto mayor que Q0 (máximo dos decimales).')
    if (f.tipo_pago === 'diario' && !f.dias_semana.length) return setErrorForm('Elige al menos un día de pago.')
    if (!f.vigente_desde) return setErrorForm('Elige la fecha de vigencia del cambio.')
    const duplicado = datos.personal.find(p => p.id !== f.id && p.nombre.trim().toLowerCase() === nombre.toLowerCase())
    if (duplicado) return setErrorForm(`Ya existe «${duplicado.nombre}». Edita ese registro en lugar de crear otro.`)
    if (f.perfil_id && datos.personal.some(p => p.id !== f.id && p.perfil_id === f.perfil_id)) return setErrorForm('Esa cuenta de instructor ya está vinculada a otra persona.')

    const t = f.tarifaActual
    const nueva = { tipo_pago: f.tipo_pago, monto: f.activo ? redondear(numero(f.monto)) : Number(t?.monto || 0),
      dias_semana: f.tipo_pago === 'diario' ? [...f.dias_semana].sort() : [1, 2, 3, 4, 5, 6], activo: f.activo }
    const cambiaTarifa = !t || f.confirmando || t.tipo_pago !== nueva.tipo_pago || Number(t.monto) !== nueva.monto || t.activo !== nueva.activo
      || (nueva.tipo_pago === 'diario' && String(t.dias_semana?.map(Number).sort()) !== String(nueva.dias_semana))

    await ejecutar(async () => {
      let personaId = f.id
      const cambiosPersona = { nombre, perfil_id: f.perfil_id || null, activo: f.activo }
      if (personaId) {
        const actual = personaPorId.get(personaId)
        if (actual.nombre !== nombre || (actual.perfil_id || null) !== cambiosPersona.perfil_id || actual.activo !== f.activo) {
          const { error } = await supabase.from('finanzas_personal').update(cambiosPersona).eq('id', personaId)
          if (error) return error
        }
      } else {
        const { data, error } = await supabase.from('finanzas_personal').insert(cambiosPersona).select('id').single()
        if (error) return error
        personaId = data.id
      }
      if (cambiaTarifa) {
        const { error } = await supabase.from('finanzas_sueldos').insert({ personal_id: personaId, ...nueva,
          vigente_desde: f.vigente_desde, por_confirmar: false, nota: f.nota.trim() || (f.confirmando ? 'Monto confirmado.' : null) })
        if (error) return error
      }
      return null
    }, f.confirmando ? `Sueldo de ${nombre} confirmado` : `Sueldo de ${nombre} guardado`, 'No se pudo guardar el sueldo. Inténtalo de nuevo.')
  }

  function abrirPago(base) {
    operacionPago.current = crypto.randomUUID()
    setErrorForm('')
    setFormPago({ fecha_pago: hoy, metodo: 'Efectivo', origen: 'fuera_caja', nota: '', capital: '', intereses: '', comisiones: '', ...base })
  }

  async function guardarPago(evento) {
    evento.preventDefault()
    const f = formPago
    if (!montoValido(f.monto)) return setErrorForm('Escribe un monto mayor que Q0 (máximo dos decimales).')
    if (f.tipo === 'otro' && f.concepto.trim().length < 2) return setErrorForm('Escribe en qué se gastó.')
    if (!f.fecha_pago) return setErrorForm('Elige la fecha del pago.')
    const desglose = ['capital', 'intereses', 'comisiones'].filter(c => String(f[c]).trim() !== '')
    if (desglose.some(c => !montoValido(f[c], { cero: true }))) return setErrorForm('Revisa los montos de capital, intereses y comisiones.')
    if (desglose.length && redondear(desglose.reduce((s, c) => s + numero(f[c]), 0)) !== redondear(numero(f.monto))) {
      return setErrorForm('Capital + intereses + comisiones debe sumar el monto pagado.')
    }
    const fila = { id: operacionPago.current, tipo: f.tipo, personal_id: f.personal_id || null, gasto_id: f.gasto_id || null,
      periodo: f.periodo || null, fecha_pago: f.fecha_pago, monto: redondear(numero(f.monto)), metodo: f.metodo, origen: f.origen,
      concepto: f.concepto.trim(), nota: f.nota.trim() || null }
    if (desglose.length) for (const c of ['capital', 'intereses', 'comisiones']) fila[c] = redondear(numero(f[c] || 0))
    await ejecutar(async () => {
      const { error } = await supabase.from('finanzas_pagos').insert(fila)
      // Un reintento con el mismo identificador ya quedó guardado: no se duplica.
      if (error?.code === '23505' && String(error.message).includes('pkey')) return null
      return error
    }, `Pago registrado · ${quetzales(fila.monto)}`, 'No se pudo registrar el pago. Inténtalo de nuevo.')
  }

  async function anularPago(evento) {
    evento.preventDefault()
    if (formAnular.motivo.trim().length < 3) return setErrorForm('Escribe el motivo de la anulación.')
    await ejecutar(async () => (await supabase.from('finanzas_pagos')
      .update({ anulado_en: new Date().toISOString(), anulado_motivo: formAnular.motivo.trim() }).eq('id', formAnular.pago.id)).error,
    'Pago anulado', 'No se pudo anular el pago.')
  }

  function abrirGasto(gasto) {
    setErrorForm('')
    setFormGasto(gasto ? { ...gasto, monto: String(Number(gasto.monto)), dia_vencimiento: gasto.dia_vencimiento ? String(gasto.dia_vencimiento) : '', nota: gasto.nota || '' }
      : { id: null, nombre: '', categoria: 'fijo', frecuencia: 'mensual', monto: '', dia_vencimiento: '', inicio: inicioMes(hoy), activo: true, nota: '' })
  }

  async function guardarGasto(evento) {
    evento.preventDefault()
    const f = formGasto
    const nombre = f.nombre.trim().replace(/\s+/g, ' ')
    if (nombre.length < 2) return setErrorForm('Escribe el nombre del gasto.')
    if (!montoValido(f.monto)) return setErrorForm('Escribe un monto mayor que Q0 (máximo dos decimales).')
    const dia = f.dia_vencimiento === '' ? null : Number(f.dia_vencimiento)
    if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= 31)) return setErrorForm('El día de vencimiento debe estar entre 1 y 31.')
    if (datos.gastos.some(g => g.id !== f.id && g.nombre.trim().toLowerCase() === nombre.toLowerCase())) return setErrorForm('Ya existe un gasto con ese nombre.')
    const anterior = f.id ? gastoPorId.get(f.id) : null
    const fila = { nombre, categoria: f.categoria, frecuencia: f.frecuencia, monto: redondear(numero(f.monto)), dia_vencimiento: dia,
      inicio: f.inicio || inicioMes(hoy), activo: f.activo, nota: f.nota.trim() || null,
      inactivo_desde: f.activo ? null : (anterior && !anterior.activo ? anterior.inactivo_desde : hoy) }
    await ejecutar(async () => (f.id
      ? await supabase.from('finanzas_gastos').update(fila).eq('id', f.id)
      : await supabase.from('finanzas_gastos').insert(fila)).error,
    f.id ? `Gasto «${nombre}» actualizado` : `Gasto «${nombre}» agregado`, 'No se pudo guardar el gasto.')
  }

  async function guardarExcepcion(evento) {
    evento.preventDefault()
    const f = formExcepciones
    if (!f.fecha) return setErrorForm('Elige la fecha.')
    if (!montoValido(f.monto, { cero: true })) return setErrorForm('Escribe el monto pagado ese día (0 si no trabajó).')
    setGuardando(true); setErrorForm('')
    const { error } = await supabase.from('finanzas_dias_excepcion')
      .upsert({ personal_id: f.persona.id, fecha: f.fecha, monto: redondear(numero(f.monto)), nota: f.nota.trim() || null }, { onConflict: 'personal_id,fecha' })
    setGuardando(false)
    if (error) return setErrorForm(mensajeError(error, 'No se pudo guardar el día.'))
    notificar?.('Día guardado')
    setFormExcepciones(actual => ({ ...actual, fecha: '', monto: '0', nota: '' }))
    recargar()
  }

  async function quitarExcepcion(excepcion) {
    const { error } = await supabase.from('finanzas_dias_excepcion').delete().eq('id', excepcion.id)
    if (error) return setErrorForm(mensajeError(error, 'No se pudo quitar el día.'))
    notificar?.('Día quitado')
    recargar()
  }

  async function verHistorial(titulo, ids, extra = []) {
    setHistorial({ titulo, filas: null, extra })
    const { data, error } = await supabase.from('finanzas_historial').select('*').in('registro_id', ids).order('en', { ascending: false }).limit(100)
    setHistorial({ titulo, filas: error ? [] : data, extra, error: Boolean(error) })
  }

  // ── Render ──────────────────────────────────────────────────────────────────────
  if (errorCarga) {
    return <div className="content-card fin-estado" role="alert"><AlertTriangle size={22} /><div><h3>Finanzas no disponible</h3><p>{errorCarga}</p>
      <button type="button" className="cancel-button" onClick={() => { setErrorCarga(''); recargar() }}>Reintentar</button></div></div>
  }
  if (!datos) return <div className="content-card fin-estado" role="status"><span className="fin-cargando" aria-hidden="true" /><p>Cargando finanzas…</p></div>

  const r = resumen
  const opcionesPerfil = [{ value: '', label: 'Sin vincular' }, ...datos.perfiles.map(p => ({ value: p.id, label: `${p.nombre_completo || 'Sin nombre'}${p.rol === 'admin' ? ' · administración' : ''}` }))]
  const tarjeta = (clave, etiqueta, valor, nota, tono) => (
    <button type="button" className={`fin-tarjeta${tono ? ` fin-tarjeta-${tono}` : ''}`} onClick={() => abrirDetalle(clave)}>
      <span className="fin-tarjeta-etiqueta">{etiqueta}<ChevronRight size={14} aria-hidden="true" /></span>
      <strong>{valor}</strong>
      {nota && <small>{nota}</small>}
    </button>
  )

  return (
    <div className="finanzas">
      <div className="section-actions">
        <div>
          <h2>Finanzas</h2>
          <p>Cuánto entra, cuánto sale y cuánto le queda al gimnasio.</p>
        </div>
      </div>

      <div className="fin-pestanas" role="tablist" aria-label="Secciones de finanzas">
        {PESTANAS.map(({ id, nombre, icono: Icono }) => (
          <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? 'activa' : ''} onClick={() => setPestana(id)}>
            <Icono size={16} aria-hidden="true" />{nombre}
          </button>
        ))}
      </div>

      {(pestana === 'resumen' || pestana === 'pagos' || pestana === 'sueldos') && (
        <div className="content-card fin-periodo">
          <div className="fin-segmentos" role="radiogroup" aria-label="Período">
            {Object.entries(PERIODOS).map(([clave, nombre]) => (
              <button key={clave} type="button" role="radio" aria-checked={periodo === clave} className={periodo === clave ? 'activo' : ''} onClick={() => setPeriodo(clave)}>{nombre}</button>
            ))}
          </div>
          {periodo === 'rango' && <div className="fin-rango">
            <label>Desde<SelectorFecha value={personalizado.desde} onChange={fecha => setPersonalizado(actual => ({ ...actual, desde: fecha }))} etiqueta="Desde" /></label>
            <label>Hasta<SelectorFecha value={personalizado.hasta} onChange={fecha => setPersonalizado(actual => ({ ...actual, hasta: fecha }))} etiqueta="Hasta" /></label>
          </div>}
          <p className="fin-rango-texto">{desde === hasta ? fechaLarga(desde) : `${fechaLarga(desde)} – ${fechaLarga(hasta)}`}
            <span> · {diasEntre(desde, hasta) + 1} día{desde === hasta ? '' : 's'} · hora de Guatemala</span></p>
        </div>
      )}

      {pestana === 'resumen' && (
        <div key={claveRango} className="fin-vista">
          {ventas.error && <p className="cloud-error" role="alert">No se pudieron cargar los cobros de caja de este período. Las cifras de ingresos pueden estar incompletas.</p>}
          {!ventasListas && <p className="fin-actualizando" role="status">Actualizando cifras…</p>}

          <section className={`fin-principal${ventasListas ? '' : ' fin-pendiente'}`} aria-label="Saldo del período">
            <div>
              <span>Saldo disponible del período</span>
              <strong className={r.saldo < 0 ? 'negativo' : ''}>{quetzales(r.saldo)}</strong>
              <p>Dinero recibido {quetzales(r.ingresos.total)} − dinero pagado {quetzales(r.totalPagado)}</p>
            </div>
            <div className="fin-principal-lateral">
              <span>Ganancia operativa</span>
              {r.ganancia.valor == null
                ? <strong className="fin-sin-dato">Sin calcular</strong>
                : <strong className={r.ganancia.valor < 0 ? 'negativo' : ''}>{quetzales(r.ganancia.valor)}</strong>}
              <p>Ingresos − sueldos previstos − gastos operativos − otros egresos − intereses y comisiones del crédito.</p>
              {r.ganancia.limitaciones.length > 0 && <ul className="fin-limitaciones">{r.ganancia.limitaciones.map(l => <li key={l}>{l}</li>)}</ul>}
            </div>
          </section>

          <div className={`fin-tarjetas${ventasListas ? '' : ' fin-pendiente'}`}>
            {tarjeta('ingresos', 'Ingresos del período', quetzales(r.ingresos.total), `${r.ingresos.movimientos.length} cobros recibidos`, 'ingreso')}
            {tarjeta('sueldos', 'Sueldos', quetzales(r.sueldos.pagado), `Pagado · previsto ${quetzales(r.sueldos.previsto)}`)}
            {tarjeta('gastos', 'Gastos fijos', quetzales(r.gastos.pagado), `Pagado · previsto ${quetzales(r.gastos.previsto)}`)}
            {tarjeta('otros', 'Otros egresos', quetzales(r.otros.pagado), `${r.otros.pagos.length} pagos`)}
            {tarjeta('pagado', 'Total pagado', quetzales(r.totalPagado), 'Dinero que ya salió')}
            {tarjeta('pendientes', 'Pagos pendientes', quetzales(r.pendientes.total), `${r.pendientes.gastos.filter(v => v.vencido).length} vencidos`, r.pendientes.gastos.some(v => v.vencido) ? 'alerta' : '')}
          </div>

          <section className="content-card fin-proyeccion" aria-label="Proyección de cierre">
            <div>
              <h3>Proyección de cierre del mes <span className="fin-etiqueta-estimado">Estimación</span></h3>
              {r.proyeccion
                ? <p>Si los cobros siguen al ritmo de los primeros {r.proyeccion.transcurridos} de {r.proyeccion.totalDias} días, el mes cerraría así. No es una ganancia obtenida.</p>
                : <p>Disponible al consultar «Este mes». Los períodos cerrados muestran solo cifras reales.</p>}
            </div>
            {r.proyeccion && <dl>
              <div><dt>Ingresos estimados</dt><dd>{quetzales(r.proyeccion.ingresosEstimados)}</dd></div>
              <div><dt>Egresos del mes</dt><dd>{quetzales(r.proyeccion.egresosEstimados)}</dd></div>
              <div><dt>Saldo estimado</dt><dd className={r.proyeccion.saldo < 0 ? 'negativo' : ''}>{quetzales(r.proyeccion.saldo)}</dd></div>
            </dl>}
          </section>

          <section className="content-card">
            <div className="fin-encabezado"><h3>Ingresos y egresos</h3></div>
            <GraficoFlujo serie={serie} />
          </section>

          {r.pendientes.gastos.length > 0 && (
            <section className="content-card">
              <div className="fin-encabezado"><h3>Gastos por pagar</h3><span>{r.pendientes.gastos.length}</span></div>
              <ul className="fin-lista">
                {r.pendientes.gastos.map(v => (
                  <li key={`${v.gasto.id}-${v.fecha}`}>
                    <div><strong>{v.gasto.nombre}</strong><span>{v.vencido ? 'Venció' : 'Vence'} el {fechaLarga(v.fecha)}</span></div>
                    <span className={`fin-estado-pill ${v.vencido ? 'vencido' : 'pendiente'}`}>{v.vencido ? 'Vencido' : 'Pendiente'}</span>
                    <b>{quetzales(v.monto)}</b>
                    <button type="button" className="cancel-button fin-boton-chico" onClick={() => abrirPago({ tipo: 'gasto', gasto_id: v.gasto.id, periodo: v.fecha, monto: String(v.monto), concepto: `Vencimiento ${fechaCorta(v.fecha)}`, credito: v.gasto.categoria === 'credito', titulo: v.gasto.nombre })}>Marcar pagado</button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="content-card">
            <div className="fin-encabezado">
              <h3>Movimientos</h3>
              <div className="fin-segmentos fin-segmentos-chicos" role="radiogroup" aria-label="Filtrar movimientos">
                {[['todos', 'Todos'], ['ingresos', 'Ingresos'], ['egresos', 'Egresos']].map(([id, nombre]) => (
                  <button key={id} type="button" role="radio" aria-checked={filtroMovimientos === id} className={filtroMovimientos === id ? 'activo' : ''} onClick={() => setFiltroMovimientos(id)}>{nombre}</button>
                ))}
              </div>
            </div>
            <TablaMovimientos filas={movimientos} />
          </section>
        </div>
      )}

      {pestana === 'sueldos' && (
        <div className="fin-vista">
          <div className="fin-acciones">
            <button type="button" className="primary-button" onClick={() => abrirSueldo(null)}><Plus size={16} /> Agregar trabajador</button>
          </div>
          {datos.personal.length === 0 && <p className="empty">Todavía no hay personal registrado.</p>}
          <div className="fin-personal">
            {datos.personal.map(persona => {
              const tarifa = tarifaVigente(datos.sueldos, persona.id, hoy)
              const ultima = historialSueldos(datos.sueldos, persona.id)[0]
              const previsto = sueldoPrevisto(persona, datos.sueldos, datos.excepciones, desde, hasta)
              const pagado = datos.pagos.filter(p => !p.anulado_en && p.tipo === 'sueldo' && p.personal_id === persona.id && p.fecha_pago >= desde && p.fecha_pago <= hasta)
                .reduce((s, p) => s + Number(p.monto), 0)
              const perfil = datos.perfiles.find(p => p.id === persona.perfil_id)
              const futura = ultima && ultima.vigente_desde > hoy ? ultima : null
              const porConfirmar = (tarifa || ultima)?.por_confirmar
              return (
                <article key={persona.id} className={`content-card fin-persona${persona.activo ? '' : ' inactiva'}`}>
                  <header>
                    <div>
                      <h3>{persona.nombre}</h3>
                      <span>{perfil ? `Cuenta: ${perfil.nombre_completo}` : 'Sin cuenta de instructor vinculada'}</span>
                    </div>
                    {!persona.activo ? <span className="fin-estado-pill neutro">Inactivo</span>
                      : porConfirmar ? <span className="fin-estado-pill pendiente">Por confirmar</span>
                        : <span className="fin-estado-pill pagado">Activo</span>}
                  </header>
                  <p className="fin-persona-tarifa">{describirTarifa(tarifa || ultima)}</p>
                  {futura && <p className="campo-ayuda">Cambio programado desde el {fechaLarga(futura.vigente_desde)}: {describirTarifa(futura)}.</p>}
                  {porConfirmar && <p className="fin-aviso">Este monto se leyó de una nota y debe confirmarse antes de darlo por definitivo.</p>}
                  <dl className="fin-persona-cifras">
                    <div><dt>Previsto</dt><dd>{quetzales(previsto.total)}</dd></div>
                    <div><dt>Pagado</dt><dd>{quetzales(pagado)}</dd></div>
                    <div><dt>{previsto.diasPagados ? 'Días pagados' : 'Pendiente'}</dt><dd>{previsto.diasPagados || quetzales(Math.max(0, previsto.total - pagado))}</dd></div>
                  </dl>
                  <div className="fin-persona-acciones">
                    {porConfirmar && <button type="button" className="primary-button fin-boton-chico" onClick={() => { abrirSueldo(persona); setFormSueldo(actual => ({ ...actual, confirmando: true, vigente_desde: (tarifa || ultima).vigente_desde })) }}><Check size={15} /> Confirmar monto</button>}
                    <button type="button" className="cancel-button fin-boton-chico" onClick={() => abrirSueldo(persona)}><Pencil size={15} /> Editar sueldo</button>
                    <button type="button" className="cancel-button fin-boton-chico" onClick={() => abrirPago({ tipo: 'sueldo', personal_id: persona.id, periodo: inicioMes(hoy), monto: String(redondear(Math.max(0, previsto.total - pagado)) || ''), concepto: `Sueldo de ${nombreMes(hoy)}`, titulo: persona.nombre })}>Registrar pago</button>
                    {(tarifa || ultima)?.tipo_pago === 'diario' && <button type="button" className="cancel-button fin-boton-chico" onClick={() => { setErrorForm(''); setFormExcepciones({ persona, fecha: '', monto: '0', nota: '' }) }}>Días especiales</button>}
                    <button type="button" className="boton-enlace" onClick={() => verHistorial(`Historial de ${persona.nombre}`, [persona.id, ...datos.sueldos.filter(s => s.personal_id === persona.id).map(s => s.id)],
                      historialSueldos(datos.sueldos, persona.id))}>Ver historial</button>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      )}

      {pestana === 'gastos' && (
        <div className="fin-vista">
          <div className="fin-acciones">
            <button type="button" className="primary-button" onClick={() => abrirGasto(null)}><Plus size={16} /> Agregar gasto</button>
            <button type="button" className="cancel-button" onClick={() => abrirPago({ tipo: 'otro', monto: '', concepto: '', titulo: 'Otro egreso' })}>Registrar otro egreso</button>
          </div>
          {datos.gastos.length === 0 && <p className="empty">Todavía no hay gastos fijos.</p>}
          <div className="fin-gastos">
            {datos.gastos.map(gasto => {
              const mes = vencimientosGasto(gasto, inicioMes(hoy), finMes(hoy))
              const proximos = mes.map(fecha => ({ fecha, pago: datos.pagos.find(p => !p.anulado_en && p.gasto_id === gasto.id && p.periodo === fecha) }))
              const pagos = datos.pagos.filter(p => p.gasto_id === gasto.id)
              return (
                <article key={gasto.id} className={`content-card fin-gasto${gasto.activo ? '' : ' inactiva'}`}>
                  <header>
                    <div>
                      <h3>{gasto.nombre}</h3>
                      <span>{gasto.categoria === 'credito' ? 'Crédito' : 'Gasto fijo'} · {FRECUENCIAS[gasto.frecuencia]} · {gasto.dia_vencimiento ? `vence el día ${gasto.dia_vencimiento}` : 'sin día de vencimiento'}</span>
                    </div>
                    <strong>{quetzales(gasto.monto)}</strong>
                  </header>
                  {!gasto.activo && <p className="campo-ayuda">Desactivado desde el {fechaLarga(gasto.inactivo_desde)}.</p>}
                  {gasto.activo && proximos.length === 0 && <p className="campo-ayuda">Sin vencimientos este mes.</p>}
                  {proximos.map(({ fecha, pago }) => (
                    <div key={fecha} className="fin-gasto-vencimiento">
                      <span>{nombreMes(fecha).replace(/^./, c => c.toUpperCase())} · {fechaLarga(fecha)}</span>
                      {pago ? <span className="fin-estado-pill pagado">Pagado el {fechaCorta(pago.fecha_pago)}</span>
                        : <button type="button" className="primary-button fin-boton-chico" onClick={() => abrirPago({ tipo: 'gasto', gasto_id: gasto.id, periodo: fecha, monto: String(Number(gasto.monto)), concepto: `Vencimiento ${fechaCorta(fecha)}`, credito: gasto.categoria === 'credito', titulo: gasto.nombre })}>
                          <Check size={15} /> Marcar pagado</button>}
                    </div>
                  ))}
                  {!gasto.dia_vencimiento && gasto.activo && <p className="fin-aviso">Configura el día de vencimiento para calcular correctamente los pagos atrasados.</p>}
                  <div className="fin-persona-acciones">
                    <button type="button" className="cancel-button fin-boton-chico" onClick={() => abrirGasto(gasto)}><Pencil size={15} /> Editar</button>
                    <button type="button" className="boton-enlace" onClick={() => verHistorial(`Historial de ${gasto.nombre}`, [gasto.id, ...pagos.map(p => p.id)], pagos)}>Historial de pagos ({pagos.length})</button>
                  </div>
                </article>
              )
            })}
          </div>
        </div>
      )}

      {pestana === 'pagos' && (
        <div className="fin-vista">
          <section className="content-card">
            <div className="fin-encabezado"><h3>Pagos del período</h3><span>Los pagos no se editan: se anulan y quedan en el historial.</span></div>
            <TablaMovimientos acciones filas={datos.pagos.filter(p => p.fecha_pago >= desde && p.fecha_pago <= hasta)
              .map(p => ({ ...filaPago(p), estado: p.anulado_en ? 'Anulado' : 'Pagado', anulado: Boolean(p.anulado_en), nota: p.anulado_motivo || p.nota, pago: p }))}
              alAnular={pago => { setErrorForm(''); setFormAnular({ pago, motivo: '' }) }} />
          </section>
        </div>
      )}

      {detalle && (
        <Ventana titulo={detalle.titulo} descripcion={detalle.descripcion} alCerrar={() => setDetalle(null)} ancho>
          <TablaMovimientos filas={detalle.filas} />
          <p className="fin-total-detalle">Total <b>{quetzales(Math.abs(detalle.total))}</b></p>
        </Ventana>
      )}

      {formSueldo && (
        <Ventana titulo={formSueldo.confirmando ? 'Confirmar sueldo' : formSueldo.id ? 'Editar sueldo' : 'Agregar trabajador'}
          descripcion="Los cambios se guardan desde la fecha de vigencia. Los sueldos anteriores y los pagos ya registrados no se modifican." alCerrar={cerrarFormularios}>
          <form onSubmit={guardarSueldo} noValidate>
            <div className="form-grid">
              <Campo etiqueta="Nombre del trabajador"><input value={formSueldo.nombre} onChange={e => setFormSueldo({ ...formSueldo, nombre: e.target.value })} maxLength={120} autoComplete="off" /></Campo>
              <Campo etiqueta="Cuenta de instructor" ayuda="Relaciona a la persona con su cuenta para no duplicar empleados.">
                <SelectorOpcion value={formSueldo.perfil_id} options={opcionesPerfil} onChange={valor => setFormSueldo({ ...formSueldo, perfil_id: valor })} /></Campo>
              <Campo etiqueta="Tipo de pago">
                <SelectorOpcion value={formSueldo.tipo_pago} options={[{ value: 'mensual', label: 'Sueldo mensual' }, { value: 'diario', label: 'Pago diario' }]} onChange={valor => setFormSueldo({ ...formSueldo, tipo_pago: valor })} /></Campo>
              <Campo etiqueta={formSueldo.tipo_pago === 'diario' ? 'Pago diario' : 'Sueldo mensual'}>
                <CampoMonto valor={formSueldo.monto} alCambiar={valor => setFormSueldo({ ...formSueldo, monto: valor })} disabled={!formSueldo.activo} placeholder="0.00" /></Campo>
              {formSueldo.tipo_pago === 'diario' && <fieldset className="fin-dias">
                <legend>Días que se pagan</legend>
                {[1, 2, 3, 4, 5, 6, 7].map(dia => {
                  const marcado = formSueldo.dias_semana.includes(dia)
                  return <button key={dia} type="button" aria-pressed={marcado} className={marcado ? 'activo' : ''}
                    onClick={() => setFormSueldo({ ...formSueldo, dias_semana: marcado ? formSueldo.dias_semana.filter(d => d !== dia) : [...formSueldo.dias_semana, dia] })}>{DIAS_SEMANA[dia]}</button>
                })}
                {formSueldo.monto && montoValido(formSueldo.monto) && <span className="campo-ayuda">
                  {(() => {
                    const borrador = { personal_id: formSueldo.id || 'vista', tipo_pago: 'diario', monto: numero(formSueldo.monto), dias_semana: formSueldo.dias_semana, activo: formSueldo.activo, vigente_desde: formSueldo.vigente_desde || hoy, creado_en: '9999' }
                    const filas = formSueldo.id ? [...datos.sueldos, borrador] : [borrador]
                    const mes = sueldoPrevisto({ id: borrador.personal_id }, filas, formSueldo.id ? datos.excepciones : [], inicioMes(hoy), finMes(hoy))
                    return `Este mes, con el cambio desde ${fechaCorta(borrador.vigente_desde)}: ${mes.diasPagados} días · ${quetzales(mes.total)}`
                  })()}</span>}
              </fieldset>}
              <Campo etiqueta="Vigente desde" ayuda="Desde este día se aplica el nuevo sueldo.">
                <SelectorFecha value={formSueldo.vigente_desde} onChange={fecha => setFormSueldo({ ...formSueldo, vigente_desde: fecha })} etiqueta="Vigente desde" /></Campo>
              <Interruptor titulo="Trabajador activo" ayuda="Inactivo deja de sumar sueldo desde la fecha de vigencia." activo={formSueldo.activo} alCambiar={activo => setFormSueldo({ ...formSueldo, activo })} />
              <Campo etiqueta="Nota (opcional)"><input value={formSueldo.nota} onChange={e => setFormSueldo({ ...formSueldo, nota: e.target.value })} maxLength={300} /></Campo>
            </div>
            {formSueldo.id && datos.pagos.some(p => !p.anulado_en && p.personal_id === formSueldo.id && p.fecha_pago >= formSueldo.vigente_desde) &&
              <p className="fin-aviso">Hay pagos registrados después de esa fecha. Se conservan tal como se registraron.</p>}
            {errorForm && <p className="campo-error" role="alert">{errorForm}</p>}
            <div className="modal-actions">
              <button type="button" className="modal-cancel-button" onClick={cerrarFormularios}>Cancelar</button>
              <button type="submit" className="modal-primary-button" disabled={guardando}><Check size={15} /> {guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </form>
        </Ventana>
      )}

      {formExcepciones && (
        <Ventana titulo={`Días especiales · ${formExcepciones.persona.nombre}`} descripcion="Registra días que no se trabajaron (Q0) o que se pagaron con otro monto, incluso fuera de lunes a sábado." alCerrar={cerrarFormularios}>
          <form onSubmit={guardarExcepcion} noValidate>
            <div className="form-grid">
              <Campo etiqueta="Fecha"><SelectorFecha value={formExcepciones.fecha} onChange={fecha => setFormExcepciones({ ...formExcepciones, fecha })} etiqueta="Fecha" /></Campo>
              <Campo etiqueta="Pago de ese día" ayuda="Escribe 0 si no trabajó."><CampoMonto valor={formExcepciones.monto} alCambiar={valor => setFormExcepciones({ ...formExcepciones, monto: valor })} /></Campo>
              <Campo etiqueta="Nota (opcional)"><input value={formExcepciones.nota} onChange={e => setFormExcepciones({ ...formExcepciones, nota: e.target.value })} maxLength={300} /></Campo>
            </div>
            {errorForm && <p className="campo-error" role="alert">{errorForm}</p>}
            <div className="modal-actions"><button type="submit" className="modal-primary-button" disabled={guardando}><Plus size={15} /> Guardar día</button></div>
          </form>
          <ul className="fin-lista">
            {datos.excepciones.filter(e => e.personal_id === formExcepciones.persona.id).sort((a, b) => b.fecha.localeCompare(a.fecha)).map(e => (
              <li key={e.id}><div><strong>{fechaLarga(e.fecha)}</strong><span>{e.nota || (Number(e.monto) === 0 ? 'No trabajó' : 'Pago distinto')}</span></div>
                <b>{quetzales(e.monto)}</b><button type="button" className="boton-enlace" onClick={() => quitarExcepcion(e)}>Quitar</button></li>
            ))}
          </ul>
        </Ventana>
      )}

      {formGasto && (
        <Ventana titulo={formGasto.id ? 'Editar gasto' : 'Agregar gasto'} descripcion="Los cambios aplican a los próximos cálculos. Los pagos ya registrados no cambian." alCerrar={cerrarFormularios}>
          <form onSubmit={guardarGasto} noValidate>
            <div className="form-grid">
              <Campo etiqueta="Nombre"><input value={formGasto.nombre} onChange={e => setFormGasto({ ...formGasto, nombre: e.target.value })} maxLength={80} autoComplete="off" /></Campo>
              <Campo etiqueta="Tipo"><SelectorOpcion value={formGasto.categoria} options={[{ value: 'fijo', label: 'Gasto fijo' }, { value: 'credito', label: 'Crédito o préstamo' }]} onChange={valor => setFormGasto({ ...formGasto, categoria: valor })} /></Campo>
              <Campo etiqueta="Monto"><CampoMonto valor={formGasto.monto} alCambiar={valor => setFormGasto({ ...formGasto, monto: valor })} placeholder="0.00" /></Campo>
              <Campo etiqueta="Frecuencia"><SelectorOpcion value={formGasto.frecuencia} options={Object.entries(FRECUENCIAS).map(([value, label]) => ({ value, label }))} onChange={valor => setFormGasto({ ...formGasto, frecuencia: valor })} /></Campo>
              <Campo etiqueta="Día de vencimiento" ayuda={formGasto.frecuencia === 'quincenal' ? 'Quincenal vence el 15 y el último día de cada mes.' : formGasto.frecuencia === 'semanal' ? 'Semanal vence cada 7 días desde el inicio.' : 'Si el mes tiene menos días, vence el último día.'}>
                <input inputMode="numeric" value={formGasto.dia_vencimiento} onChange={e => setFormGasto({ ...formGasto, dia_vencimiento: e.target.value.replace(/\D/g, '').slice(0, 2) })} placeholder="Ej. 10" disabled={['quincenal', 'semanal'].includes(formGasto.frecuencia)} /></Campo>
              <Campo etiqueta="Desde" ayuda="Primer mes o fecha en que aplica."><SelectorFecha value={formGasto.inicio} onChange={fecha => setFormGasto({ ...formGasto, inicio: fecha })} etiqueta="Desde" /></Campo>
              <Interruptor titulo="Gasto activo" ayuda="Desactívalo cuando ya no corresponda; su historial se conserva." activo={formGasto.activo} alCambiar={activo => setFormGasto({ ...formGasto, activo })} />
              <Campo etiqueta="Nota (opcional)"><input value={formGasto.nota} onChange={e => setFormGasto({ ...formGasto, nota: e.target.value })} maxLength={300} /></Campo>
            </div>
            {errorForm && <p className="campo-error" role="alert">{errorForm}</p>}
            <div className="modal-actions">
              <button type="button" className="modal-cancel-button" onClick={cerrarFormularios}>Cancelar</button>
              <button type="submit" className="modal-primary-button" disabled={guardando}><Check size={15} /> {guardando ? 'Guardando…' : 'Guardar'}</button>
            </div>
          </form>
        </Ventana>
      )}

      {formPago && (
        <Ventana titulo={`Registrar pago · ${formPago.titulo}`} descripcion="Registra solo dinero que ya salió. Una vez guardado no se edita; si hay un error, se anula." alCerrar={cerrarFormularios}>
          <form onSubmit={guardarPago} noValidate>
            <div className="form-grid">
              <Campo etiqueta="Monto pagado"><CampoMonto valor={formPago.monto} alCambiar={valor => setFormPago({ ...formPago, monto: valor })} placeholder="0.00" /></Campo>
              <Campo etiqueta="Fecha del pago"><SelectorFecha value={formPago.fecha_pago} onChange={fecha => setFormPago({ ...formPago, fecha_pago: fecha })} fechaMaxima={hoy} etiqueta="Fecha del pago" /></Campo>
              <Campo etiqueta={formPago.tipo === 'otro' ? 'En qué se gastó' : 'Concepto'}><input value={formPago.concepto} onChange={e => setFormPago({ ...formPago, concepto: e.target.value })} maxLength={120} placeholder={formPago.tipo === 'otro' ? 'Ej. Reparación de máquina' : ''} /></Campo>
              {formPago.tipo === 'sueldo' && <Campo etiqueta="Mes que se paga"><SelectorFecha value={formPago.periodo} onChange={fecha => setFormPago({ ...formPago, periodo: inicioMes(fecha) })} etiqueta="Mes que se paga" /></Campo>}
              <Campo etiqueta="Método"><SelectorOpcion value={formPago.metodo} options={METODOS} onChange={valor => setFormPago({ ...formPago, metodo: valor })} /></Campo>
              <Campo etiqueta="De dónde salió el dinero" ayuda={formPago.origen === 'caja' ? 'La caja no registra salidas: este pago se cuenta una sola vez aquí.' : ''}>
                <SelectorOpcion value={formPago.origen} options={Object.entries(ORIGENES).map(([value, label]) => ({ value, label }))} onChange={valor => setFormPago({ ...formPago, origen: valor })} /></Campo>
              {formPago.credito && <fieldset className="fin-desglose">
                <legend>Desglose del crédito (opcional)</legend>
                <p className="campo-ayuda">Separa capital, intereses y comisiones para calcular la ganancia operativa. El pago completo siempre reduce el saldo disponible.</p>
                <div>
                  <Campo etiqueta="Capital"><CampoMonto valor={formPago.capital} alCambiar={valor => setFormPago({ ...formPago, capital: valor })} placeholder="0.00" /></Campo>
                  <Campo etiqueta="Intereses"><CampoMonto valor={formPago.intereses} alCambiar={valor => setFormPago({ ...formPago, intereses: valor })} placeholder="0.00" /></Campo>
                  <Campo etiqueta="Comisiones"><CampoMonto valor={formPago.comisiones} alCambiar={valor => setFormPago({ ...formPago, comisiones: valor })} placeholder="0.00" /></Campo>
                </div>
              </fieldset>}
              <Campo etiqueta="Nota (opcional)"><input value={formPago.nota} onChange={e => setFormPago({ ...formPago, nota: e.target.value })} maxLength={300} /></Campo>
            </div>
            {errorForm && <p className="campo-error" role="alert">{errorForm}</p>}
            <div className="modal-actions">
              <button type="button" className="modal-cancel-button" onClick={cerrarFormularios}>Cancelar</button>
              <button type="submit" className="modal-primary-button" disabled={guardando}><Check size={15} /> {guardando ? 'Guardando…' : 'Registrar pago'}</button>
            </div>
          </form>
        </Ventana>
      )}

      {formAnular && (
        <Ventana titulo="Anular pago" descripcion={`${conceptoPago(formAnular.pago)} · ${quetzales(formAnular.pago.monto)} del ${fechaLarga(formAnular.pago.fecha_pago)}. El pago queda en el historial como anulado.`} alCerrar={cerrarFormularios}>
          <form onSubmit={anularPago} noValidate>
            <Campo etiqueta="Motivo"><input value={formAnular.motivo} onChange={e => setFormAnular({ ...formAnular, motivo: e.target.value })} maxLength={300} placeholder="Ej. Monto equivocado" /></Campo>
            {errorForm && <p className="campo-error" role="alert">{errorForm}</p>}
            <div className="modal-actions">
              <button type="button" className="modal-cancel-button" onClick={cerrarFormularios}>Cancelar</button>
              <button type="submit" className="modal-delete-button" disabled={guardando}><Ban size={15} /> Anular pago</button>
            </div>
          </form>
        </Ventana>
      )}

      {historial && (
        <Ventana titulo={historial.titulo} alCerrar={() => setHistorial(null)} ancho>
          {historial.extra.length > 0 && (
            <ul className="fin-lista">
              {historial.extra.map(fila => fila.vigente_desde
                ? <li key={fila.id}><div><strong>Desde el {fechaLarga(fila.vigente_desde)}</strong><span>{fila.nota || `Registrado el ${fechaLarga(fechaGuatemala(new Date(fila.creado_en)))}`}</span></div>
                  <b>{describirTarifa(fila)}</b>{fila.por_confirmar && <span className="fin-estado-pill pendiente">Por confirmar</span>}</li>
                : <li key={fila.id} className={fila.anulado_en ? 'anulado' : ''}><div><strong>{fechaLarga(fila.fecha_pago)}</strong><span>{fila.concepto}{fila.anulado_en ? ` · anulado: ${fila.anulado_motivo}` : ''}</span></div>
                  <b>{quetzales(fila.monto)}</b></li>)}
            </ul>
          )}
          <h3 className="fin-subtitulo">Cambios registrados</h3>
          {historial.filas == null ? <p role="status">Cargando…</p>
            : historial.error ? <p className="campo-error" role="alert">No se pudo cargar el historial.</p>
              : historial.filas.length === 0 ? <p className="campo-ayuda">Sin cambios registrados.</p>
                : <ul className="fin-lista">{historial.filas.map(cambio => (
                  <li key={cambio.id}><div><strong>{{ insert: 'Creado', update: 'Modificado', delete: 'Eliminado' }[cambio.accion] || cambio.accion} · {{ finanzas_personal: 'trabajador', finanzas_sueldos: 'sueldo', finanzas_gastos: 'gasto', finanzas_pagos: 'pago', finanzas_dias_excepcion: 'día especial' }[cambio.tabla] || cambio.tabla}</strong>
                    <span>{new Date(cambio.en).toLocaleString('es-GT', { timeZone: 'America/Guatemala', dateStyle: 'medium', timeStyle: 'short' })}</span></div>
                    <span className="fin-cambio">{describirCambio(cambio)}</span></li>
                ))}</ul>}
        </Ventana>
      )}
    </div>
  )
}

const CAMPOS = { nombre: 'nombre', monto: 'monto', frecuencia: 'frecuencia', dia_vencimiento: 'día de vencimiento', activo: 'estado', categoria: 'tipo', inicio: 'inicio', perfil_id: 'cuenta vinculada', anulado_en: 'anulación', tipo_pago: 'tipo de pago', vigente_desde: 'vigencia' }
function describirCambio(cambio) {
  if (cambio.accion !== 'update') {
    const d = cambio.despues || cambio.antes || {}
    return [d.nombre, d.concepto, d.monto != null ? quetzales(d.monto) : null].filter(Boolean).join(' · ')
  }
  const cambios = Object.keys(CAMPOS).filter(c => JSON.stringify(cambio.antes?.[c]) !== JSON.stringify(cambio.despues?.[c]))
  return cambios.map(c => {
    const valor = v => v == null ? '—' : c === 'monto' ? quetzales(v) : c === 'activo' ? (v ? 'activo' : 'inactivo') : c === 'anulado_en' ? 'anulado' : String(v)
    return `${CAMPOS[c]}: ${valor(cambio.antes?.[c])} → ${valor(cambio.despues?.[c])}`
  }).join(' · ') || 'Sin cambios visibles'
}

function TablaMovimientos({ filas, acciones = false, alAnular }) {
  if (!filas.length) return <p className="fin-vacio">Sin registros en este período.</p>
  return (
    <div className="fin-tabla-contenedor">
      <table className="fin-tabla">
        <thead><tr><th>Fecha</th><th>Concepto</th><th>Estado</th><th className="num">Monto</th>{acciones && <th><span className="sr-only">Acciones</span></th>}</tr></thead>
        <tbody>
          {filas.map(fila => (
            <tr key={fila.id} className={fila.anulado ? 'anulado' : ''}>
              <td data-etiqueta="Fecha">{fila.fecha ? fechaCorta(fila.fecha) : '—'}</td>
              <td data-etiqueta="Concepto"><strong>{fila.concepto}</strong>{fila.sub && <span>{fila.sub}</span>}{fila.nota && <span>{fila.nota}</span>}</td>
              <td data-etiqueta="Estado"><span className={`fin-estado-pill ${{ Recibido: 'pagado', Pagado: 'pagado', 'Al día': 'pagado', Pendiente: 'pendiente', 'Por confirmar': 'pendiente', Vencido: 'vencido', Anulado: 'neutro' }[fila.estado] || 'neutro'}`}>{fila.estado}</span></td>
              <td data-etiqueta="Monto" className={`num ${fila.monto < 0 ? 'egreso' : 'ingreso'}`}>{fila.monto < 0 ? '−' : '+'}{quetzales(Math.abs(fila.monto))}</td>
              {acciones && <td className="fin-tabla-accion">{!fila.anulado && <button type="button" className="boton-enlace" onClick={() => alAnular(fila.pago)}>Anular</button>}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
