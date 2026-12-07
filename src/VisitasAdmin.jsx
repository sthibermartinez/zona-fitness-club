import { normalizarBusqueda } from './busquedaSinTildes'
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

function useVisitas(texto, desde, version, activo) {
  const [estado, cambiar] = useState({ filas: [], error: '', cargando: true })
  useEffect(() => {
    if (!activo) return
    const control = new AbortController()
    cambiar({ filas: [], error: '', cargando: true })
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc('directorio_visitas_pagadas', {
        p_texto: normalizarBusqueda(texto), p_desde: desde
      }).abortSignal(control.signal)
      if (!control.signal.aborted) cambiar({ filas: data || [], error: error?.message, cargando: false })
    }, 90)
    return () => { clearTimeout(timer); control.abort() }
  }, [texto, desde, version, activo])
  return estado
}

export default function VisitasAdmin({ puedeEditar }) {
  const [abierto, abrir] = useState(false)
  const [texto, buscar] = useState('')
  const [desde, pagina] = useState(0)
  const [version, refrescar] = useState(0)
  const [ficha, editar] = useState(null)
  const [nombre, nombrar] = useState('')
  const [buscaDestino, buscarDestino] = useState('')
  const [destino, elegir] = useState(null)
  const [uniendo, unir] = useState(false)
  const [ocupado, guardar] = useState(false)
  const [mensaje, avisar] = useState('')
  const lista = useVisitas(texto, desde, version, abierto)
  const candidatos = useVisitas(buscaDestino, 0, version, uniendo && buscaDestino.trim().length >= 2)
  function seleccionar(f) {
    editar(f); nombrar(f.nombre); unir(false); elegir(null); buscarDestino(''); avisar('')
  }
  async function confirmar(e) {
    e.preventDefault()
    if (ocupado || (uniendo && !destino)) return
    guardar(true)
    try {
      const { error } = await supabase.rpc('corregir_visitante', { p_id:ficha.clave, p_anterior:ficha.nombre,
        p_nombre:uniendo ? destino.nombre : nombre.trim(), p_unir:uniendo ? destino.clave : null })
      if (error) throw error
      editar(null); unir(false); pagina(0); refrescar(v => v + 1); avisar('Cambios guardados.')
    } catch (error) { avisar(error.message || 'No se pudo guardar.') }
    finally { guardar(false) }
  }
  return <section className="content-card">
    <h3><button className="cancel-button" aria-expanded={abierto} onClick={() => abrir(!abierto)}>Visitas pagadas {abierto ? '▴' : '▾'}</button></h3>
    {abierto && <>
      <p>Personas ordenadas por días de visita, desde el primer cobro registrado.</p>
      <div className="form-grid"><label>Buscar por nombre<input type="search" value={texto} onChange={e => {buscar(e.target.value); pagina(0)}} /></label></div>
      {lista.cargando ? <p>Buscando…</p> : lista.error ? <p role="alert">{lista.error}</p> : <div className="table-container"><table>
        <thead><tr>{['Persona','Visitas pagadas','Días distintos','Última visita','Ficha'].map(x => <th key={x}>{x}</th>)}</tr></thead>
        <tbody>{lista.filas.slice(0,50).map(f => <tr key={f.clase+f.clave}><td>{f.nombre}</td><td>{f.visitas}</td><td>{f.dias}</td><td>{f.ultima.split('-').reverse().join('/')}</td><td>{f.clase==='visitante'
          ? (puedeEditar ? <button className="cancel-button" disabled={ocupado} onClick={() => seleccionar(f)}>Editar</button> : 'Visitante') : 'Cliente del directorio'}</td></tr>)}</tbody>
      </table>{!lista.filas.length && <p>Sin visitas para esta búsqueda.</p>}</div>}
      {desde>0 && <button className="cancel-button" onClick={() => pagina(desde-50)}>Anterior</button>}
      {lista.filas.length>50 && <button className="cancel-button" onClick={() => pagina(desde+50)}>Siguiente</button>}
      {puedeEditar && ficha && <form className="form-card content-card" onSubmit={confirmar}><h3>Editar a {ficha.nombre}</h3>
        <div className="form-grid">{!uniendo ? <label>Nombre y apellido<input required maxLength={100} value={nombre} onChange={e => nombrar(e.target.value)} /></label>
          : <label>Buscar la ficha que conservarás<input type="search" value={buscaDestino} onChange={e => {buscarDestino(e.target.value); elegir(null)}} /></label>}</div>
        {uniendo && buscaDestino.trim().length>=2 && <div>{candidatos.error && <p role="alert">{candidatos.error}</p>}{candidatos.filas.filter(f=>f.clase==='visitante' && f.clave!==ficha.clave).map(f =>
          <button type="button" className="cancel-button" key={f.clave} onClick={() => elegir(f)}>{f.nombre} · {f.visitas} visitas · {f.clave.slice(0,8)}</button>)}</div>}
        {destino && <p>Las visitas de {ficha.nombre} pasarán a {destino.nombre} ({destino.clave.slice(0,8)}). Confirma que son la misma persona.</p>}
        <div className="entrada-acciones">{!uniendo && <button type="button" className="cancel-button" disabled={ocupado} onClick={() => unir(true)}>Unir con un duplicado</button>}
        <button className="primary-button" disabled={ocupado || (uniendo && !destino)}>{uniendo?'Confirmar unión':'Guardar nombre'}</button>
        <button type="button" className="cancel-button" disabled={ocupado} onClick={() => {editar(null); unir(false)}}>Cancelar</button></div>
      </form>}
      <p role="status">{mensaje}</p>
    </>}
  </section>
}
