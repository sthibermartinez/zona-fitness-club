import { useCallback, useEffect, useRef, useState } from 'react'
import ConteoEfectivo from './ConteoEfectivo'
import HistorialCierres from './HistorialCierres'
import { claveCorte, corteDeClave, llamar, pendientesDesdeCorte } from './montosCierre'
import ResumenCierres from './ResumenCierres'
import './CierreEfectivo.css'

const PESTANAS = [['cierre', 'Cierre'], ['historial', 'Historial'], ['resumen', 'Resumen']]

// Cortes cuyo conteo se empezó en esta pestaña del navegador (claves «AAAA-MM-DD|tipo»). Mantienen las ventas
// ocultas aunque cambien de sección, recarguen o falle la consulta, hasta que el corte se confirma, se cancela
// el conteo o deja de estar pendiente. La clave anterior (turnos) ya no aplica y se borra.
const CLAVE_CORTES_EN_CONTEO = 'zfc-cierre-corte-en-conteo'
function leerCortesEnConteo() {
  try {
    sessionStorage.removeItem('zfc-cierre-turno-en-conteo')
    const guardado = JSON.parse(sessionStorage.getItem(CLAVE_CORTES_EN_CONTEO))
    return Array.isArray(guardado) ? guardado.filter(c => corteDeClave(c)) : []
  } catch { return [] }
}
function guardarCortesEnConteo(lista) {
  try {
    if (lista.length) sessionStorage.setItem(CLAVE_CORTES_EN_CONTEO, JSON.stringify(lista))
    else sessionStorage.removeItem(CLAVE_CORTES_EN_CONTEO)
  } catch { /* Sin almacenamiento disponible: solo se pierde el recordatorio. */ }
}
const sinCorte = (lista, clave) => (lista.includes(clave) ? lista.filter(c => c !== clave) : lista)

export default function CierreEfectivo({ alContar, SelectorMes }) {
  const panel = useRef(null)
  const [enConteo, setEnConteo] = useState(leerCortesEnConteo)
  const enConteoActual = useRef(enConteo)
  enConteoActual.current = enConteo
  // Si había un conteo en curso, el conteo se carga oculto desde el inicio para conocer su fase y los pendientes.
  const [visitado, setVisitado] = useState(() => enConteo.length > 0)
  const [pestana, setPestana] = useState('cierre')
  const [fase, setFase] = useState(null)
  const [pendientes, setPendientes] = useState(null)
  const [fallo, setFallo] = useState(false)
  const [revision, setRevision] = useState(0)
  const [solicitud, setSolicitud] = useState(() => ({ n: 0, corte: enConteo.at(-1) ?? null }))
  const [cierre, setCierre] = useState(null)
  const [filtro, setFiltro] = useState(null)
  // Las ventas se ocultan solo mientras se cuenta: desde «Empezar el conteo» en este dispositivo, o si algún corte
  // ya tiene un conteo sin confirmar (en cualquier dispositivo), hasta confirmarlo. Mientras llega la lista también
  // se ocultan; si la consulta falla se muestran, salvo que aquí haya un conteo empezado.
  let ocultarVentas = false
  if (fase === 'contado' || pendientes?.some(p => p.contado)) ocultarVentas = 'contando'
  else if (pendientes === null && !fallo) ocultarVentas = 'revisando'
  else if (enConteo.length > 0) ocultarVentas = fallo ? 'error' : 'contando'

  // Mientras se cuenta, esta pantalla no debe mostrar las ventas en efectivo ni las de Felynx.
  useEffect(() => {
    alContar(ocultarVentas)
    return () => alContar(false)
  }, [ocultarVentas, alContar])

  useEffect(() => { guardarCortesEnConteo(enConteo) }, [enConteo])

  // «clave» es la del corte de la situación recibida, así una fase nunca se atribuye a otro corte.
  const alFase = useCallback((nueva, clave) => {
    setFase(nueva)
    if (!clave) return
    if (nueva === 'contado') setEnConteo(l => (l.includes(clave) ? l : [...l, clave]))
    else if (nueva === 'cerrado' || nueva === 'omitido') {
      setEnConteo(l => sinCorte(l, clave))
      setPendientes(p => (p ? p.filter(c => c.clave !== clave) : p))
    }
  }, [])
  const alEmpezar = useCallback(clave => setEnConteo(l => (l.includes(clave) ? l : [...l, clave])), [])
  const alSoltar = useCallback(clave => setEnConteo(l => sinCorte(l, clave)), [])
  const alPendientes = useCallback(lista => {
    const claves = lista.map(claveCorte)
    setPendientes(lista.map(p => ({ clave: claveCorte(p), contado: Boolean(p.contado) })))
    setFallo(false)
    setEnConteo(l => (l.every(c => claves.includes(c)) ? l : l.filter(c => claves.includes(c))))
  }, [])
  // Si una carga falla, la lista de pendientes deja de conocerse. Si aquí había un conteo empezado, el panel se
  // abre en «Cierre», donde ConteoEfectivo muestra el error con «Reintentar».
  const alErrorCarga = useCallback(() => {
    setPendientes(null)
    setFallo(true)
    if (!enConteoActual.current.length) return
    setPestana('cierre')
    setCierre(null)
    const detalles = panel.current
    if (detalles && !detalles.open) detalles.open = true
  }, [])
  const alCambiar = useCallback(() => setRevision(r => r + 1), [])

  // Los pendientes se consultan al montar (y tras cada cambio), sin esperar a que abran el panel, para que las
  // ventas se oculten aunque el conteo se haya hecho en otra pestaña o dispositivo.
  useEffect(() => {
    let activa = true
    llamar('cierre_efectivo_pendientes', {})
      .then(todos => { if (activa) alPendientes(pendientesDesdeCorte(todos)) })
      .catch(() => { if (activa) alErrorCarga() })
    return () => { activa = false }
  }, [revision, alPendientes, alErrorCarga])
  function irACorte(clave) {
    setSolicitud(s => ({ n: s.n + 1, corte: clave }))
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
      <summary><strong>Cierre de efectivo</strong></summary>
      {visitado && (
        <>
          <div className="ce-pestanas" role="tablist" aria-label="Cierre de efectivo">
            {PESTANAS.map(([id, texto]) => (
              <button key={id} type="button" role="tab" aria-selected={pestana === id} className={pestana === id ? 'activa' : ''}
                onClick={() => elegirPestana(id)}>{texto}</button>
            ))}
          </div>
          <div hidden={pestana !== 'cierre'}>
            <ConteoEfectivo key={solicitud.n} corteInicial={solicitud.corte} enConteo={enConteo} alFase={alFase} alPendientes={alPendientes}
              alEmpezar={alEmpezar} alSoltar={alSoltar} alErrorCarga={alErrorCarga} alCambiar={alCambiar} alVerCierre={verCierre} revision={revision} />
          </div>
          {pestana === 'historial' && (
            <HistorialCierres key={filtro?.texto || 'todos'} filtro={filtro} alQuitarFiltro={() => setFiltro(null)} abierto={cierre} alAbrir={verCierre} alCorregir={irACorte} revision={revision} />
          )}
          {pestana === 'resumen' && <ResumenCierres SelectorMes={SelectorMes} alVerCierres={verCierres} revision={revision} />}
        </>
      )}
    </details>
  )
}
