import { useEffect, useState } from 'react'
import { llamar, momento, fechaCorta } from './montosCierre'
import DetalleCierre, { EtiquetaResultado, EtiquetaSituacion } from './DetalleCierre'

// Los cierres anteriores al cambio eran por turno: se muestran con esa marca.
const nombreFila = c => (c.corte_tipo ? c.turno_nombre : `${c.turno_nombre || `Turno ${c.numero}`} · por turno`)

export default function HistorialCierres({ filtro, alQuitarFiltro, abierto, alAbrir, alCorregir, revision, extra }) {
  const [pagina, setPagina] = useState(1)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [vuelta, setVuelta] = useState(0)

  useEffect(() => {
    let activa = true
    llamar('cierre_efectivo_historial', {
      p_pagina: pagina, p_desde: filtro?.desde ?? null, p_hasta: filtro?.hasta ?? null,
      p_tipo: filtro?.tipo ?? null, p_persona: filtro?.persona ?? null, p_solo_finales: Boolean(filtro),
    })
      .then(respuesta => { if (activa) { setDatos(respuesta); setError('') } })
      .catch(fallo => { if (activa) setError(fallo.message) })
    return () => { activa = false }
  }, [pagina, filtro, revision, vuelta])

  if (abierto) {
    return <DetalleCierre key={abierto} id={abierto} alVolver={() => alAbrir(null)} alAbrir={alAbrir} alCorregir={alCorregir} extra={extra} />
  }

  // Se anuncia la página de las filas visibles; la pedida aún puede estar en camino.
  const cargando = datos && datos.pagina !== pagina && !error
  const paginas = datos ? Math.max(1, Math.ceil(datos.total / datos.por_pagina)) : 1
  return (
    <div>
      {filtro && (
        <p className="ce-filtro">Mostrando: <strong>{filtro.texto}</strong>
          <button type="button" className="ce-enlace" onClick={alQuitarFiltro}>Ver todos</button></p>
      )}
      {error && <p className="ce-error" role="alert">{error}<button type="button" className="ce-enlace" onClick={() => setVuelta(v => v + 1)}>Reintentar</button></p>}
      {!datos && !error && <p role="status">Cargando historial…</p>}
      {datos && !datos.total && <p>{filtro ? 'No hay cierres con este filtro.' : 'Todavía no hay cierres de efectivo.'}</p>}
      {datos?.total > 0 && (
        <>
          <div className="table-container ce-tabla" role="region" aria-label="Historial de cierres de efectivo" aria-busy={Boolean(cargando)} tabIndex={0}>
            <table>
              <thead><tr><th scope="col">Fecha</th><th scope="col">Corte</th><th scope="col">Cerrado por</th><th scope="col">Registrado</th><th scope="col">Resultado</th><th scope="col">Acciones</th></tr></thead>
              <tbody>
                {datos.cierres.map(c => (
                  <tr key={c.id}>
                    <td>{fechaCorta(c.fecha)}</td>
                    <td>{nombreFila(c)}</td>
                    <td>{c.cerrado_por || 'Sin nombre'}</td>
                    <td><span className="ce-junto">{momento(c.registrado_en)}</span></td>
                    <td>
                      <span className="ce-celda-resultado">
                        <EtiquetaResultado diferencia={c.diferencia} />
                        <EtiquetaSituacion situacion={c.situacion} />
                        {c.conteos > 1 && <small>{c.conteos} conteos</small>}
                        {Number(c.diferencia) !== 0 && !c.explicacion && <small>Sin explicación registrada</small>}
                      </span>
                    </td>
                    <td><button type="button" className="ce-enlace" onClick={() => alAbrir(c.id)}
                      aria-label={`Ver cierre del ${fechaCorta(c.fecha)}, ${nombreFila(c)}`}>Ver detalle</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {paginas > 1 && (
            <nav className="ce-paginas" aria-label="Páginas del historial">
              <button type="button" className="cancel-button" disabled={cargando || datos.pagina <= 1} onClick={() => setPagina(datos.pagina - 1)}>Anterior</button>
              <span role="status">Página {datos.pagina} de {paginas}</span>
              <button type="button" className="cancel-button" disabled={cargando || datos.pagina >= paginas} onClick={() => setPagina(datos.pagina + 1)}>Siguiente</button>
            </nav>
          )}
        </>
      )}
    </div>
  )
}
