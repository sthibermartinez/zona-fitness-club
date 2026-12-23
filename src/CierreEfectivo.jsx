import { useCallback, useEffect, useRef, useState } from 'react'
import ConteoEfectivo from './ConteoEfectivo'
import HistorialCierres from './HistorialCierres'
import { llamar, pendientesDesdeCorte } from './montosCierre'
import ResumenCierres from './ResumenCierres'
import './CierreEfectivo.css'

const PESTANAS = [['cierre', 'Cierre'], ['historial', 'Historial'], ['resumen', 'Resumen']]

// Turnos que llegaron a «por contar» o «contado» en esta pestaña del navegador. Sirven para ocultar las ventas
// al volver a la sección o recargar, antes de que llegue la lista de pendientes (o si no se pudo cargar).
// Un turno sale de la lista cuando se ve abierto o cerrado, cuando ya no está pendiente o cuando ya no existe.
const CLAVE_TURNOS_EN_CONTEO = 'zfc-cierre-turno-en-conteo'
function leerTurnosEnConteo() {
  try {
    const guardado = JSON.parse(sessionStorage.getItem(CLAVE_TURNOS_EN_CONTEO))
    // Antes se guardaba un solo número: se acepta para no perder un conteo en curso.
    const lista = Array.isArray(guardado) ? guardado : guardado != null ? [guardado] : []
    return lista.filter(id => Number.isFinite(id))
  } catch { return [] }
}
function guardarTurnosEnConteo(lista) {
  try {
    if (lista.length) sessionStorage.setItem(CLAVE_TURNOS_EN_CONTEO, JSON.stringify(lista))
    else sessionStorage.removeItem(CLAVE_TURNOS_EN_CONTEO)
  } catch { /* Sin almacenamiento disponible: solo se pierde el recordatorio. */ }
}
const sinTurno = (lista, turno) => (lista.includes(turno) ? lista.filter(id => id !== turno) : lista)

export default function CierreEfectivo({ alContar, SelectorMes }) {
  const panel = useRef(null)
  const [enConteo, setEnConteo] = useState(leerTurnosEnConteo)
  // Si había un conteo en curso, el conteo se carga oculto desde el inicio para conocer su fase y los pendientes.
  const [visitado, setVisitado] = useState(() => enConteo.length > 0)
  const [pestana, setPestana] = useState('cierre')
  const [fase, setFase] = useState(null)
  const [pendientes, setPendientes] = useState(null)
  const [fallo, setFallo] = useState(false)
  const [revision, setRevision] = useState(0)
  const [solicitud, setSolicitud] = useState(() => ({ n: 0, turno: enConteo.at(-1) ?? null }))
  const [cierre, setCierre] = useState(null)
  const [filtro, setFiltro] = useState(null)
  // Las ventas siguen ocultas mientras CUALQUIER turno esté por contar o contado (todos los de la lista de
  // pendientes lo están), no solo el elegido, aunque cambien de pestaña o cierren el panel. Mientras no se
  // conoce esa lista (cargando o con error) también se ocultan: otro dispositivo pudo empezar un conteo.
  let ocultarVentas = false
  if (fase === 'por_contar' || fase === 'contado' || pendientes?.length > 0) ocultarVentas = 'contando'
  else if (pendientes === null) ocultarVentas = fallo ? 'error' : 'revisando'

  // Mientras se cuenta, esta pantalla no debe mostrar las ventas en efectivo ni las de Felynx.
  useEffect(() => {
    alContar(ocultarVentas)
    return () => alContar(false)
  }, [ocultarVentas, alContar])

  useEffect(() => { guardarTurnosEnConteo(enConteo) }, [enConteo])

  // «turno» es el de la situación recibida, así una fase nunca se atribuye a otro turno.
  const alFase = useCallback((nueva, turno) => {
    setFase(nueva)
    if (turno == null) return
    if (nueva === 'por_contar' || nueva === 'contado') setEnConteo(l => (l.includes(turno) ? l : [...l, turno]))
    else if (nueva === 'abierto' || nueva === 'cerrado') {
      setEnConteo(l => sinTurno(l, turno))
      setPendientes(p => (p ? sinTurno(p, turno) : p))
    }
  }, [])
  const alPendientes = useCallback(lista => {
    const ids = lista.map(p => p.id)
    setPendientes(ids)
    setFallo(false)
    setEnConteo(l => (l.every(id => ids.includes(id)) ? l : l.filter(id => ids.includes(id))))
  }, [])
  const alTurnoPerdido = useCallback(turno => setEnConteo(l => sinTurno(l, turno)), [])
  // Si una carga falla, la lista de pendientes deja de conocerse (las ventas quedan ocultas) y el panel se abre en
  // «Cierre», donde ConteoEfectivo muestra el error con «Reintentar».
  const alErrorCarga = useCallback(() => {
    setPendientes(null)
    setFallo(true)
    setPestana('cierre')
    setCierre(null)
    const detalles = panel.current
    if (detalles && !detalles.open) detalles.open = true
  }, [])
  const alCambiar = useCallback(() => setRevision(r => r + 1), [])

  // Los pendientes se consultan al montar (y tras cada cambio), sin esperar a que abran el panel, para que las
  // ventas se oculten aunque el conteo se haya empezado en otra pestaña o dispositivo. Si falla, se abre el panel
  // con el error, haya o no turnos recordados.
  useEffect(() => {
    let activa = true
    llamar('cierre_efectivo_pendientes', {})
      .then(todos => { if (activa) alPendientes(pendientesDesdeCorte(todos)) })
      .catch(() => { if (activa) alErrorCarga() })
    return () => { activa = false }
  }, [revision, alPendientes, alErrorCarga])
  function irATurno(turno) {
    setSolicitud(s => ({ n: s.n + 1, turno }))
    setPestana('cierre')
    setCierre(null)
    alCambiar()
  }
  function verCierre(id) {
    setCierre(id)
    if (id) setPestana('historial')
  }

  function verCierres(nuevo) {
    setFiltro(nuevo)
    verCierre(null)
    setPestana('historial')
  }
  function elegirPestana(id) {
    setPestana(id)
    setCierre(null)
    setFiltro(null)
  }

  return (
    <details ref={panel} className="content-card form-card cierre-efectivo"
      onToggle={e => { if (e.target === e.currentTarget && e.currentTarget.open) setVisitado(true) }}>
      <summary><strong>Cierre de efectivo por turno</strong></summary>
      {visitado && (
        <>
          <div className="ce-pestanas" role="tablist" aria-label="Cierre de efectivo">
            {PESTANAS.map(([id, texto]) => (
              <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? 'activa' : ''}
                onClick={() => elegirPestana(id)}>{texto}</button>
            ))}
          </div>
          <div hidden={pestana !== 'cierre'}>
            <ConteoEfectivo key={solicitud.n} turnoInicial={solicitud.turno} alFase={alFase} alPendientes={alPendientes}
              alTurnoPerdido={alTurnoPerdido} alErrorCarga={alErrorCarga} alCambiar={alCambiar} alVerCierre={verCierre} revision={revision} />
          </div>
          {pestana === 'historial' && (
            <HistorialCierres key={filtro?.texto || 'todos'} filtro={filtro} alQuitarFiltro={() => setFiltro(null)} abierto={cierre} alAbrir={verCierre} alCorregir={irATurno} revision={revision} />
          )}
          {pestana === 'resumen' && <ResumenCierres SelectorMes={SelectorMes} alVerCierres={verCierres} revision={revision} />}
        </>
      )}
    </details>
  )
}
