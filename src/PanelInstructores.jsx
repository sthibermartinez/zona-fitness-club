import { estadoEnRecepcion } from './vigenciaMembresia'
import { fechaGuatemala } from './reglasPrecios'
import { useFechaGuatemala } from './useFechaGuatemala'
import { EntradaSinFicha } from './EntradasPendientes'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Users, UserRound, UserPlus, Sun, Moon, UserCheck, Ruler, BookOpen, ShoppingBag, Vault } from 'lucide-react'
import { BarraInferior } from './BarraInferior'
import { supabase } from './supabase'
import './PanelInstructores.css'
import Mediciones from './Mediciones'
import { CajaRecepcion } from './CajaDiaria'
import RenovarRecepcion from './RenovarRecepcion'
import PagarVisitaCliente from './PagarVisitaCliente'
import CajaTurno, { avisarVentaRegistrada, Visitante, nombreVisitanteValido } from './CajaTurno'
import FelynxInstructor from './FelynxInstructor'

// Misma preferencia de tema que usa el panel administrativo y la pantalla de login
const CLAVE_TEMA = 'zona-fitness-tema'
export const CLAVE_TURNO_SESION = 'zfc-turno-sesion'
export const CLAVE_CIERRE_TURNO = 'zfc-sesion-turno-terminado'

function leerTurnoSesion() {
  try { return JSON.parse(sessionStorage.getItem(CLAVE_TURNO_SESION)) } catch { return null }
}

function leerTemaGuardado() {
  return localStorage.getItem(CLAVE_TEMA) === 'oscuro'
}

function formatearHora(hora) {
  if (!hora) return ''
  const [h, m] = hora.split(':').map(Number)
  const sufijo = h >= 12 ? 'PM' : 'AM'
  const hora12 = h % 12 === 0 ? 12 : h % 12
  return `${hora12}:${String(m).padStart(2, '0')} ${sufijo}`
}

function formatearHoraRegistro(fechaIso) {
  if (!fechaIso) return ''
  return new Date(fechaIso).toLocaleTimeString('es-GT', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/Guatemala'
  })
}

function formatearFechaCorta(fecha) {
  if (!fecha) return 'Sin fecha'
  const [anio, mes, dia] = fecha.split('-')
  return `${dia}/${mes}/${anio}`
}

const ETIQUETAS_CLIENTE = {
  vigente: 'Vigente',
  vencida: 'Vencida',
  inactivo: 'Inactivo',
  pendiente: 'Sin vigencia actual'
}

const ETIQUETAS_ESTADO = {
  pendiente: 'Pendiente',
  abierto: 'Abierto',
  cerrado: 'Cerrado'
}

// Pantalla para cuentas sin acceso o cuando no se pudo verificar el perfil
export function PantallaAcceso({ titulo, mensaje, onReintentar }) {
  return (
    <div className={`pi-pantalla pi-centrado ${leerTemaGuardado() ? 'pi-oscuro' : ''}`}>
      <div className="pi-tarjeta pi-tarjeta-acceso">
        <p className="pi-marca">ZONA FITNESS CLUB</p>
        <h1 className="pi-titulo">{titulo}</h1>
        <p className="pi-texto">{mensaje}</p>
        <div className="pi-acciones">
          {onReintentar && (
            <button type="button" className="pi-boton pi-boton-primario" onClick={onReintentar}>
              Reintentar
            </button>
          )}
          <button
            type="button"
            className="pi-boton pi-boton-secundario"
            onClick={() => supabase.auth.signOut({ scope: 'local' })}
          >
            Cerrar sesión
          </button>
        </div>
      </div>
    </div>
  )
}

function InstruccionesInstructores() {
  return (
    <section className="pi-tarjeta pi-instrucciones" aria-labelledby="pi-instrucciones-titulo">
      <h1 className="pi-titulo" id="pi-instrucciones-titulo">Instrucciones</h1>

      <details open>
        <summary>Iniciar y terminar tu turno</summary>
        <ol>
          <li>Entra con tu propio usuario y contraseña y abre <strong>Asistencia y caja</strong>.</li>
          <li>El primer usuario que entra dentro del horario abre el turno. Si ya está abierto, usa ese mismo turno. Cada registro queda a nombre de quien lo hizo.</li>
          <li>Cuando termines, pulsa <strong>Cerrar sesión</strong>. El turno sigue abierto para el equipo. Al terminar el horario, la sesión se cierra automáticamente para el relevo. Si el turno aparece cerrado antes de tiempo, avisa a Administración.</li>
        </ol>
        <p><strong>Horario:</strong> lunes a viernes de 5:00 a. m. a 10:00 p. m.
          El sábado hay dos turnos, de 6:00 a. m. a 1:00 p. m. y de 1:00 p. m. a 9:00 p. m. Domingo cerrado.</p>
      </details>

      <details>
        <summary>Registrar asistencia o cobrar una visita</summary>
        <ol>
          <li>Busca al cliente por nombre, apellido o teléfono. Si su membresía está <strong>Vigente</strong>, pulsa <strong>Registrar asistencia</strong>.</li>
          <li>Si está <strong>Vencida</strong> y solo quiere entrar por el día, pulsa <strong>Pagar visita · Q15</strong>. Confirma cuando recibas el efectivo. El sistema guarda el cobro y la asistencia.</li>
          <li>Si la persona no tiene ficha y viene de visita, búscala por su nombre: si ya vino antes, toca su nombre en la lista; si no aparece, pulsa <strong>Agregar cliente</strong>, revisa su nombre y dos apellidos y agrégala a la cuenta. Termina el cobro en caja para registrar su entrada.</li>
        </ol>
      </details>

      <details>
        <summary>Inscribir, renovar o reactivar una membresía</summary>
        <ol>
          <li>Para una inscripción, pulsa <strong>Inscribir cliente nuevo</strong> y completa el nombre y el teléfono. Si ya tiene ficha, búscala primero.</li>
          <li>Si sigue vigente y el cliente paga antes del vencimiento, pulsa <strong>Renovar por anticipado</strong>. Si está vencida, pulsa <strong>Renovar membresía</strong>. Si está inactiva, pulsa <strong>Reactivar membresía</strong>.</li>
          <li>Elige el plan y la promoción si corresponde. Revisa las fechas y el total, incluida la inscripción o reinscripción cuando aplique. En una inscripción, selecciona el método de pago. Confirma después de recibir el pago.</li>
          <li>El recibo queda pendiente para que Administración lo envíe.</li>
        </ol>
      </details>

      <details>
        <summary>Buscar o inscribir a alguien de una familia</summary>
        <ol>
          <li>Para una asistencia, escribe el teléfono familiar en <strong>Registrar asistencia</strong>. Selecciona el nombre de la persona que llegó.</li>
          <li>Si aún no tiene ficha, entra a <strong>Inscribir cliente nuevo</strong> y pulsa <strong>Vincular a una familia existente</strong>. Escribe el teléfono familiar y verifica el nombre del responsable.</li>
          <li>Completa el plan, la promoción si aplica y el método de pago. Confirma cuando recibas el pago. El recibo queda a nombre del cliente para que Administración lo envíe al responsable.</li>
          <li>Si la familia no aparece, pide a Administración que la vincule en <strong>Clientes → Familias</strong>.</li>
        </ol>
      </details>

      <details>
        <summary>Cobrar en caja</summary>
        <ol>
          <li>En <strong>Caja del turno</strong>, busca el producto y selecciónalo. Revisa la cantidad, el total y el método de pago.</li>
          <li>Pulsa <strong>Registrar cobro</strong> y espera el mensaje de confirmación. Si aparece <strong>Reintentar cobro</strong>, usa ese botón para recuperar el mismo registro.</li>
        </ol>
      </details>

      <details>
        <summary>Guardar una medición</summary>
        <ol>
          <li>Abre <strong>Mediciones</strong>. Busca la carpeta de la persona o pulsa <strong>Agregar medición</strong> si aún no tiene una.</li>
          <li>Completa los datos. Consulta <strong>Cómo tomar las medidas</strong> si tienes dudas.</li>
          <li>Revisa el método de pago y pulsa <strong>Guardar y cobrar · Q35</strong>. Desde la ficha puedes compartir el resultado.</li>
        </ol>
      </details>
    </section>
  )
}

// Panel exclusivo para instructores (etapa 3: abrir y cerrar turno)
function PanelInstructores({ perfil, SelectorOpcion, SelectorFecha }) {
  const [mostrarMediciones, setMostrarMediciones] = useState(false)
  const [mostrarInstrucciones, setMostrarInstrucciones] = useState(false)
  const [mostrarFelynx, setMostrarFelynx] = useState(false)
  const [mostrarCaja, setMostrarCaja] = useState(false)
  const [ahora, setAhora] = useState(() => new Date())

useEffect(() => {
  const intervaloReloj = setInterval(() => {
    setAhora(new Date())
  }, 1000)

  return () => clearInterval(intervaloReloj)
}, [])
  const [turno, setTurno] = useState(null)
  const [turnoSesion, setTurnoSesion] = useState(leerTurnoSesion)
  const turnoSesionRef = useRef(turnoSesion)
  const [turnoTerminado, setTurnoTerminado] = useState(false)
  const [errorCerrarSesion, setErrorCerrarSesion] = useState('')
  const cerrandoSesion = useRef(false)
  const [error, setError] = useState('')
  const [errorAccion, setErrorAccion] = useState('')
  const [procesando, setProcesando] = useState(false)
  const [borradorVisita, setBorradorVisita] = useState(null)
  const [solicitudVisita, setSolicitudVisita] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [resultados, setResultados] = useState([])
  const [buscando, setBuscando] = useState(false)
  // Visitantes guardados que coinciden con la misma búsqueda de clientes.
  const [visitas, setVisitas] = useState({ texto: '', lista: [], error: '' })
  const [errorBusqueda, setErrorBusqueda] = useState('')
  const [seleccionado, setSeleccionado] = useState(null)
  const [registrando, setRegistrando] = useState(false)
  const hoy = useFechaGuatemala()
  const [falloAsistencia, setFalloAsistencia] = useState(null)
  const errorAsistencia = falloAsistencia?.fecha === hoy ? falloAsistencia.mensaje : ''
  function setErrorAsistencia(mensaje) {
    setFalloAsistencia(mensaje ? { fecha: hoy, mensaje } : null)
  }
  const [mensajeExito, setMensajeExito] = useState('')
  const solicitudBusqueda = useRef(0)
  const [modoOscuro, setModoOscuro] = useState(leerTemaGuardado)

  // Guarda el tema elegido (se conserva al recargar la página)
  useEffect(() => {
    localStorage.setItem(CLAVE_TEMA, modoOscuro ? 'oscuro' : 'claro')
  }, [modoOscuro])

  // Misma animación circular (View Transition) que el panel administrativo
  const cambiarTema = (evento) => {
    const rect = evento.currentTarget.getBoundingClientRect()

    document.documentElement.style.setProperty('--theme-origin-x', `${rect.left + rect.width / 2}px`)
    document.documentElement.style.setProperty('--theme-origin-y', `${rect.top + rect.height / 2}px`)

    const actualizarTema = () => {
      setModoOscuro((anterior) => !anterior)
    }

    if (document.startViewTransition) {
      document.startViewTransition(actualizarTema)
    } else {
      actualizarTema()
    }
  }

  const cerrarSesionPorTurno = useCallback(async () => {
    if (cerrandoSesion.current) return
    cerrandoSesion.current = true
    setTurnoTerminado(true)
    setErrorCerrarSesion('')
    sessionStorage.setItem(CLAVE_CIERRE_TURNO, '1')
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) throw error
    } catch {
      setErrorCerrarSesion('No se pudo completar el cierre. Revisa la conexión y reintenta.')
    } finally {
      cerrandoSesion.current = false
    }
  }, [])

  const consultarTurno = useCallback(async () => {
    const inicio = turnoSesionRef.current
    if (inicio && Date.now() >= inicio.fin) {
      await cerrarSesionPorTurno()
      return
    }
    const { data, error: errorRpc } = await supabase.rpc('turno_actual_instructor', {
      p_turno_sesion: inicio?.id ?? null
    })

    if (errorRpc) {
      console.error('Error consultando el turno:', errorRpc)
      setError(errorRpc.code === 'PGRST202'
        ? 'Hace falta aplicar en Supabase la actualización de cierre de sesión por turno.'
        : 'No se pudo consultar el turno. Revisa tu conexión a internet.')
      return
    }

    if (data?.sesion_terminada) {
      await cerrarSesionPorTurno()
      return
    }

    const actual = turnoSesionRef.current
    if (data?.turno_id && actual && String(data.turno_id) !== String(actual.id)) {
      await cerrarSesionPorTurno()
      return
    }

    const fin = Date.parse(data?.fin_sesion)
    if (data?.turno_id && Number.isFinite(fin) && (!actual || actual.fin !== fin)) {
      const limite = { id: data.turno_id, fin }
      turnoSesionRef.current = limite
      sessionStorage.setItem(CLAVE_TURNO_SESION, JSON.stringify(limite))
      setTurnoSesion(limite)
    }

    setError('')
    setTurno(data)
  }, [cerrarSesionPorTurno])

  useEffect(() => {
    if (turnoTerminado) return
    consultarTurno()
    const intervalo = setInterval(consultarTurno, 30000)
    return () => clearInterval(intervalo)
  }, [consultarTurno, turnoTerminado])

  useEffect(() => {
    if (!turnoSesion || turnoTerminado) return
    const verificar = () => {
      if (Date.now() >= turnoSesion.fin) cerrarSesionPorTurno()
    }
    const temporizador = setTimeout(verificar, Math.max(0, turnoSesion.fin - Date.now()))
    window.addEventListener('focus', verificar)
    document.addEventListener('visibilitychange', verificar)
    return () => {
      clearTimeout(temporizador)
      window.removeEventListener('focus', verificar)
      document.removeEventListener('visibilitychange', verificar)
    }
  }, [turnoSesion, turnoTerminado, cerrarSesionPorTurno])

  async function abrirTurno() {
    if (procesando) return

    setProcesando(true)
    setErrorAccion('')

    const { data, error: errorRpc } = await supabase.rpc('abrir_turno')

    if (errorRpc) {
      console.error('Error abriendo el turno:', errorRpc)
      setErrorAccion(errorRpc.message || 'No se pudo abrir el turno.')
      await consultarTurno()
    } else {
      setTurno(data)
    }

    setProcesando(false)
  }

  // Búsqueda de clientes
  useEffect(() => {
    const texto = busqueda.trim()

    if (texto.length < 2) {
      solicitudBusqueda.current += 1
      setResultados([])
      setBuscando(false)
      setErrorBusqueda('')
      return
    }

    solicitudBusqueda.current += 1
    const control = new AbortController()
    const idSolicitud = solicitudBusqueda.current
    setBuscando(true)

    const temporizador = setTimeout(async () => {
      const { data, error: errorRpc } = await supabase.rpc('buscar_clientes', {
        p_texto: texto
      }).abortSignal(control.signal)

      // Ignora respuestas de búsquedas anteriores
      if (control.signal.aborted || idSolicitud !== solicitudBusqueda.current) return

      if (errorRpc) {
        console.error('Error buscando clientes:', errorRpc)
        setErrorBusqueda('No se pudo buscar. Revisa tu conexión a internet.')
        setResultados([])
      } else {
        setErrorBusqueda('')
        const clientes = Array.isArray(data) ? data : []
        setResultados(clientes)
        // Al comenzar una renovación programada, Supabase devuelve el nuevo vencimiento.
        setSeleccionado(actual => actual?.renovacion_programada <= hoy
          ? clientes.find(c => c.id === actual.id) ?? null
          : actual)
      }

      setBuscando(false)
    }, 90)

    return () => { clearTimeout(temporizador); control.abort() }
  }, [busqueda, hoy])

  // La misma barra busca visitantes guardados (solo si el texto tiene letras).
  useEffect(() => {
    const texto = busqueda.trim().replace(/\s+/g, ' ')
    if (texto.length < 2 || !/\p{L}/u.test(texto)) return
    const control = new AbortController()
    const temporizador = setTimeout(async () => {
      const { data, error: errorRpc } = await supabase.rpc('buscar_visitantes', { p_texto: texto })
        .abortSignal(control.signal)
      if (control.signal.aborted) return
      setVisitas({ texto, lista: errorRpc ? [] : data || [],
        error: errorRpc ? 'No se pudieron buscar los visitantes. Revisa tu conexión a internet.' : '' })
    }, 90)
    return () => { clearTimeout(temporizador); control.abort() }
  }, [busqueda])
  const visitantesEncontrados = visitas.texto === busqueda.trim().replace(/\s+/g, ' ') ? visitas.lista : []
  const errorVisitantes = visitas.texto === busqueda.trim().replace(/\s+/g, ' ') ? visitas.error : ''

  // El mensaje de éxito desaparece solo
  useEffect(() => {
    if (!mensajeExito) return
    const temporizador = setTimeout(() => setMensajeExito(''), 5000)
    return () => clearTimeout(temporizador)
  }, [mensajeExito])

  async function registrarAsistencia() {
    if (registrando || !seleccionado || estadoEnRecepcion(seleccionado, fechaGuatemala()) !== 'vigente') return

    setRegistrando(true)
    setErrorAsistencia('')
    setMensajeExito('')

    const { data, error: errorRpc } = await supabase.rpc('registrar_asistencia', {
      p_cliente_id: seleccionado.id
    })

    if (errorRpc) {
      console.error('Error registrando la asistencia:', errorRpc)
      setErrorAsistencia(errorRpc.message?.includes('Ya tiene registrada una asistencia hoy')
        ? 'Este cliente ya registró su asistencia hoy en otro turno. Para permitirle ingresar nuevamente, debe pagar una visita de Q15.'
        : errorRpc.message || 'No se pudo registrar la asistencia.')
    } else {
      setMensajeExito(`Asistencia registrada: ${data?.cliente || seleccionado.nombre}`)
      setSeleccionado(null)
      setBusqueda('')
      setResultados([])
    }

    await consultarTurno()
    setRegistrando(false)
  }

  function seleccionarCliente(cliente) {
    setSeleccionado(cliente)
    setErrorAsistencia('')
    setMensajeExito('')
  }

  const estadoSeleccionado = seleccionado ? estadoEnRecepcion(seleccionado, hoy) : null
  const renovacionProgramada = seleccionado?.renovacion_programada
  const pagoAnticipado = estadoSeleccionado === 'vigente'
  const asistenciaDuplicada = errorAsistencia?.includes('ya registró su asistencia hoy')

  if (turnoTerminado) {
    return <PantallaAcceso titulo="Turno terminado"
      mensaje={errorCerrarSesion || 'Cerrando sesión para el relevo…'}
      onReintentar={errorCerrarSesion ? cerrarSesionPorTurno : undefined} />
  }

  return (
    <div className={`pi-pantalla ${modoOscuro ? 'pi-oscuro' : ''}`}>
      <header className="pi-encabezado">
        <div>
          <p className="pi-marca">ZONA FITNESS CLUB</p>
          <small className="pi-lema">Donde empieza tu cambio</small>
        </div>
        <div className="pi-reloj">
  <span className="pi-reloj-hora">
    {ahora.toLocaleTimeString('es-GT', {
      timeZone: 'America/Guatemala',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    })}
  </span>

  <span className="pi-reloj-fecha">
    {ahora.toLocaleDateString('es-GT', {
      timeZone: 'America/Guatemala',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    })}
  </span>
</div>
        <div className="pi-usuario">
          <button
            type="button"
            className="pi-tema"
            onClick={cambiarTema}
            title={modoOscuro ? 'Activar modo claro' : 'Activar modo oscuro'}
            aria-label={modoOscuro ? 'Activar modo claro' : 'Activar modo oscuro'}
          >
            {modoOscuro ? <Sun size={20} /> : <Moon size={20} />}
          </button>
          <span className="pi-usuario-nombre">{perfil.nombre_completo}</span>
          <span className="pi-avatar">{perfil.nombre_completo.trim().charAt(0).toUpperCase()}</span>
          <button
            type="button"
            className="pi-boton pi-boton-secundario"
            onClick={() => supabase.auth.signOut({ scope: 'local' })}
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      <main className="pi-contenido">
        <nav className="pi-navegacion d-none d-lg-flex" aria-label="Panel del instructor">
          <button type="button" aria-pressed={!mostrarMediciones && !mostrarInstrucciones && !mostrarFelynx && !mostrarCaja}
            className={`pi-boton ${!mostrarMediciones && !mostrarInstrucciones && !mostrarFelynx && !mostrarCaja ? 'pi-boton-primario' : 'pi-boton-secundario'}`}
            onClick={() => { setMostrarMediciones(false); setMostrarInstrucciones(false); setMostrarFelynx(false); setMostrarCaja(false) }}>Asistencia y caja</button>
          <button type="button" aria-pressed={mostrarMediciones && !mostrarInstrucciones && !mostrarFelynx && !mostrarCaja}
            className={`pi-boton ${mostrarMediciones && !mostrarInstrucciones && !mostrarFelynx && !mostrarCaja ? 'pi-boton-primario' : 'pi-boton-secundario'}`}
            onClick={() => { setMostrarMediciones(true); setMostrarInstrucciones(false); setMostrarFelynx(false); setMostrarCaja(false) }}>Mediciones</button>
          <button type="button" aria-pressed={mostrarInstrucciones}
            className={`pi-boton ${mostrarInstrucciones ? 'pi-boton-primario' : 'pi-boton-secundario'}`}
            onClick={() => { setMostrarInstrucciones(true); setMostrarFelynx(false); setMostrarCaja(false) }}>Instrucciones</button>
          <button type="button" aria-pressed={mostrarFelynx}
            className={`pi-boton ${mostrarFelynx ? 'pi-boton-primario' : 'pi-boton-secundario'}`}
            onClick={() => { setMostrarFelynx(true); setMostrarInstrucciones(false); setMostrarCaja(false) }}>Accesorios fitness</button>
          <button type="button" aria-pressed={mostrarCaja}
            className={`pi-boton ${mostrarCaja ? 'pi-boton-primario' : 'pi-boton-secundario'}`}
            onClick={() => { setMostrarCaja(true); setMostrarInstrucciones(false); setMostrarFelynx(false) }}>Cierre de caja</button>
        </nav>
        <BarraInferior etiqueta="Panel del instructor" items={[
          { clave: 'asistencia', etiqueta: 'Asistencia', titulo: 'Asistencia y caja', Icono: UserCheck, activo: !mostrarMediciones && !mostrarInstrucciones && !mostrarFelynx && !mostrarCaja,
            alPulsar: () => { setMostrarMediciones(false); setMostrarInstrucciones(false); setMostrarFelynx(false); setMostrarCaja(false); window.scrollTo(0, 0) } },
          { clave: 'mediciones', etiqueta: 'Mediciones', Icono: Ruler, activo: mostrarMediciones && !mostrarInstrucciones && !mostrarFelynx && !mostrarCaja,
            alPulsar: () => { setMostrarMediciones(true); setMostrarInstrucciones(false); setMostrarFelynx(false); setMostrarCaja(false); window.scrollTo(0, 0) } },
          { clave: 'instrucciones', etiqueta: 'Guía', titulo: 'Instrucciones', Icono: BookOpen, activo: mostrarInstrucciones,
            alPulsar: () => { setMostrarInstrucciones(true); setMostrarFelynx(false); setMostrarCaja(false); window.scrollTo(0, 0) } },
          { clave: 'accesorios', etiqueta: 'Accesorios', titulo: 'Accesorios fitness', Icono: ShoppingBag, activo: mostrarFelynx && !mostrarInstrucciones,
            alPulsar: () => { setMostrarFelynx(true); setMostrarInstrucciones(false); setMostrarCaja(false); window.scrollTo(0, 0) } },
          { clave: 'caja', etiqueta: 'Caja', titulo: 'Cierre de caja', Icono: Vault, activo: mostrarCaja,
            alPulsar: () => { setMostrarCaja(true); setMostrarInstrucciones(false); setMostrarFelynx(false); window.scrollTo(0, 0) } }
        ]} />
        {mostrarInstrucciones && <InstruccionesInstructores />}
        <div hidden={mostrarMediciones || mostrarInstrucciones || mostrarFelynx || mostrarCaja} className="pi-operacion-turno">
        <div className="pi-pagina-titulo">
          <h1>Asistencia</h1>
          <p>Registra asistencias y cobros con tu cuenta en el turno activo.</p>
        </div>

        <section className="pi-tarjeta">
          <p className="pi-etiqueta">Turno actual</p>

          {error && <p className="pi-error">{error}</p>}

          {!error && !turno && <p className="pi-texto">Consultando turno...</p>}

          {!error && turno?.fuera_de_horario && (
            <>
              <h1 className="pi-titulo">Fuera de horario</h1>
              <p className="pi-texto">
                Lunes a viernes: 5:00 a. m. a 10:00 p. m. Sábado: 6:00 a. m. a 9:00 p. m. Domingo: cerrado.
              </p>
            </>
          )}

          {!error && turno && !turno.fuera_de_horario && (
            <>
              <h1 className="pi-titulo">{turno.nombre}</h1>
              <p className="pi-texto">
                {formatearHora(turno.hora_inicio)} a {formatearHora(turno.hora_fin)}
              </p>
              <span className={`pi-estado pi-estado-${turno.estado}`}>
                {ETIQUETAS_ESTADO[turno.estado] || turno.estado}
              </span>

              {errorAccion && <p className="pi-error">{errorAccion}</p>}

              {turno.estado === 'pendiente' && (
                <button
                  type="button"
                  className="pi-boton pi-boton-primario pi-boton-grande"
                  onClick={abrirTurno}
                  disabled={procesando}
                >
                  {procesando ? 'Abriendo turno...' : 'Abrir turno'}
                </button>
              )}

              {turno.estado === 'abierto' && (
                <>
                  <div className="pi-datos">
                    <div className="pi-dato">
                      <p className="pi-dato-etiqueta">Abierto por</p>
                      <p className="pi-dato-valor">{turno.abierto_por}</p>
                    </div>
                    <div className="pi-dato">
                      <p className="pi-dato-etiqueta">Hora de apertura</p>
                      <p className="pi-dato-valor">{formatearHoraRegistro(turno.abierto_en)}</p>
                    </div>
                    <div className="pi-dato">
                      <p className="pi-dato-etiqueta">Asistencias</p>
                      <p className="pi-dato-valor">{turno.total_asistencias}</p>
                    </div>
                  </div>

                  <p className="pi-texto">
                    {turno.es_mio ? 'Registras' : 'Compartes este turno y registras'} con la cuenta de <strong>{perfil.nombre_completo}</strong>.
                  </p>

                  {turno.reabierto_por && <p className="pi-texto">
                    Reabierto por <strong>{turno.reabierto_por}</strong> · {formatearHoraRegistro(turno.reabierto_en)}
                  </p>}
                  <p className="pi-texto">Al terminar tu apoyo, cierra tu sesión. El turno sigue abierto para el equipo.</p>
                </>
              )}

              {turno.estado === 'cerrado' && (
                <div className="pi-datos">
                  <div className="pi-dato">
                    <p className="pi-dato-etiqueta">Hora de cierre</p>
                    <p className="pi-dato-valor">{formatearHoraRegistro(turno.cerrado_en)}</p>
                  </div>
                  <div className="pi-dato">
                    <p className="pi-dato-etiqueta">Asistencias</p>
                    <p className="pi-dato-valor">{turno.total_asistencias}</p>
                  </div>
                </div>
              )}
            </>
          )}
        </section>

        {!error && turno && !turno.fuera_de_horario && turno.estado !== 'abierto' && (
          <section className="pi-tarjeta pi-seccion">
            <p className="pi-etiqueta">Registrar asistencia</p>
            <p className="pi-texto">
              {turno.estado === 'pendiente'
                ? 'Abre el turno para comenzar a registrar asistencias.'
                : 'El turno está cerrado. Ya no se pueden registrar asistencias.'}
            </p>
          </section>
        )}

        {!error && turno?.estado === 'abierto' && (
          <section className="pi-tarjeta pi-seccion">
            <p className="pi-etiqueta">Registrar asistencia</p>

            {mensajeExito && <p className="pi-exito">{mensajeExito}</p>}

            {borradorVisita ? (
              <form className="caja-visita-asistencia" onSubmit={evento => {
                evento.preventDefault()
                const nombre = borradorVisita.nombre.trim().replace(/\s+/g, ' ')
                if (!borradorVisita.id && !nombreVisitanteValido.test(nombre)) return
                setSolicitudVisita({ ...borradorVisita, nombre })
                setBorradorVisita(null)
              }}>
                <Visitante enAsistencia valor={borradorVisita} cambiar={setBorradorVisita} />
                <div className="caja-acciones-visita">
                  <button type="button" className="pi-boton pi-boton-secundario" onClick={() => setBorradorVisita(null)}>Volver a asistencia</button>
                  <button type="submit" className="pi-boton pi-boton-primario"
                    disabled={!borradorVisita.id && !nombreVisitanteValido.test(borradorVisita.nombre.trim().replace(/\s+/g, ' '))}>
                    Agregar a la cuenta
                  </button>
                </div>
              </form>
            ) : <>
            <input
              type="search"
              className="pi-buscador"
              placeholder="Buscar por nombre, apellido o teléfono"
              value={busqueda}
              onChange={evento => {
                const campo = evento.currentTarget
                const posicion = campo.selectionStart
                const capitalizar = texto => texto.replace(/(^|[^\p{L}\p{M}\p{N}])(\p{L})/gu,
                  (_, separador, inicial) => separador + inicial.toLocaleUpperCase('es-GT'))
                const valor = capitalizar(campo.value)
                if (valor !== campo.value) {
                  const cursor = posicion === null ? null : capitalizar(campo.value.slice(0, posicion)).length
                  campo.value = valor
                  if (cursor !== null) campo.setSelectionRange(cursor, cursor)
                }
                setBusqueda(valor)
                setSeleccionado(null)
                setErrorAsistencia('')
              }}
              autoComplete="off"
            />

            {errorBusqueda && <p className="pi-error">{errorBusqueda}</p>}

            {buscando && <p className="pi-texto">Buscando...</p>}

            {errorVisitantes && <p className="pi-error">{errorVisitantes}</p>}

            {!buscando && !errorBusqueda && busqueda.trim().length >= 2 && resultados.length === 0 && visitantesEncontrados.length === 0 && (
              <p className="pi-texto">No se encontraron clientes ni visitantes con ese dato.</p>
            )}

            {!seleccionado && <EntradaSinFicha key={turno.turno_id} turno={turno.turno_id} />}
            {!seleccionado && <RenovarRecepcion turno={turno.turno_id} operador={perfil.id} SelectorOpcion={SelectorOpcion}
              nombreInicial={!buscando && resultados.length === 0 && /\p{L}/u.test(busqueda) ? busqueda.trim() : ''}
              onCobro={registro => {
                setSeleccionado({ id: registro.clienteId, nombre: registro.nombreCliente, telefono: registro.telefonoCliente,
                  activo: true, vigente: true, vencimiento: registro.fechaFin })
                setMensajeExito('Cliente inscrito y pago registrado. El recibo quedó pendiente en Administración.')
                consultarTurno()
              }} />}

            {!seleccionado && resultados.length > 0 && (
              <ul className="pi-lista">
                {resultados.map(cliente => {
                  const estado = estadoEnRecepcion(cliente, hoy)

                  return (
                    <li key={cliente.id}>
                      <button
                        type="button"
                        className="pi-cliente"
                        onClick={() => seleccionarCliente(cliente)}
                      >
                        <span className="pi-cliente-icono"><Users size={22} /></span>
                        <span className="pi-cliente-datos">
                          <strong>{cliente.nombre}</strong>
                          <small>{cliente.telefono || 'Sin teléfono'}</small>
                        </span>
                        <span className={`pi-insignia pi-insignia-${estado}`}>
                          {ETIQUETAS_CLIENTE[estado]}
                        </span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}

            {!seleccionado && visitantesEncontrados.length > 0 && (
              <ul className="pi-lista pi-lista-visitantes" aria-label="Visitantes guardados">
                {visitantesEncontrados.map(persona => (
                  <li key={persona.id}>
                    <button
                      type="button"
                      className="pi-cliente"
                      onClick={() => {
                        setSolicitudVisita({ ...persona })
                        setMensajeExito(`${persona.nombre} se agregó como visita a la cuenta. Cóbrala en la caja.`)
                        setBusqueda('')
                        setResultados([])
                      }}
                    >
                      <span className="pi-cliente-icono"><UserRound size={22} /></span>
                      <span className="pi-cliente-datos">
                        <strong>{persona.nombre}</strong>
                        <small>Visitante · {persona.visitas_cobradas} {Number(persona.visitas_cobradas) === 1 ? 'visita' : 'visitas'}</small>
                      </span>
                      <span className="pi-insignia pi-insignia-visita">Agregar visita</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {!seleccionado && !buscando && !errorBusqueda && resultados.length === 0
              && busqueda.trim().length >= 2 && /\p{L}/u.test(busqueda) && (
              <button type="button" className="pi-boton pi-boton-primario caja-acceso-visita pi-agregar-cliente"
                onClick={() => setBorradorVisita({ nombre: busqueda.trim().replace(/\s+/g, ' ') })}>
                <UserPlus size={18} aria-hidden="true" /> Agregar cliente
              </button>
            )}

            {seleccionado && (
              <div className="pi-verificacion">
                <p className="pi-dato-etiqueta">Verificación del cliente</p>
                <h2 className="pi-titulo pi-titulo-cliente">{seleccionado.nombre}</h2>
                <div className="pi-datos">
                  <div className="pi-dato">
                    <p className="pi-dato-etiqueta">Membresía</p>
                    <p className="pi-dato-valor">
                      <span className={`pi-insignia pi-insignia-${estadoSeleccionado}`}>
                        {ETIQUETAS_CLIENTE[estadoSeleccionado]}
                      </span>
                    </p>
                  </div>
                  <div className="pi-dato">
                    <p className="pi-dato-etiqueta">Vencimiento</p>
                    <p className="pi-dato-valor">{formatearFechaCorta(seleccionado.vencimiento)}</p>
                  </div>
                </div>

                {errorAsistencia && (asistenciaDuplicada
                  ? <div className="pi-alerta pi-asistencia-duplicada" role="alert">
                    <strong>Asistencia de hoy ya registrada</strong>
                    <span>{errorAsistencia}</span>
                    <PagarVisitaCliente
                      key={`${turno.turno_id}:${seleccionado.id}:segunda-visita`}
                      cliente={seleccionado} operador={perfil.id} turno={turno.turno_id} esSegundaVisita
                      onCobro={() => {
                        setMensajeExito(`Visita de Q15 pagada para ${seleccionado.nombre}. Puede ingresar nuevamente.`)
                        setSeleccionado(null)
                        setBusqueda('')
                        setResultados([])
                        consultarTurno()
                        avisarVentaRegistrada(true)
                      }} />
                  </div>
                  : <p className="pi-error">{errorAsistencia}</p>)}

                {estadoSeleccionado === 'vigente' && !asistenciaDuplicada ? (
                  <button
                    type="button"
                    className="pi-boton pi-boton-primario pi-boton-grande"
                    onClick={registrarAsistencia}
                    disabled={registrando}
                  >
                    {registrando ? 'Registrando...' : 'Registrar asistencia'}
                  </button>
                ) : (
                  <p className="pi-alerta">
                    {estadoSeleccionado === 'inactivo'
                      ? 'El cliente está inactivo. Reactiva su membresía para registrar su asistencia.'
                      : estadoSeleccionado === 'pendiente'
                        ? 'La membresía todavía no tiene vigencia. Consulta la fecha de inicio con administración.'
                        : `La membresía venció el ${formatearFechaCorta(seleccionado.vencimiento)}. Puedes renovar o cobrar una visita de Q15.`}
                  </p>
                )}

                {estadoSeleccionado === 'vencida' && <PagarVisitaCliente
                  key={`${turno.turno_id}:${seleccionado.id}`} cliente={seleccionado} operador={perfil.id} turno={turno.turno_id}
                  onCobro={() => {
                    setMensajeExito(`Visita de Q15 pagada y asistencia registrada: ${seleccionado.nombre}`)
                    setSeleccionado(null)
                    setBusqueda('')
                    setResultados([])
                    consultarTurno()
                    avisarVentaRegistrada(true)
                  }} />}

                {renovacionProgramada && <p className="pi-alerta" role="status">
                  Renovación programada para el {formatearFechaCorta(renovacionProgramada)}.
                </p>}

                {(renovacionProgramada || ['vencida', 'inactivo', 'vigente'].includes(estadoSeleccionado)) &&
                  <RenovarRecepcion key={seleccionado.id}
                    cliente={seleccionado} turno={turno.turno_id} operador={perfil.id} SelectorOpcion={SelectorOpcion}
                    anticipado={pagoAnticipado} bloqueado={Boolean(renovacionProgramada)}
                    onCobro={registro => {
                      const programada = registro.fechaInicio > fechaGuatemala() ? registro.fechaInicio : null
                      const actualizado = {
                        ...seleccionado, activo: true, vigente: programada ? seleccionado.vigente : true,
                        vencimiento: programada ? registro.vigenciaActualHasta || seleccionado.vencimiento : registro.fechaFin,
                        renovacion_programada: programada
                      }
                      setSeleccionado(actual => actual?.id === seleccionado.id ? actualizado : actual)
                      setResultados(actuales => actuales.map(cliente => cliente.id === actualizado.id ? actualizado : cliente))
                      setMensajeExito(registro.pagoAnticipado
                        ? 'Pago anticipado registrado. El recibo quedó pendiente en Administración.'
                        : 'Pago registrado. El recibo quedó pendiente en Administración.')
                      consultarTurno()
                    }} />}

                <button
                  type="button"
                  className="pi-boton pi-boton-secundario pi-boton-grande"
                  onClick={() => setSeleccionado(null)}
                  disabled={registrando}
                >
                  Volver a los resultados
                </button>
              </div>
            )}
            </>}
          </section>
        )}
        <CajaTurno operador={perfil.id} turnoId={!error && turno?.estado === 'abierto' ? turno.turno_id : null}
          solicitud={solicitudVisita} alCobrar={consultarTurno} SelectorOpcion={SelectorOpcion} />
        </div>
        {mostrarFelynx && <FelynxInstructor SelectorOpcion={SelectorOpcion} turnoId={!error && turno?.estado === 'abierto' ? turno.turno_id : null} />}
        {mostrarCaja && <CajaRecepcion />}
        {mostrarMediciones && <div hidden={mostrarInstrucciones || mostrarFelynx || mostrarCaja}>
          <div className={modoOscuro ? 'pi-mediciones dark-mode' : 'pi-mediciones'}>
            <Mediciones operador={perfil.id} turnoId={!error && turno?.estado === 'abierto' ? turno.turno_id : null} clientes={[]} SelectorOpcion={SelectorOpcion} SelectorFecha={SelectorFecha} />
          </div>
        </div>}
      </main>

    </div>
  )
}

export default PanelInstructores
