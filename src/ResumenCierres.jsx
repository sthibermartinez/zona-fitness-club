import { useEffect, useState } from 'react'
import { llamar, moneda } from './montosCierre'

const NOMBRES_MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const mesActual = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala', year: 'numeric', month: '2-digit' }).format(new Date()).slice(0, 7)
const nombreMes = mes => `${NOMBRES_MES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`
const ultimoDia = mes => `${mes}-${String(new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).getUTCDate()).padStart(2, '0')}`
// Las filas traen sus cifras en «totales»: se aplanan para la tabla.
const aplanar = filas => (filas || []).map(f => ({ ...f, ...f.totales }))
const cuantos = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`

function neta(valor) {
  const monto = Number(valor)
  return monto > 0 ? `+ ${moneda(monto)}` : moneda(monto)
}

function TablaResumen({ titulo, columna, filas, nombre, alVer }) {
  return (
    <section className="ce-bloque">
      <h4>{titulo}</h4>
      <div className="table-container ce-tabla ce-tabla-resumen" role="region" aria-label={titulo} tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">{columna}</th><th scope="col">Cierres</th><th scope="col">Cuadraron</th><th scope="col">Con diferencia</th>
              <th scope="col">Sobrante</th><th scope="col">Faltante</th><th scope="col">Neta</th><th scope="col">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filas.map(fila => (
              <tr key={fila.tipo ?? fila.persona ?? 'sin'}>
                <td>{nombre(fila)}</td>
                <td className="ce-numero">{fila.cierres}</td>
                <td className="ce-numero">{fila.cuadraron}</td>
                <td className="ce-numero">{fila.con_diferencia}</td>
                <td className="ce-numero">{moneda(fila.sobrante)}</td>
                <td className="ce-numero">{moneda(fila.faltante)}</td>
                <td className="ce-numero">{neta(fila.neta)}</td>
                <td><button type="button" className="ce-enlace" aria-label={`Ver cierres de ${nombre(fila)}`} onClick={() => alVer(fila)}>Ver cierres</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function ResumenCierres({ SelectorMes, alVerCierres, revision }) {
  const [mes, setMes] = useState(mesActual)
  const [tipo, setTipo] = useState('')
  const [persona, setPersona] = useState('')
  const [vuelta, setVuelta] = useState(0)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(true)

  useEffect(() => {
    let activa = true
    setCargando(true)
    setError('')
    llamar('cierre_efectivo_resumen', { p_mes: `${mes}-01`, p_tipo: tipo || null, p_persona: persona || null })
      .then(r => { if (activa) setDatos(r) })
      .catch(e => { if (activa) { setDatos(null); setError(e.message) } })
      .finally(() => { if (activa) setCargando(false) })
    return () => { activa = false }
  }, [mes, tipo, persona, revision, vuelta])

  function cambiarMes(nuevo) {
    setMes(nuevo)
    setTipo('')
    setPersona('')
  }

  const tipos = datos?.tipos || []
  const personas = datos?.personas || []
  const total = datos?.totales
  const nombreDelTipo = v => tipos.find(x => x.valor === v)?.nombre || v
  const nombrePersona = id => personas.find(x => x.id === id)?.nombre || 'Sin nombre'

  function ver(otro = {}) {
    const t = otro.tipo ?? (tipo || null)
    const p = otro.persona ?? (persona || null)
    alVerCierres({
      desde: `${mes}-01`, hasta: ultimoDia(mes), tipo: t, persona: p,
      texto: [nombreMes(mes), t && nombreDelTipo(t), p && `cerrado por ${nombrePersona(p)}`].filter(Boolean).join(' · '),
    })
  }

  return (
    <div className="ce-resumen" aria-busy={cargando}>
      <div className="ce-filtros">
        <div className="ce-campo"><span id="ce-resumen-mes">Mes</span><div role="group" aria-labelledby="ce-resumen-mes"><SelectorMes value={mes} onChange={cambiarMes} /></div></div>
        <label className="ce-campo"><span>Corte</span>
          <select value={tipo} onChange={e => setTipo(e.target.value)}>
            <option value="">Todos los cortes</option>
            {tipos.map(t => <option key={t.valor} value={t.valor}>{t.nombre}</option>)}
          </select>
        </label>
        <label className="ce-campo"><span>Cerrado por</span>
          <select value={persona} onChange={e => setPersona(e.target.value)}>
            <option value="">Todas las personas</option>
            {personas.map(p => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>
      </div>

      {!datos && cargando && <p role="status">Cargando…</p>}
      {error && <p className="ce-error" role="alert">{error}<button type="button" className="ce-enlace" onClick={() => setVuelta(v => v + 1)}>Reintentar</button></p>}

      {total && total.cierres === 0 && <p className="ce-nota" role="status">No hay cierres de efectivo en {nombreMes(datos.mes)}{tipo || persona ? ' con estos filtros' : ''}.</p>}
      {total && total.cierres > 0 && (
        <>
          <div className="ce-tarjetas">
            <article><span>Total sobrante</span><strong>{moneda(total.sobrante)}</strong></article>
            <article><span>Total faltante</span><strong>{moneda(total.faltante)}</strong></article>
            <article><span>Diferencia neta</span><strong>{neta(total.neta)}</strong><small>Sobrante menos faltante</small></article>
            <article><span>Cierres que cuadraron</span><strong>{total.cuadraron}</strong><small>de {cuantos(total.cierres, 'cierre', 'cierres')}</small></article>
            <article><span>Cierres con diferencia</span><strong>{total.con_diferencia}</strong><small>de {cuantos(total.cierres, 'cierre', 'cierres')}</small></article>
            <article><span>Con más de un conteo</span><strong>{total.recontados}</strong><small>Se usa el conteo final</small></article>
          </div>
          <TablaResumen titulo="Por corte" columna="Corte" filas={aplanar(datos.por_tipo)} nombre={f => f.nombre || nombreDelTipo(f.tipo)} alVer={f => ver({ tipo: f.tipo })} />
          <TablaResumen titulo="Por persona que cerró" columna="Cerrado por" filas={aplanar(datos.por_persona)} nombre={f => f.nombre || 'Sin nombre'} alVer={f => ver({ persona: f.persona })} />
          <p className="ce-nota">«Cerrado por» indica quién registró el cierre, no quién causó la diferencia. Cada corte cuenta una sola vez, con su último cierre.</p>
        </>
      )}
    </div>
  )
}
