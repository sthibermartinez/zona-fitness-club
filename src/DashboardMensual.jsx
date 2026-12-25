// Dashboard del reporte mensual: recibe los valores ya calculados en App.jsx
// (no consulta Supabase) y los muestra con gráficas interactivas o en tablas.
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, BarChart3, CalendarDays, Info, Minus, Receipt, RefreshCw, Table2,
  TrendingDown, TrendingUp, Trophy, UserPlus, Users, Wallet
} from 'lucide-react'
import './DashboardMensual.css'

const DIAS_CORTOS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const ORDEN_METODOS = ['Efectivo', 'Transferencia', 'Tarjeta']

const fmtQ = valor => `Q${Number(valor || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const fmtNum = valor => Number(valor || 0).toLocaleString('es-GT', { maximumFractionDigits: 1 })
const fmtPct = valor => `${Number(valor || 0).toLocaleString('es-GT', { maximumFractionDigits: 1 })}%`
function sumaAcumulada(valores) {
  const resultado = []
  let suma = 0
  for (const valor of valores) {
    suma += valor
    resultado.push(suma)
  }
  return resultado
}

function fmtQCorto(valor) {
  const absoluto = Math.abs(valor)
  if (absoluto >= 1000) return `Q${(valor / 1000).toLocaleString('es-GT', { maximumFractionDigits: absoluto >= 10000 ? 0 : 1 })}k`
  return `Q${Math.round(valor)}`
}

function partesFecha(fecha) {
  const [anio, mes, dia] = fecha.split('-').map(Number)
  return { anio, mes, dia, semana: (new Date(anio, mes - 1, dia).getDay() + 6) % 7 }
}
function fechaCorta(fecha) {
  const { mes, dia, semana } = partesFecha(fecha)
  return `${DIAS_CORTOS[semana]} ${dia} ${MESES_CORTOS[mes - 1]}`
}

function escala(maximo, divisiones = 4) {
  if (!(maximo > 0)) return { tope: 1, marcas: [0] }
  const bruto = maximo / divisiones
  const magnitud = 10 ** Math.floor(Math.log10(bruto))
  const paso = [1, 2, 2.5, 5, 10].map(f => f * magnitud).find(p => p >= bruto)
  const tope = paso * Math.ceil(maximo / paso)
  const marcas = []
  for (let valor = 0; valor <= tope + paso / 2; valor += paso) marcas.push(valor)
  return { tope, marcas }
}

function barraPath(x, y, ancho, alto, radio = 4) {
  if (alto <= 0 || ancho <= 0) return ''
  const r = Math.min(radio, ancho / 2, alto)
  return `M${x},${y + alto}V${y + r}Q${x},${y} ${x + r},${y}H${x + ancho - r}Q${x + ancho},${y} ${x + ancho},${y + r}V${y + alto}Z`
}

function useAncho() {
  const ref = useRef(null)
  const [ancho, setAncho] = useState(0)
  useEffect(() => {
    if (!ref.current) return undefined
    const observador = new ResizeObserver(([entrada]) => setAncho(Math.floor(entrada.contentRect.width)))
    observador.observe(ref.current)
    return () => observador.disconnect()
  }, [])
  return [ref, ancho]
}

function Segmentado({ opciones, valor, onCambio, etiqueta }) {
  return (
    <div className="dm-seg" role="group" aria-label={etiqueta}>
      {opciones.map(([clave, texto, Icono]) => (
        <button key={clave} type="button" aria-pressed={valor === clave}
          className={valor === clave ? 'activo' : ''} onClick={() => onCambio(clave)}>
          {Icono && <Icono size={15} aria-hidden="true" />}{texto}
        </button>
      ))}
    </div>
  )
}

function Cambio({ actual, anterior, contra, invertido = false }) {
  if (!(anterior > 0)) return <span className="dm-cambio neutro"><Minus size={13} aria-hidden="true" />Sin datos de {contra}</span>
  const pct = ((actual - anterior) / anterior) * 100
  const sube = pct > 0.05
  const baja = pct < -0.05
  const bueno = invertido ? baja : sube
  const clase = !sube && !baja ? 'neutro' : bueno ? 'ok' : 'error'
  const Icono = sube ? TrendingUp : baja ? TrendingDown : Minus
  return (
    <span className={`dm-cambio ${clase}`}>
      <Icono size={13} aria-hidden="true" />
      {sube ? '+' : ''}{fmtPct(pct)} vs {contra}
    </span>
  )
}

function Mini({ valores }) {
  if (valores.length < 2) return null
  const maximo = Math.max(...valores, 1)
  const puntos = valores.map((valor, i) => `${(i / (valores.length - 1)) * 100},${30 - (valor / maximo) * 28}`).join(' ')
  return (
    <svg className="dm-mini" viewBox="0 0 100 32" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={`0,32 ${puntos} 100,32`} className="dm-mini-area" />
      <polyline points={puntos} className="dm-mini-linea" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

function Kpi({ icono: Icono, etiqueta, valor, children, mini, destacado }) {
  return (
    <article className={`dm-kpi ${destacado ? 'destacado' : ''}`}>
      <span className="dm-kpi-etiqueta"><Icono size={15} aria-hidden="true" />{etiqueta}</span>
      <strong className="dm-kpi-valor">{valor}</strong>
      <span className="dm-kpi-sub">{children}</span>
      {mini && <Mini valores={mini} />}
    </article>
  )
}

function Leyenda({ items }) {
  return (
    <ul className="dm-leyenda">
      {items.map(item => (
        <li key={item.nombre}>
          <span className={`dm-muestra ${item.punteado ? 'punteada' : ''}`} style={{ background: item.punteado ? undefined : item.color, borderColor: item.color }} />
          {item.nombre}
        </li>
      ))}
    </ul>
  )
}

// ---------- Ingresos por día (barras apiladas o acumulado) ----------
function GraficaDiaria({ dias, acumuladoAnterior, hastaDia, nombreMesAnterior }) {
  const [ref, ancho] = useAncho()
  const [modo, setModo] = useState('barras')
  const [serie, setSerie] = useState('total')
  const [activo, setActivo] = useState(null)
  const [fijo, setFijo] = useState(false)

  const alto = ancho < 480 ? 220 : 280
  const margen = { arriba: 22, derecha: 10, abajo: 26, izquierda: ancho < 480 ? 40 : 48 }
  const anchoPlot = Math.max(0, ancho - margen.izquierda - margen.derecha)
  const altoPlot = alto - margen.arriba - margen.abajo
  const n = dias.length
  const banda = n ? anchoPlot / n : 0

  const acumulado = useMemo(() => {
    return sumaAcumulada(dias.map(d => d.ingresos))
  }, [dias])

  const valorBarra = d => serie === 'membresias' ? Math.max(0, d.ingresosMembresias)
    : serie === 'ventas' ? Math.max(0, d.ingresosVentas)
      : Math.max(0, d.ingresosMembresias) + Math.max(0, d.ingresosVentas)
  const maximoBarras = Math.max(0, ...dias.map(valorBarra))
  const limite = Math.max(0, Math.min(hastaDia, n))
  const maximoAcum = Math.max(0, acumulado[limite - 1] || 0, ...acumuladoAnterior.slice(0, n))
  const { tope, marcas } = escala(modo === 'barras' ? maximoBarras : maximoAcum)
  const y = valor => margen.arriba + altoPlot - (valor / tope) * altoPlot
  const xCentro = i => margen.izquierda + banda * i + banda / 2
  const anchoBarra = Math.max(1.5, banda - Math.max(2, banda * 0.28))
  const mejor = dias.reduce((m, d, i) => (valorBarra(d) > (m < 0 ? 0 : valorBarra(dias[m])) ? i : m), -1)
  const cadaEtiqueta = Math.max(1, Math.ceil(n / Math.max(1, anchoPlot / 30)))

  const elegirDesdePuntero = evento => {
    const caja = evento.currentTarget.getBoundingClientRect()
    const x = evento.clientX - caja.left - margen.izquierda
    const indice = Math.floor(x / banda)
    return indice >= 0 && indice < n ? indice : null
  }
  const alMover = evento => { if (!fijo) setActivo(elegirDesdePuntero(evento)) }
  const alTocar = evento => {
    const indice = elegirDesdePuntero(evento)
    if (indice === null) return
    if (fijo && indice === activo) { setFijo(false); setActivo(null) } else { setFijo(true); setActivo(indice) }
  }
  const alTeclado = evento => {
    if (evento.key === 'ArrowRight' || evento.key === 'ArrowLeft') {
      evento.preventDefault()
      const paso = evento.key === 'ArrowRight' ? 1 : -1
      setFijo(true)
      setActivo(actual => Math.min(n - 1, Math.max(0, (actual ?? (paso > 0 ? -1 : n)) + paso)))
    } else if (evento.key === 'Escape') { setFijo(false); setActivo(null) }
  }

  const lineaActual = acumulado.slice(0, limite).map((v, i) => `${xCentro(i)},${y(v)}`).join(' ')
  const lineaAnterior = acumuladoAnterior.slice(0, n).map((v, i) => `${xCentro(i)},${y(v)}`).join(' ')
  const dia = activo !== null ? dias[activo] : null
  const xActivo = activo !== null ? xCentro(activo) : 0
  const tooltipIzquierda = xActivo < ancho / 2

  return (
    <section className="dm-panel dm-ancho-completo" aria-labelledby="dm-titulo-diario">
      <header className="dm-panel-cabecera">
        <div>
          <h3 id="dm-titulo-diario">Ingresos por día</h3>
          <p>{modo === 'barras' ? 'Toca o pasa el cursor sobre un día para ver el detalle.' : `Ingreso acumulado frente a ${nombreMesAnterior}.`}</p>
        </div>
        <div className="dm-controles">
          <Segmentado etiqueta="Tipo de gráfica" valor={modo} onCambio={setModo}
            opciones={[['barras', 'Barras'], ['acumulado', 'Acumulado']]} />
          {modo === 'barras' && (
            <Segmentado etiqueta="Serie" valor={serie} onCambio={setSerie}
              opciones={[['total', 'Total'], ['membresias', 'Membresías'], ['ventas', 'Ventas']]} />
          )}
        </div>
      </header>
      {modo === 'barras'
        ? <Leyenda items={[
          ...(serie !== 'ventas' ? [{ nombre: 'Membresías', color: 'var(--dm-s1)' }] : []),
          ...(serie !== 'membresias' ? [{ nombre: 'Ventas de caja', color: 'var(--dm-s2)' }] : [])
        ]} />
        : <Leyenda items={[{ nombre: 'Este mes', color: 'var(--dm-s1)' }, { nombre: nombreMesAnterior, color: 'var(--dm-gris-linea)', punteado: true }]} />}
      <div className="dm-grafica" ref={ref}>
        {ancho > 0 && (
          <svg width={ancho} height={alto} role="img" tabIndex={0}
            aria-label="Ingresos por día del mes. Usa las flechas para recorrer los días."
            onPointerMove={alMover} onPointerLeave={() => { if (!fijo) setActivo(null) }}
            onClick={alTocar} onKeyDown={alTeclado} onBlur={() => { setFijo(false); setActivo(null) }}>
            {marcas.map(valor => (
              <g key={valor}>
                <line x1={margen.izquierda} x2={ancho - margen.derecha} y1={y(valor)} y2={y(valor)} className={valor === 0 ? 'dm-eje' : 'dm-guia'} />
                <text x={margen.izquierda - 6} y={y(valor)} dy="0.32em" textAnchor="end" className="dm-texto-eje">{fmtQCorto(valor)}</text>
              </g>
            ))}
            {dias.map((d, i) => (i % cadaEtiqueta === 0 || i === n - 1) && (i === n - 1 ? (n - 1) % cadaEtiqueta >= cadaEtiqueta / 2 || cadaEtiqueta === 1 : true) && (
              <text key={d.dia} x={xCentro(i)} y={alto - 8} textAnchor="middle" className="dm-texto-eje">{d.dia}</text>
            ))}
            {activo !== null && modo === 'barras' && (
              <rect x={margen.izquierda + banda * activo} y={margen.arriba} width={banda} height={altoPlot} className="dm-banda-activa" />
            )}
            {modo === 'barras' ? dias.map((d, i) => {
              const x = xCentro(i) - anchoBarra / 2
              const base = margen.arriba + altoPlot
              const memb = serie === 'ventas' ? 0 : Math.max(0, d.ingresosMembresias)
              const vent = serie === 'membresias' ? 0 : Math.max(0, d.ingresosVentas)
              const altoMemb = (memb / tope) * altoPlot
              const altoVent = (vent / tope) * altoPlot
              const hueco = altoMemb > 0 && altoVent > 0 ? 2 : 0
              const atenuado = activo !== null && activo !== i
              return (
                <g key={d.dia} className={atenuado ? 'dm-atenuado' : ''}>
                  {altoMemb > 0 && (altoVent > 0
                    ? <rect x={x} y={base - altoMemb} width={anchoBarra} height={altoMemb} style={{ fill: 'var(--dm-s1)' }} />
                    : <path d={barraPath(x, base - altoMemb, anchoBarra, altoMemb)} style={{ fill: 'var(--dm-s1)' }} />)}
                  {altoVent > 0 && (
                    <path d={barraPath(x, base - altoMemb - hueco - Math.max(0, altoVent - hueco), anchoBarra, Math.max(0, altoVent - hueco))} style={{ fill: 'var(--dm-s2)' }} />
                  )}
                </g>
              )
            }) : (
              <>
                <polyline points={lineaAnterior} className="dm-linea-anterior" />
                <polyline points={lineaActual} className="dm-linea-actual" />
                {limite > 0 && <circle cx={xCentro(limite - 1)} cy={y(acumulado[limite - 1])} r={4} className="dm-punto-final" />}
              </>
            )}
            {modo === 'barras' && mejor >= 0 && activo === null && (
              <text x={xCentro(mejor)} y={y(valorBarra(dias[mejor])) - 6} textAnchor="middle" className="dm-texto-dato">
                {fmtQCorto(valorBarra(dias[mejor]))}
              </text>
            )}
            {modo === 'acumulado' && limite > 0 && activo === null && (
              <text x={Math.min(xCentro(limite - 1), ancho - margen.derecha - 4)} y={y(acumulado[limite - 1]) - 10}
                textAnchor={xCentro(limite - 1) > ancho - 60 ? 'end' : 'middle'} className="dm-texto-dato">
                {fmtQCorto(acumulado[limite - 1])}
              </text>
            )}
            {activo !== null && modo === 'acumulado' && (
              <g>
                <line x1={xActivo} x2={xActivo} y1={margen.arriba} y2={margen.arriba + altoPlot} className="dm-cruz" />
                {activo < acumuladoAnterior.length && <circle cx={xActivo} cy={y(acumuladoAnterior[activo])} r={4} className="dm-punto-anterior" />}
                {activo < limite && <circle cx={xActivo} cy={y(acumulado[activo])} r={4.5} className="dm-punto-final" />}
              </g>
            )}
          </svg>
        )}
        {dia && (
          <div className="dm-tooltip" role="status"
            style={tooltipIzquierda ? { left: xActivo + 14 } : { right: ancho - xActivo + 14 }}>
            <strong>{fechaCorta(dia.fecha)}</strong>
            {modo === 'barras' ? (
              <>
                <span><i style={{ background: 'var(--dm-s1)' }} />Membresías<b>{fmtQ(dia.ingresosMembresias)}</b></span>
                <span><i style={{ background: 'var(--dm-s2)' }} />Ventas<b>{fmtQ(dia.ingresosVentas)}</b></span>
                <span className="dm-tooltip-total">Total<b>{fmtQ(dia.ingresos)}</b></span>
                <span className="dm-tooltip-nota">{dia.cantidad} {dia.cantidad === 1 ? 'cobro' : 'cobros'}</span>
              </>
            ) : (
              <>
                <span><i style={{ background: 'var(--dm-s1)' }} />Este mes<b>{activo < limite ? fmtQ(acumulado[activo]) : '—'}</b></span>
                <span><i className="punteada" />{nombreMesAnterior}<b>{activo < acumuladoAnterior.length ? fmtQ(acumuladoAnterior[activo]) : '—'}</b></span>
              </>
            )}
          </div>
        )}
      </div>
    </section>
  )
}

// ---------- Métodos de pago (dona) ----------
function sectorPath(cx, cy, r0, r1, a0, a1) {
  const fin = a1 - a0 >= Math.PI * 2 - 0.0001 ? a0 + Math.PI * 2 - 0.0001 : a1
  const grande = fin - a0 > Math.PI ? 1 : 0
  const p = (r, a) => `${cx + r * Math.sin(a)},${cy - r * Math.cos(a)}`
  return `M${p(r1, a0)}A${r1},${r1} 0 ${grande} 1 ${p(r1, fin)}L${p(r0, fin)}A${r0},${r0} 0 ${grande} 0 ${p(r0, a0)}Z`
}

function colorMetodo(nombre, otros) {
  if (nombre === 'Sin especificar') return 'var(--dm-gris)'
  const fijo = ORDEN_METODOS.indexOf(nombre)
  if (fijo >= 0) return `var(--dm-s${fijo + 1})`
  return `var(--dm-s${Math.min(8, 4 + otros.indexOf(nombre))})`
}

function DonaMetodos({ metodos }) {
  const [medida, setMedida] = useState('ingresos')
  const [activo, setActivo] = useState(null)
  const ordenados = useMemo(() => {
    const rango = nombre => nombre === 'Sin especificar' ? 99 : ORDEN_METODOS.includes(nombre) ? ORDEN_METODOS.indexOf(nombre) : 10
    return [...metodos].sort((a, b) => rango(a.nombre) - rango(b.nombre) || b.ingresos - a.ingresos)
  }, [metodos])
  const otros = ordenados.filter(m => m.nombre !== 'Sin especificar' && !ORDEN_METODOS.includes(m.nombre)).map(m => m.nombre)
  const total = ordenados.reduce((s, m) => s + m[medida], 0)
  const formato = medida === 'ingresos' ? fmtQ : v => `${fmtNum(v)} ${v === 1 ? 'cobro' : 'cobros'}`
  const fracciones = ordenados.map(m => total > 0 ? m[medida] / total : 0)
  const inicios = sumaAcumulada(fracciones).map((fin, i) => fin - fracciones[i])
  const sectores = ordenados.map((m, i) => ({
    ...m, a0: inicios[i] * Math.PI * 2, a1: (inicios[i] + fracciones[i]) * Math.PI * 2, fraccion: fracciones[i], color: colorMetodo(m.nombre, otros),
  })).filter(s => s.fraccion > 0)
  const enfocado = sectores.find(s => s.nombre === activo)

  return (
    <section className="dm-panel" aria-labelledby="dm-titulo-metodos">
      <header className="dm-panel-cabecera">
        <div><h3 id="dm-titulo-metodos">Métodos de pago</h3><p>Cómo pagan los clientes.</p></div>
        <Segmentado etiqueta="Medida" valor={medida} onCambio={setMedida} opciones={[['ingresos', 'Importe'], ['cantidad', 'Cobros']]} />
      </header>
      {total > 0 ? (
        <div className="dm-dona">
          <svg viewBox="0 0 180 180" role="img" aria-label="Distribución por método de pago">
            {sectores.map(s => (
              <path key={s.nombre} d={sectorPath(90, 90, activo === s.nombre ? 54 : 56, activo === s.nombre ? 88 : 84, s.a0, s.a1)}
                style={{ fill: s.color }} className={`dm-sector ${activo && activo !== s.nombre ? 'dm-atenuado' : ''}`}
                onPointerEnter={() => setActivo(s.nombre)} onPointerLeave={() => setActivo(null)}
                onClick={() => setActivo(a => (a === s.nombre ? null : s.nombre))} />
            ))}
            <text x="90" y="82" textAnchor="middle" className="dm-dona-etiqueta">{enfocado ? enfocado.nombre : 'Total'}</text>
            <text x="90" y="102" textAnchor="middle" className="dm-dona-valor">
              {medida === 'ingresos' ? fmtQCorto(enfocado ? enfocado.ingresos : total) : fmtNum(enfocado ? enfocado.cantidad : total)}
            </text>
            {enfocado && <text x="90" y="119" textAnchor="middle" className="dm-dona-etiqueta">{fmtPct(enfocado.fraccion * 100)}</text>}
          </svg>
          <ul className="dm-lista-metodos">
            {sectores.map(s => (
              <li key={s.nombre}>
                <button type="button" className={activo === s.nombre ? 'activo' : ''}
                  onPointerEnter={() => setActivo(s.nombre)} onPointerLeave={() => setActivo(null)}
                  onFocus={() => setActivo(s.nombre)} onBlur={() => setActivo(null)}>
                  <span className="dm-muestra" style={{ background: s.color }} />
                  <span className="dm-lista-nombre">{s.nombre}</span>
                  <span className="dm-lista-valor">{formato(s[medida])}<small>{fmtPct(s.fraccion * 100)}</small></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : <p className="dm-vacio">Sin cobros registrados este mes.</p>}
    </section>
  )
}

// ---------- Composición (barra dividida) ----------
function BarraDividida({ titulo, partes, formato, nota }) {
  const total = partes.reduce((s, p) => s + Math.max(0, p.valor), 0)
  return (
    <div className="dm-dividida">
      <div className="dm-dividida-titulo"><span>{titulo}</span><b>{formato(total)}</b></div>
      <div className="dm-dividida-barra" role="img"
        aria-label={partes.map(p => `${p.nombre}: ${formato(p.valor)}`).join(', ')}>
        {total > 0 ? partes.filter(p => p.valor > 0).map(p => (
          <span key={p.nombre} style={{ flexGrow: p.valor, background: p.color }} title={`${p.nombre}: ${formato(p.valor)}`} />
        )) : <span className="vacia" />}
      </div>
      <ul className="dm-dividida-partes">
        {partes.map(p => (
          <li key={p.nombre}>
            <span className="dm-muestra" style={{ background: p.color }} />
            <span>{p.nombre}</span>
            <b>{formato(p.valor)}</b>
            <small>{total > 0 ? fmtPct((Math.max(0, p.valor) / total) * 100) : '—'}</small>
          </li>
        ))}
      </ul>
      {nota && <p className="dm-dividida-nota">{nota}</p>}
    </div>
  )
}

// ---------- Barras horizontales reutilizables ----------
function BarrasHorizontales({ filas, formato, color, destacarMayor = true, alSeleccionar, seleccionada }) {
  const maximo = Math.max(0, ...filas.map(f => f.valor))
  return (
    <ul className="dm-hbarras">
      {filas.map(f => {
        const mayor = destacarMayor && f.valor === maximo && maximo > 0
        return (
          <li key={f.clave} className={seleccionada && seleccionada !== f.clave ? 'dm-atenuado' : ''}
            onPointerEnter={alSeleccionar ? () => alSeleccionar(f.clave) : undefined}
            onPointerLeave={alSeleccionar ? () => alSeleccionar(null) : undefined}>
            <span className="dm-hbarras-nombre">{f.nombre}</span>
            <span className="dm-hbarras-pista">
              <span style={{ width: `${maximo > 0 ? Math.max(f.valor > 0 ? 1.5 : 0, (f.valor / maximo) * 100) : 0}%`, background: color, opacity: destacarMayor && !mayor ? 0.55 : 1 }} />
            </span>
            <span className="dm-hbarras-valor">{formato(f.valor)}{f.extra && <small>{f.extra}</small>}</span>
          </li>
        )
      })}
    </ul>
  )
}

// ---------- Semanas ----------
function Semanas({ semanas }) {
  const [activa, setActiva] = useState(null)
  const maximo = Math.max(0, ...semanas.map(s => s.membresias + s.ventas))
  const detalle = semanas.find(s => s.clave === activa)
  return (
    <section className="dm-panel" aria-labelledby="dm-titulo-semanas">
      <header className="dm-panel-cabecera">
        <div><h3 id="dm-titulo-semanas">Ingresos por semana</h3><p>Bloques de 7 días desde el día 1.</p></div>
      </header>
      <Leyenda items={[{ nombre: 'Membresías', color: 'var(--dm-s1)' }, { nombre: 'Ventas de caja', color: 'var(--dm-s2)' }]} />
      <ul className="dm-semanas">
        {semanas.map(s => {
          const total = Math.max(0, s.membresias) + Math.max(0, s.ventas)
          return (
            <li key={s.clave} className={activa && activa !== s.clave ? 'dm-atenuado' : ''}>
              <button type="button" onPointerEnter={() => setActiva(s.clave)} onPointerLeave={() => setActiva(null)}
                onFocus={() => setActiva(s.clave)} onBlur={() => setActiva(null)}
                onClick={() => setActiva(a => (a === s.clave ? null : s.clave))}>
                <span className="dm-hbarras-nombre">{s.etiqueta}</span>
                <span className="dm-hbarras-pista apilada" style={{ '--dm-relleno': `${maximo > 0 ? (total / maximo) * 100 : 0}%` }}>
                  <span className="dm-apilada">
                    {s.membresias > 0 && <span style={{ flexGrow: s.membresias, background: 'var(--dm-s1)' }} />}
                    {s.ventas > 0 && <span style={{ flexGrow: s.ventas, background: 'var(--dm-s2)' }} />}
                  </span>
                </span>
                <span className="dm-hbarras-valor">{fmtQCorto(total)}</span>
              </button>
            </li>
          )
        })}
      </ul>
      <p className="dm-detalle" aria-live="polite">
        {detalle
          ? <>{detalle.etiqueta}: membresías {fmtQ(detalle.membresias)} · ventas {fmtQ(detalle.ventas)} · {detalle.cobros} cobros</>
          : 'Toca una semana para ver su desglose.'}
      </p>
    </section>
  )
}

// ---------- Columnas por día de la semana ----------
function ColumnasSemana({ titulo, subtitulo, valores, formato, formatoCorto, color, id }) {
  const [activa, setActiva] = useState(null)
  const maximo = Math.max(0, ...valores)
  const mejor = maximo > 0 ? valores.indexOf(maximo) : -1
  const mostrada = activa ?? mejor
  return (
    <section className="dm-panel" aria-labelledby={id}>
      <header className="dm-panel-cabecera"><div><h3 id={id}>{titulo}</h3><p>{subtitulo}</p></div></header>
      <div className="dm-columnas" role="list">
        {valores.map((valor, i) => (
          <button key={DIAS_CORTOS[i]} type="button" role="listitem"
            className={`dm-columna ${i === mostrada ? 'activa' : ''}`}
            aria-label={`${DIAS_CORTOS[i]}: ${formato(valor)}`}
            onPointerEnter={() => setActiva(i)} onPointerLeave={() => setActiva(null)}
            onFocus={() => setActiva(i)} onBlur={() => setActiva(null)}>
            <span className="dm-columna-valor">{i === mostrada && valor > 0 ? formatoCorto(valor) : ''}</span>
            <span className="dm-columna-pista">
              <span style={{ height: `${maximo > 0 ? Math.max(valor > 0 ? 3 : 0, (valor / maximo) * 100) : 0}%`, background: color, opacity: i === mostrada ? 1 : 0.5 }} />
            </span>
            <span className="dm-columna-dia">{DIAS_CORTOS[i]}</span>
          </button>
        ))}
      </div>
      <p className="dm-detalle" aria-live="polite">
        {mostrada >= 0 ? <>{DIAS_CORTOS[mostrada]}{mostrada === mejor ? ' (el más alto)' : ''}: {formato(valores[mostrada])}</> : 'Sin datos todavía.'}
      </p>
    </section>
  )
}

// ---------- Mapa de calor de asistencia ----------
function MapaAsistencia({ mesGenerado, diasDelMes, conteos, hoy }) {
  const [activo, setActivo] = useState(null)
  const primerDia = partesFecha(`${mesGenerado}-01`).semana
  const maximo = Math.max(0, ...Object.values(conteos))
  const nivel = n => (n > 0 && maximo > 0 ? Math.min(5, Math.max(1, Math.ceil((n / maximo) * 5))) : 0)
  const celdas = Array.from({ length: diasDelMes }, (_, i) => {
    const fecha = `${mesGenerado}-${String(i + 1).padStart(2, '0')}`
    return { fecha, dia: i + 1, n: conteos[fecha] || 0, futuro: fecha > hoy }
  })
  const elegido = celdas.find(c => c.fecha === activo)
  return (
    <section className="dm-panel" aria-labelledby="dm-titulo-calor">
      <header className="dm-panel-cabecera"><div><h3 id="dm-titulo-calor">Asistencia diaria</h3><p>Más oscuro, más visitas.</p></div></header>
      <div className="dm-calendario">
        {DIAS_CORTOS.map(d => <span key={d} className="dm-calendario-dia">{d.charAt(0)}</span>)}
        {Array.from({ length: primerDia }, (_, i) => <span key={`v${i}`} />)}
        {celdas.map(c => (
          <button key={c.fecha} type="button"
            className={`dm-celda nivel-${nivel(c.n)} ${c.futuro ? 'futuro' : ''} ${activo === c.fecha ? 'activa' : ''}`}
            aria-label={`${fechaCorta(c.fecha)}: ${c.futuro ? 'aún no llega' : `${c.n} asistencias`}`}
            onPointerEnter={() => setActivo(c.fecha)} onPointerLeave={() => setActivo(null)}
            onFocus={() => setActivo(c.fecha)} onBlur={() => setActivo(null)}
            onClick={() => setActivo(c.fecha)}>
            {c.dia}
          </button>
        ))}
      </div>
      <div className="dm-calor-pie">
        <p className="dm-detalle" aria-live="polite">
          {elegido ? <>{fechaCorta(elegido.fecha)}: {elegido.futuro ? 'aún no llega' : `${elegido.n} ${elegido.n === 1 ? 'asistencia' : 'asistencias'}`}</> : `Máximo: ${maximo} en un día`}
        </p>
        <span className="dm-escala" aria-hidden="true">
          Menos{[1, 2, 3, 4, 5].map(i => <i key={i} className={`nivel-${i}`} />)}Más
        </span>
      </div>
    </section>
  )
}

// ---------- Componente principal ----------
export default function DashboardMensual(props) {
  const {
    mesGenerado, hoy, nombreMes, nombreMesAnterior, ventasDiarias, registrosAnteriores,
    ingresosReporte, ingresosMembresiasReporte, ingresosVentasReporte,
    ingresosMesAnterior, ingresosMembresiasMesAnterior, ingresosVentasMesAnterior,
    cobros, cobrosMesAnterior, nuevasInscripciones, renovacionesReporte,
    metodosPagoReporte, asistenciaMes, ventasPorConcepto, mostrarAviso
  } = props
  const [vista, setVista] = useState('graficas')
  const [medidaArticulos, setMedidaArticulos] = useState('total')
  const [todosArticulos, setTodosArticulos] = useState(false)
  const [turnoActivo, setTurnoActivo] = useState(null)

  const mesHoy = hoy.slice(0, 7)
  const enCurso = mesGenerado === mesHoy
  const diasDelMes = ventasDiarias.length
  const hastaDia = mesGenerado > mesHoy ? 0 : enCurso ? Math.min(diasDelMes, Number(hoy.slice(8, 10))) : diasDelMes
  const mesAnteriorCorto = nombreMesAnterior.split(' ')[0]

  const dias = useMemo(() => ventasDiarias.map(d => ({ ...d, fecha: `${mesGenerado}-${String(d.dia).padStart(2, '0')}` })), [ventasDiarias, mesGenerado])

  const anterior = useMemo(() => {
    const [anio, mes] = mesGenerado.split('-').map(Number)
    const totalDias = new Date(anio, mes - 1, 0).getDate()
    const porDia = Array.from({ length: totalDias }, () => ({ total: 0, cobros: 0 }))
    for (const r of registrosAnteriores) {
      const indice = Number((r.fecha || '').slice(8, 10)) - 1
      if (porDia[indice]) { porDia[indice].total += Number(r.total || 0); porDia[indice].cobros += r.cobros || 0 }
    }
    let total = 0
    let cuenta = 0
    return porDia.map(d => ({ total: (total += d.total), cobros: (cuenta += d.cobros) }))
  }, [registrosAnteriores, mesGenerado])
  const acumuladoAnterior = anterior.map(d => d.total)

  // Comparación justa: si el mes sigue en curso, se compara con el mismo corte del mes anterior.
  const corteAnterior = enCurso && hastaDia > 0 ? anterior[Math.min(hastaDia, anterior.length) - 1] : null
  const ingresosComparables = corteAnterior ? corteAnterior.total : ingresosMesAnterior
  const cobrosComparables = corteAnterior ? corteAnterior.cobros : cobrosMesAnterior
  const contra = corteAnterior ? `${mesAnteriorCorto} al día ${hastaDia}` : mesAnteriorCorto

  const ticket = cobros > 0 ? ingresosReporte / cobros : 0
  const ticketAnterior = cobrosComparables > 0 ? ingresosComparables / cobrosComparables : 0
  const diasTranscurridos = dias.slice(0, hastaDia)
  const promedioDiario = hastaDia > 0 ? ingresosReporte / hastaDia : 0
  const acumuladoMes = useMemo(() => sumaAcumulada(dias.slice(0, Math.max(hastaDia, 1)).map(d => d.ingresos)), [dias, hastaDia])

  const conteoAsistencia = useMemo(() => {
    const porDia = {}
    const porTurno = new Map()
    for (const a of asistenciaMes) {
      porDia[a.fecha] = (porDia[a.fecha] || 0) + 1
      const turno = a.turnos?.numero ?? null
      porTurno.set(turno, (porTurno.get(turno) || 0) + 1)
    }
    return { porDia, porTurno }
  }, [asistenciaMes])
  const totalAsistencias = asistenciaMes.length
  const diasConAsistencia = Object.keys(conteoAsistencia.porDia).length
  const turnos = [...conteoAsistencia.porTurno.entries()]
    .sort((a, b) => (a[0] ?? 99) - (b[0] ?? 99))
    .map(([numero, n]) => ({ clave: String(numero), nombre: numero === null ? 'Sin turno' : `Turno ${numero}`, valor: n, extra: totalAsistencias ? fmtPct((n / totalAsistencias) * 100) : '' }))

  const promedioPorDiaSemana = (valorDe, lista) => {
    const sumas = Array(7).fill(0)
    const cuentas = Array(7).fill(0)
    for (const item of lista) {
      const { semana } = partesFecha(item.fecha)
      sumas[semana] += valorDe(item)
      cuentas[semana] += 1
    }
    return sumas.map((s, i) => (cuentas[i] ? s / cuentas[i] : 0))
  }
  const ingresoPorDiaSemana = promedioPorDiaSemana(d => d.ingresos, diasTranscurridos)
  const asistenciaPorDiaSemana = promedioPorDiaSemana(d => conteoAsistencia.porDia[d.fecha] || 0, diasTranscurridos)

  const semanas = []
  for (let inicio = 0; inicio < diasDelMes; inicio += 7) {
    const bloque = dias.slice(inicio, inicio + 7)
    const mesCorto = MESES_CORTOS[Number(mesGenerado.slice(5, 7)) - 1]
    semanas.push({
      clave: `s${inicio}`,
      etiqueta: `${bloque[0].dia}–${bloque[bloque.length - 1].dia} ${mesCorto}`,
      membresias: bloque.reduce((s, d) => s + d.ingresosMembresias, 0),
      ventas: bloque.reduce((s, d) => s + d.ingresosVentas, 0),
      cobros: bloque.reduce((s, d) => s + d.cantidad, 0)
    })
  }

  const articulos = [...ventasPorConcepto.entries()]
    .map(([nombre, d]) => ({ nombre, cantidad: d.cantidad, total: d.total / 100 }))
    .sort((a, b) => b[medidaArticulos] - a[medidaArticulos])
  const articulosVisibles = todosArticulos ? articulos : articulos.slice(0, 8)

  const mejorDia = dias.reduce((m, d) => (d.ingresos > (m?.ingresos ?? 0) ? d : m), null)
  const diaMasCobros = dias.reduce((m, d) => (d.cantidad > (m?.cantidad ?? 0) ? d : m), null)
  const diaMasVentas = dias.reduce((m, d) => (d.ingresosVentas > (m?.ingresosVentas ?? 0) ? d : m), null)
  const diaMasAsistencia = Object.entries(conteoAsistencia.porDia).reduce((m, e) => (e[1] > (m?.[1] ?? 0) ? e : m), null)
  const turnoMasAsistencia = turnos.reduce((m, t) => (t.valor > (m?.valor ?? 0) ? t : m), null)

  const destacados = [
    mejorDia && { icono: Trophy, titulo: 'Mejor día de ingresos', valor: fmtQ(mejorDia.ingresos), detalle: fechaCorta(mejorDia.fecha) },
    diaMasCobros && { icono: Receipt, titulo: 'Día con más cobros', valor: `${diaMasCobros.cantidad} cobros`, detalle: fechaCorta(diaMasCobros.fecha) },
    diaMasVentas && { icono: Wallet, titulo: 'Más ventas de caja', valor: fmtQ(diaMasVentas.ingresosVentas), detalle: fechaCorta(diaMasVentas.fecha) },
    diaMasAsistencia && { icono: Users, titulo: 'Día con más asistencia', valor: `${diaMasAsistencia[1]} visitas`, detalle: fechaCorta(diaMasAsistencia[0]) },
    turnoMasAsistencia && { icono: Activity, titulo: 'Turno más concurrido', valor: turnoMasAsistencia.nombre, detalle: `${turnoMasAsistencia.valor} asistencias` }
  ].filter(Boolean)

  const titulo = nombreMes.charAt(0).toUpperCase() + nombreMes.slice(1)

  return (
    <div className="dm">
      <div className="dm-encabezado">
        <div>
          <span className="dm-sobretitulo">Informe generado{enCurso ? ' · mes en curso' : ''}</span>
          <h2>{titulo}</h2>
          <p>{cobros} {cobros === 1 ? 'cobro' : 'cobros'}{enCurso ? ` · datos hasta el día ${hastaDia}` : ''}</p>
        </div>
        <Segmentado etiqueta="Vista del reporte" valor={vista} onCambio={setVista}
          opciones={[['graficas', 'Gráficas', BarChart3], ['tablas', 'Tablas', Table2]]} />
      </div>

      <div className="dm-kpis">
        <Kpi icono={Wallet} etiqueta="Ingresos del mes" valor={fmtQ(ingresosReporte)} mini={acumuladoMes} destacado>
          <Cambio actual={ingresosReporte} anterior={ingresosComparables} contra={contra} />
        </Kpi>
        <Kpi icono={RefreshCw} etiqueta="Membresías" valor={fmtQ(ingresosMembresiasReporte)}>
          {enCurso ? <>{ingresosReporte > 0 ? fmtPct((ingresosMembresiasReporte / ingresosReporte) * 100) : '0%'} de los ingresos</>
            : <Cambio actual={ingresosMembresiasReporte} anterior={ingresosMembresiasMesAnterior} contra={contra} />}
        </Kpi>
        <Kpi icono={Receipt} etiqueta="Ventas de caja" valor={fmtQ(ingresosVentasReporte)}>
          {enCurso ? <>{ingresosReporte > 0 ? fmtPct((ingresosVentasReporte / ingresosReporte) * 100) : '0%'} de los ingresos</>
            : <Cambio actual={ingresosVentasReporte} anterior={ingresosVentasMesAnterior} contra={contra} />}
        </Kpi>
        <Kpi icono={BarChart3} etiqueta="Ticket promedio" valor={fmtQ(ticket)}>
          <Cambio actual={ticket} anterior={ticketAnterior} contra={contra} />
        </Kpi>
        <Kpi icono={Receipt} etiqueta="Cobros" valor={fmtNum(cobros)}>
          <Cambio actual={cobros} anterior={cobrosComparables} contra={contra} />
        </Kpi>
        <Kpi icono={CalendarDays} etiqueta="Promedio diario" valor={fmtQ(promedioDiario)}>
          en {hastaDia} {hastaDia === 1 ? 'día' : 'días'}
        </Kpi>
        <Kpi icono={UserPlus} etiqueta="Nuevas inscripciones" valor={fmtNum(nuevasInscripciones)}>
          {renovacionesReporte} renovaciones
        </Kpi>
        <Kpi icono={Users} etiqueta="Asistencias" valor={fmtNum(totalAsistencias)}>
          {diasConAsistencia ? `${fmtNum(totalAsistencias / diasConAsistencia)} por día con visitas` : 'Sin registros'}
        </Kpi>
      </div>

      {vista === 'graficas' ? (
        <div className="dm-rejilla">
          <GraficaDiaria dias={dias} acumuladoAnterior={acumuladoAnterior} hastaDia={hastaDia} nombreMesAnterior={nombreMesAnterior} />

          <DonaMetodos metodos={metodosPagoReporte} />

          <section className="dm-panel" aria-labelledby="dm-titulo-composicion">
            <header className="dm-panel-cabecera"><div><h3 id="dm-titulo-composicion">Composición</h3><p>De dónde viene el dinero y los clientes.</p></div></header>
            <BarraDividida titulo="Ingresos" formato={fmtQ}
              partes={[
                { nombre: 'Membresías', valor: ingresosMembresiasReporte, color: 'var(--dm-s1)' },
                { nombre: 'Ventas de caja', valor: ingresosVentasReporte, color: 'var(--dm-s2)' }
              ]}
              nota={!enCurso && ingresosMesAnterior > 0 ? `En ${mesAnteriorCorto}: membresías ${fmtQ(ingresosMembresiasMesAnterior)} · ventas ${fmtQ(ingresosVentasMesAnterior)}` : null} />
            <BarraDividida titulo="Pagos de membresía" formato={fmtNum}
              partes={[
                { nombre: 'Inscripciones', valor: nuevasInscripciones, color: 'var(--dm-s3)' },
                { nombre: 'Renovaciones', valor: renovacionesReporte, color: 'var(--dm-s4)' }
              ]} />
          </section>

          <Semanas semanas={semanas} />

          <ColumnasSemana id="dm-titulo-ingreso-semana" titulo="Ingreso promedio por día de la semana"
            subtitulo="Qué días entra más dinero." valores={ingresoPorDiaSemana}
            formato={fmtQ} formatoCorto={fmtQCorto} color="var(--dm-s1)" />

          <MapaAsistencia mesGenerado={mesGenerado} diasDelMes={diasDelMes} conteos={conteoAsistencia.porDia} hoy={hoy} />

          <section className="dm-panel" aria-labelledby="dm-titulo-turnos">
            <header className="dm-panel-cabecera"><div><h3 id="dm-titulo-turnos">Asistencia por turno</h3><p>Reparto de visitas del mes.</p></div></header>
            {turnos.length
              ? <BarrasHorizontales filas={turnos} formato={fmtNum} color="var(--dm-s1)" alSeleccionar={setTurnoActivo} seleccionada={turnoActivo} />
              : <p className="dm-vacio">Sin asistencias registradas.</p>}
          </section>

          <ColumnasSemana id="dm-titulo-asistencia-semana" titulo="Asistencia promedio por día"
            subtitulo="Visitas promedio según el día de la semana." valores={asistenciaPorDiaSemana}
            formato={v => `${fmtNum(v)} visitas`} formatoCorto={fmtNum} color="var(--dm-s3)" />

          <section className="dm-panel dm-ancho-completo" aria-labelledby="dm-titulo-articulos">
            <header className="dm-panel-cabecera">
              <div><h3 id="dm-titulo-articulos">Artículos más vendidos</h3><p>Ventas registradas en la caja del turno.</p></div>
              <Segmentado etiqueta="Ordenar artículos por" valor={medidaArticulos} onCambio={setMedidaArticulos}
                opciones={[['total', 'Importe'], ['cantidad', 'Unidades']]} />
            </header>
            {articulos.length ? (
              <>
                <BarrasHorizontales destacarMayor={false} color="var(--dm-s2)"
                  formato={medidaArticulos === 'total' ? fmtQ : v => `${fmtNum(v)} u.`}
                  filas={articulosVisibles.map(a => ({
                    clave: a.nombre, nombre: a.nombre, valor: a[medidaArticulos],
                    extra: medidaArticulos === 'total' ? `${fmtNum(a.cantidad)} u.` : fmtQ(a.total)
                  }))} />
                {articulos.length > 8 && (
                  <button type="button" className="dm-ver-todos" onClick={() => setTodosArticulos(v => !v)}>
                    {todosArticulos ? 'Ver solo los 8 principales' : `Ver todos (${articulos.length})`}
                  </button>
                )}
              </>
            ) : <p className="dm-vacio">Sin ventas de artículos en la caja este mes.</p>}
          </section>
        </div>
      ) : (
        <div className="dm-rejilla">
          <section className="dm-panel dm-ancho-completo">
            <h3>Ingresos por día</h3>
            <div className="table-container">
              <table>
                <thead><tr><th>Fecha</th><th>Membresías</th><th>Ventas</th><th>Total</th><th>Cobros</th><th>Asistencias</th></tr></thead>
                <tbody>{dias.slice(0, Math.max(hastaDia, 0)).map(d => (
                  <tr key={d.fecha}>
                    <td>{fechaCorta(d.fecha)}</td><td>{fmtQ(d.ingresosMembresias)}</td><td>{fmtQ(d.ingresosVentas)}</td>
                    <td><strong>{fmtQ(d.ingresos)}</strong></td><td>{d.cantidad}</td><td>{conteoAsistencia.porDia[d.fecha] || 0}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>
          <section className="dm-panel">
            <h3>Ingresos por semana</h3>
            <div className="table-container">
              <table>
                <thead><tr><th>Semana</th><th>Membresías</th><th>Ventas</th><th>Total</th><th>Cobros</th></tr></thead>
                <tbody>{semanas.map(s => (
                  <tr key={s.clave}><td>{s.etiqueta}</td><td>{fmtQ(s.membresias)}</td><td>{fmtQ(s.ventas)}</td><td><strong>{fmtQ(s.membresias + s.ventas)}</strong></td><td>{s.cobros}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </section>
          <section className="dm-panel">
            <h3>Métodos de pago</h3>
            <div className="table-container">
              <table>
                <thead><tr><th>Método</th><th>Cobros</th><th>Ingresos</th></tr></thead>
                <tbody>{metodosPagoReporte.map(m => (
                  <tr key={m.nombre}><td>{m.nombre}</td><td>{m.cantidad}</td><td>{fmtQ(m.ingresos)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </section>
          <section className="dm-panel">
            <h3>Asistencia por turno</h3>
            <div className="table-container">
              <table>
                <thead><tr><th>Turno</th><th>Asistencias</th><th>Porcentaje</th></tr></thead>
                <tbody>{turnos.map(t => <tr key={t.clave}><td>{t.nombre}</td><td>{t.valor}</td><td>{t.extra}</td></tr>)}</tbody>
              </table>
            </div>
          </section>
          <section className="dm-panel">
            <h3>Promedios por día de la semana</h3>
            <div className="table-container">
              <table>
                <thead><tr><th>Día</th><th>Ingreso promedio</th><th>Asistencia promedio</th></tr></thead>
                <tbody>{DIAS_CORTOS.map((d, i) => <tr key={d}><td>{d}</td><td>{fmtQ(ingresoPorDiaSemana[i])}</td><td>{fmtNum(asistenciaPorDiaSemana[i])}</td></tr>)}</tbody>
              </table>
            </div>
          </section>
          <section className="dm-panel dm-ancho-completo">
            <h3>Ventas por artículo</h3>
            {articulos.length ? (
              <div className="table-container">
                <table>
                  <thead><tr><th>Artículo</th><th>Unidades</th><th>Total</th></tr></thead>
                  <tbody>{articulos.map(a => <tr key={a.nombre}><td>{a.nombre}</td><td>{fmtNum(a.cantidad)}</td><td>{fmtQ(a.total)}</td></tr>)}</tbody>
                </table>
              </div>
            ) : <p className="dm-vacio">Sin ventas de artículos en la caja este mes.</p>}
          </section>
        </div>
      )}

      {destacados.length > 0 && (
        <section className="dm-destacados" aria-label="Datos destacados">
          {destacados.map(d => (
            <article key={d.titulo}>
              <d.icono size={18} aria-hidden="true" />
              <div><span>{d.titulo}</span><strong>{d.valor}</strong><small>{d.detalle}</small></div>
            </article>
          ))}
        </section>
      )}

      {mostrarAviso && (
        <p className="dm-aviso"><Info size={15} aria-hidden="true" />Algunos días tienen ventas antiguas y caja del turno a la vez; para esos días se usa solo la caja del turno.</p>
      )}
    </div>
  )
}
