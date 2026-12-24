import { corregirApellidosConocidos } from './apellidosConocidos'
import { normalizarBusqueda } from './busquedaSinTildes'
import { TareasInicio } from './EntradasPendientes'
import CierreEfectivo from './CierreEfectivo'
import FamiliasClientes from './FamiliasClientes'
import { tipoPaqueteNavidad, precioNavidad, promocionDisponible, registrarPaquete } from './promocionNavidad'
import {
  CUOTA_INSCRIPCION, PRECIO_MENSUAL, PRECIO_QUINCENAL, TIPO_PROMOCION_INSCRIPCION,
  asegurarPromocionesSistema, calcularImporteMembresia, esPromocionInscripcion, estadoVigencia,
  fechaGuatemala, precioEspecialDe, promocionInscripcionVigente, registroPromocionInscripcion,
  validarPrecioEspecial
} from './reglasPrecios'
import { TarjetaPromocion, Notificaciones } from './ComponentesUI'
import { useNotificaciones } from './useNotificaciones'
import Mediciones from './Mediciones'
import CorteCaja from './CorteCaja'
import { CajaAdmin } from './CajaDiaria'
import { cargarReporteMensual, cargarVentasCajaDelMes, resumirAsistencia } from './datosReporteMensual'
import { useFechaGuatemala } from './useFechaGuatemala'
import { calcularVencimiento, membresiaVigente, calcularCicloMensual, diaDelMes, sumarMesesCalendario } from './vigenciaMembresia'
import { Fragment, useState, useEffect, useRef, useCallback } from 'react'
import {
  LayoutDashboard, Users, CalendarCheck, CreditCard, Ruler,
  BarChart3, Plus, Search, CalendarDays, ChevronLeft,
  ChevronRight, ChevronDown, Check, Trash2, X,
  AlertTriangle, Tag, Pencil, RefreshCw, UserX,
  UserCheck, History, MessageCircle, Bell, Settings,
  Clock, Wallet, Menu, Droplet, Package, Landmark, UserCog, LayoutGrid, Receipt, Vault
} from 'lucide-react'
import { BarraInferior, HojaOpciones } from './BarraInferior'
import {
  // Conserva todos tus iconos actuales
  Moon,
  Sun
} from 'lucide-react'

import './App.css'
import './PanelMovil.css'
import { supabase } from './supabase'
import PanelInstructores, { CLAVE_CIERRE_TURNO, CLAVE_TURNO_SESION, PantallaAcceso } from './PanelInstructores'
import VisitasAdmin from './VisitasAdmin'
import AsistenciaAdmin from './AsistenciaAdmin'
import GestionEmpleados from './GestionEmpleados'
import Finanzas from './Finanzas'
import CajaTurno from './CajaTurno'
import { identificadorACorreo } from './identificadorAcceso'
// CONFIGURACIÓN DE EMAILJS
const EMAILJS_SERVICE_ID = 'service_hqfkepk'
const EMAILJS_TEMPLATE_ID = 'template_6rqaj9g'
const EMAILJS_PUBLIC_KEY = 'PMdHSL_neEKHEKyXH'

const PRODUCTOS_BASE_VENTAS = [
  { id: 'base-visitas', tipo: 'base', clave: 'visitas', nombre: 'Visitas', detalle: 'Entradas al gimnasio', precio: 15, icono: 'Users', activo: true },
  { id: 'base-agua', tipo: 'base', clave: 'agua', nombre: 'Botellas de agua', detalle: 'Unidades vendidas', precio: 8, icono: 'Package', activo: true },
  { id: 'base-proteina', tipo: 'base', clave: 'proteina', nombre: 'Scoop de proteína', detalle: 'Porciones vendidas', precio: 13, icono: 'Package', activo: true },
  { id: 'base-creatina', tipo: 'base', clave: 'creatina', nombre: 'Scoop de creatina', detalle: 'Porciones vendidas', precio: 5, icono: 'Package', activo: true }
]

function obtenerNombreCorto(nombre) {
  return String(nombre || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).join(' ')
}

function obtenerFecha() {
  const fecha = new Date()
  return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`
}
// Poner mayúscula inicial en cada palabra de un nombre
function convertirNombre(texto) {
  return corregirApellidosConocidos(texto).replace(/(^|\s)(\p{L})/gu,
    (_, espacio, letra) => espacio + letra.toLocaleUpperCase('es-GT'))
}

function nombreClienteCompleto(nombre, minimoPalabras = 3) {
  const palabras = nombre.split(' ')
  return palabras.length >= minimoPalabras && palabras.every(palabra => /^\p{L}[\p{L}\p{M}]*([’'-]\p{L}[\p{L}\p{M}]*)*$/u.test(palabra))
}

// Poner mayúscula al inicio de cada oración
function convertirOraciones(texto) {
  return texto.replace(/(^\s*[a-záéíóúüñ]|[.!?]\s+[a-záéíóúüñ])/g, letra =>
    letra.toUpperCase()
  )
}
function obtenerSaludo() {
  const hora = new Date().getHours()
  if (hora >= 5 && hora < 12) return 'Buenos días'
  if (hora >= 12 && hora < 19) return 'Buenas tardes'
  return 'Buenas noches'
}

function formatearFecha(fecha) {
  if (!fecha) return ''
  const [anio, mes, dia] = fecha.split('-')
  return `${dia}/${mes}/${anio}`
}

function esConceptoMembresia(concepto) {
  return /^(mensual|quincenal|membres[ií]a|renovaci[oó]n|reactivaci[oó]n|inscripci[oó]n|paquete navideño)/i.test(String(concepto || '').trim())
}

function sumaMembresiasEnVentaCaja(venta) {
  return (venta.ventas_detalle || [])
    .filter(linea => esConceptoMembresia(linea.nombre))
    .reduce((total, linea) => total + Number(linea.subtotal || 0), 0)
}

function sumarDias(fecha, cantidad) {
  if (!fecha) return ''
  const nuevaFecha = new Date(`${fecha}T12:00:00`)
  nuevaFecha.setDate(nuevaFecha.getDate() + cantidad)
  return `${nuevaFecha.getFullYear()}-${String(nuevaFecha.getMonth() + 1).padStart(2, '0')}-${String(nuevaFecha.getDate()).padStart(2, '0')}`
}

function diferenciaDias(fechaDesde, fechaHasta) {
  const desde = new Date(`${fechaDesde}T12:00:00`)
  const hasta = new Date(`${fechaHasta}T12:00:00`)
  return Math.round((hasta - desde) / 86400000)
}

function obtenerHistorial(cliente) {
  if (cliente.historialMembresias?.length || cliente.eliminado) return cliente.historialMembresias || []

  return [{
    id: `inicial-${cliente.id}`,
    fechaInicio: cliente.fechaInicio,
    fechaFin: cliente.vencimiento,
    tipo: cliente.tipo,
    precio: cliente.precio,
    metodoPago: cliente.metodoPago,
    promocion: cliente.promocion || '',
    fechaPago: cliente.fechaInicio,
    modalidad: 'Inscripción inicial'
  }]
}

function obtenerUltimaMembresia(cliente) {
  const historial = obtenerHistorial(cliente)
  return historial[historial.length - 1]
}

// RECIBOS DIGITALES DE PAGO
function obtenerSiguienteNumeroRecibo(clientes) {
  let mayor = 0

  clientes.forEach(cliente => {
    ;(cliente.historialMembresias || []).forEach(registro => {
      const numero = Number(registro.numeroRecibo)
      if (Number.isFinite(numero) && numero > mayor) mayor = numero
    })
  })

  return mayor + 1
}

function formatearNumeroRecibo(numero) {
  return String(numero).padStart(6, '0')
}

function obtenerConceptoRecibo(registro) {
  const inscripcion = registro.promocionInscripcion && Number(registro.promocionInscripcion.cuotaCobrada ?? 0) === 0
    ? 'Inscripción gratis + ' : 'Inscripción + '
  if (registro.tipo === tipoPaqueteNavidad) {
    return `${registro.incluyeInscripcion ? inscripcion : ''}Paquete navideño · 3 meses · 20 % de descuento`
  }
  if (registro.incluyeInscripcion) {
    return `${inscripcion}${registro.tipo === 'Quincenal' ? 'Quincena' : 'Mensualidad'}`
  }
  if (registro.tipo === 'Quincenal') return 'Quincena'
  if (registro.tipo === 'Mensual') return 'Mensualidad'
  return registro.tipo || 'Membresía'
}

async function crearImagenRecibo(registro, nombreCliente) {
  const AMARILLO = '#FFD400'
  const FUENTE = 'Montserrat, Arial, sans-serif'
  const ancho = 900
  const alto = 1360

  try {
    await Promise.all([
      document.fonts.load(`800 40px ${FUENTE}`),
      document.fonts.load(`600 30px ${FUENTE}`)
    ])
  } catch {
    // Si la fuente no carga, se usa Arial y el recibo se genera igual
  }

  const lienzo = document.createElement('canvas')
  lienzo.width = ancho
  lienzo.height = alto
  const ctx = lienzo.getContext('2d')

  function texto(contenido, x, y, tamano, peso, color, alineacion = 'left', anchoMaximo = 740) {
    let tamanoFinal = tamano
    ctx.font = `${peso} ${tamanoFinal}px ${FUENTE}`
    while (ctx.measureText(contenido).width > anchoMaximo && tamanoFinal > 16) {
      tamanoFinal -= 1
      ctx.font = `${peso} ${tamanoFinal}px ${FUENTE}`
    }
    ctx.fillStyle = color
    ctx.textAlign = alineacion
    ctx.fillText(contenido, x, y)
  }

  // Fondo y barra superior
  ctx.fillStyle = '#0A0A0A'
  ctx.fillRect(0, 0, ancho, alto)
  ctx.fillStyle = AMARILLO
  ctx.fillRect(0, 0, ancho, 16)

  // Encabezado
  texto('ZONA FITNESS CLUB', ancho / 2, 150, 56, 800, AMARILLO, 'center')
  ctx.fillStyle = AMARILLO
  ctx.fillRect(ancho / 2 - 150, 185, 300, 4)
  texto('RECIBO DE PAGO', ancho / 2, 270, 38, 800, '#FFFFFF', 'center')
  texto(`RECIBO No. ${formatearNumeroRecibo(registro.numeroRecibo)}`, ancho / 2, 325, 28, 600, '#BDBDBD', 'center')

  // Datos del pago
  // Cliente nuevo: se muestra la fecha de inscripción. Renovación: la fecha de pago.
  const esInscripcion = registro.modalidad === 'Inscripción inicial'
  const filas = [
    ['CLIENTE', nombreCliente],
    ['CONCEPTO', registro.pagoAnticipado
      ? `${obtenerConceptoRecibo(registro)} · Pago anticipado` : obtenerConceptoRecibo(registro)],
    esInscripcion && registro.tipo !== tipoPaqueteNavidad
      ? ['FECHA DE INSCRIPCIÓN', formatearFecha(registro.fechaInicio)]
      : ['FECHA DE PAGO', formatearFecha(registro.fechaPago || registro.fechaInicio)],
    ['VIGENCIA', `${formatearFecha(registro.fechaInicio)} al ${formatearFecha(registro.fechaFin)}`]
  ]
  if (registro.metodoPago) filas.push(['MÉTODO DE PAGO', registro.metodoPago])

  filas.forEach(([etiqueta, valor], indice) => {
    const y = 420 + indice * (registro.metodoPago ? 100 : 120)
    texto(etiqueta, 80, y, 22, 600, AMARILLO)
    texto(valor, 80, y + 46, 34, 600, '#FFFFFF')
  })

  // Monto destacado
  ctx.strokeStyle = AMARILLO
  ctx.lineWidth = 4
  ctx.beginPath()
  ctx.roundRect(80, 900, 740, 170, 18)
  ctx.stroke()
  texto(`Q${Number(registro.precio || 0).toFixed(2)}`, ancho / 2, 1012, 100, 800, AMARILLO, 'center', 680)

  // Estado del pago
  ctx.fillStyle = AMARILLO
  ctx.beginPath()
  ctx.roundRect(ancho / 2 - 190, 1100, 380, 70, 35)
  ctx.fill()
  texto('PAGO RECIBIDO', ancho / 2, 1146, 30, 800, '#0A0A0A', 'center')

  // Mensaje final
  texto('Gracias por formar parte de Zona Fitness Club.', ancho / 2, 1245, 26, 600, '#FFFFFF', 'center')
  texto('Donde empieza tu cambio.', ancho / 2, 1295, 28, 800, AMARILLO, 'center')

  return new Promise((resolver, rechazar) => {
    lienzo.toBlob(
      blob => (blob ? resolver(blob) : rechazar(new Error('No se pudo crear la imagen'))),
      'image/png'
    )
  })
}

function SelectorOpcion({ value, options, onChange, placeholder, disabled = false }) {
  const [abierto, setAbierto] = useState(false)
  const selectorRef = useRef(null)
  const opciones = options.map(opcion => typeof opcion === 'string' ? { value: opcion, label: opcion } : opcion)
  const seleccion = opciones.find(opcion => opcion.value === value)
  const menuAbierto = abierto && !disabled

  useEffect(() => {
    function detectarClickFuera(evento) {
      if (selectorRef.current && !selectorRef.current.contains(evento.target)) {
        setAbierto(false)
      }
    }
    document.addEventListener('pointerdown', detectarClickFuera)
    return () => document.removeEventListener('pointerdown', detectarClickFuera)
  }, [])

  useEffect(() => {
    if (disabled) setAbierto(false)
  }, [disabled])

  return (
    <div className="custom-select" ref={selectorRef}>
      <button
        type="button"
        className={`custom-select-trigger ${menuAbierto ? 'select-open' : ''}`}
        disabled={disabled}
        aria-expanded={menuAbierto}
        onClick={() => setAbierto(!abierto)}
      >
        <span>{seleccion?.label ?? (value || placeholder)}</span>
        <ChevronDown size={17} className={menuAbierto ? 'select-chevron rotated' : 'select-chevron'} />
      </button>

      {menuAbierto && (
        <div className="custom-select-options">
          {opciones.map(opcion => (
            <button
              type="button"
              key={opcion.value}
              className={`custom-select-option ${value === opcion.value ? 'option-selected' : ''}`}
              onClick={() => {
                onChange(opcion.value)
                setAbierto(false)
              }}
            >
              <span>{opcion.label}</span>
              {value === opcion.value && <Check size={16} />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}


function SelectorMes({ value, onChange }) {
  const fechaActual = obtenerFecha().slice(0, 7)
  const [abierto, setAbierto] = useState(false)
  const [anioVisible, setAnioVisible] = useState(() =>
    Number((value || fechaActual).slice(0, 4))
  )
  const selectorRef = useRef(null)

  const nombresMeses = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ]
  const mesSeleccionado = value ? Number(value.slice(5, 7)) - 1 : -1
  const nombreMes = value
    ? new Date(Number(value.slice(0, 4)), mesSeleccionado, 1)
        .toLocaleDateString('es-GT', { month: 'long', year: 'numeric' })
    : 'Seleccionar mes'

  useEffect(() => {
    function detectarClickFuera(evento) {
      if (selectorRef.current && !selectorRef.current.contains(evento.target)) {
        setAbierto(false)
      }
    }
    document.addEventListener('pointerdown', detectarClickFuera)
    return () => document.removeEventListener('pointerdown', detectarClickFuera)
  }, [])

  function abrirSelector() {
    if (!abierto) {
      setAnioVisible(Number((value || fechaActual).slice(0, 4)))
      setAbierto(true)
    } else {
      setAbierto(false)
    }
  }

  function seleccionarMes(indice) {
    const nuevoMes = `${anioVisible}-${String(indice + 1).padStart(2, '0')}`
    if (nuevoMes > fechaActual) return
    onChange(nuevoMes)
    setAbierto(false)
  }

  return (
    <div className="date-picker report-month-picker" ref={selectorRef}>
      <button
        type="button"
        className={`date-input ${abierto ? 'date-input-open' : ''}`}
        onClick={abrirSelector}
        aria-expanded={abierto}
        aria-label="Seleccionar mes del informe"
      >
        <span className={value ? 'date-value' : 'date-placeholder'}>
          {nombreMes}
        </span>
        <CalendarDays size={18} />
      </button>

      {abierto && (
        <div className="calendar-popup report-month-popup">
          <div className="month-selector">
            <div className="month-selector-header">
              <button
                type="button"
                className="calendar-nav"
                onClick={() => setAnioVisible(anio => anio - 1)}
                aria-label="Año anterior"
              >
                <ChevronLeft size={18} />
              </button>

              <div>
                <strong>{anioVisible}</strong>
                <span>Selecciona un mes</span>
              </div>

              <button
                type="button"
                className="calendar-nav"
                onClick={() => setAnioVisible(anio => anio + 1)}
                disabled={anioVisible >= Number(fechaActual.slice(0, 4))}
                aria-label="Año siguiente"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            <div className="month-grid">
              {nombresMeses.map((mes, indice) => {
                const claveMes = `${anioVisible}-${String(indice + 1).padStart(2, '0')}`
                const esFuturo = claveMes > fechaActual
                const esSeleccionado =
                  anioVisible === Number(value?.slice(0, 4)) &&
                  indice === mesSeleccionado

                return (
                  <button
                    type="button"
                    key={mes}
                    disabled={esFuturo}
                    className={`month-option ${esSeleccionado ? 'month-selected' : ''}`}
                    onClick={() => seleccionarMes(indice)}
                  >
                    {mes.slice(0, 3)}
                  </button>
                )
              })}
            </div>

            <div className="calendar-footer">
              <span>Selecciona el período que deseas consultar</span>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SelectorFecha({ value, onChange, fechaMinima, fechaMaxima, disabled = false, etiqueta, enFlujo = false }) {
  const [anioVisible, setAnioVisible] = useState(() => new Date().getFullYear())
  const [abierto, setAbierto] = useState(false)
  const [vista, setVista] = useState('calendario')
  const [fechaVista, setFechaVista] = useState(obtenerFecha())
  const selectorRef = useRef(null)
  const [mesVisible, setMesVisible] = useState(() => new Date().getMonth())

  useEffect(() => {
    function detectarClickFuera(evento) {
      if (selectorRef.current && !selectorRef.current.contains(evento.target)) {
        setAbierto(false)
        setVista('calendario')
      }
    }
    document.addEventListener('pointerdown', detectarClickFuera)
    return () => document.removeEventListener('pointerdown', detectarClickFuera)
  }, [])

  const nombresMeses = [
    'Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
    'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'
  ]
  const diasSemana = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
  const primerDia = new Date(anioVisible, mesVisible, 1).getDay()
  const espaciosIniciales = (primerDia + 6) % 7
  const totalDias = new Date(anioVisible, mesVisible + 1, 0).getDate()
  const dias = [
    ...Array(espaciosIniciales).fill(null),
    ...Array.from({ length: totalDias }, (_, i) => i + 1)
  ]

  function navegarMes(desplazamiento) {
    const siguiente = new Date(anioVisible, mesVisible + desplazamiento, 1)
    setAnioVisible(siguiente.getFullYear())
    setMesVisible(siguiente.getMonth())
  }

  function seleccionarDia(dia) {
    const fecha = `${anioVisible}-${String(mesVisible + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
    onChange(fecha)
    setFechaVista(fecha)
    setAbierto(false)
    setVista('calendario')
  }

  function abrirCalendario() {
    if (!abierto) {
      const fechaInicial = value || obtenerFecha()
      setFechaVista(fechaInicial)
      setAnioVisible(Number(fechaInicial.slice(0, 4)))
      setMesVisible(new Date(`${fechaInicial}T12:00:00`).getMonth())
      setVista('calendario')
      setAbierto(true)
    } else {
      setAbierto(false)
    }
  }

  return (
    <div className="date-picker" ref={selectorRef}>
      <button
        type="button"
        className={`date-input ${abierto ? 'date-input-open' : ''}`}
        onClick={abrirCalendario}
        disabled={disabled}
        aria-label={etiqueta && `${etiqueta}: ${value ? formatearFecha(value) : 'Seleccionar fecha'}`}
        aria-expanded={abierto && !disabled}
      >
        <span className={value ? 'date-value' : 'date-placeholder'}>
          {value ? formatearFecha(value) : 'Seleccionar fecha'}
        </span>
        <CalendarDays size={18} />
      </button>

      {abierto && !disabled && (
        <div className={`calendar-popup${enFlujo ? ' calendar-popup-inline' : ''}`}>
          {vista === 'calendario' ? (
            <>
              <div className="calendar-header">
                <button
                  type="button"
                  className="calendar-nav"
                  aria-label="Mes anterior"
                  onClick={() => navegarMes(-1)}
                >
                  <ChevronLeft size={18} />
                </button>

                <div className="calendar-heading">
                  <button
                    type="button"
                    className="calendar-month-button"
                    onClick={() => setVista('meses')}
                  >
                    {nombresMeses[mesVisible]}
                  </button>
                  <button
                    type="button"
                    className="calendar-year-button"
                    onClick={() => setVista('meses')}
                  >
                    {anioVisible} <ChevronDown size={14} />
                  </button>
                </div>

                <button
                  type="button"
                  className="calendar-nav"
                  aria-label="Mes siguiente"
                  onClick={() => navegarMes(1)}
                >
                  <ChevronRight size={18} />
                </button>
              </div>

              <div className="calendar-grid">
                {diasSemana.map(dia => (
                  <span className="calendar-weekday" key={dia}>{dia}</span>
                ))}

                {dias.map((dia, indice) => {
                  if (dia === null) return <span key={`espacio-${indice}`} />

                  const fechaDia = `${anioVisible}-${String(mesVisible + 1).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
                  const seleccionado = fechaVista === fechaDia
                  const hoy = obtenerFecha() === fechaDia
                  const bloqueado = Boolean((fechaMinima && fechaDia < fechaMinima) || (fechaMaxima && fechaDia > fechaMaxima))

                  return (
                    <button
                      type="button"
                      key={fechaDia}
                      className={[
                        'calendar-day',
                        seleccionado ? 'selected' : '',
                        hoy ? 'today' : ''
                      ].join(' ')}
                      onClick={() => seleccionarDia(dia)}
                      disabled={bloqueado}
                      style={bloqueado ? { opacity: 0.3, cursor: 'not-allowed' } : undefined}
                    >
                      {dia}
                    </button>
                  )
                })}
              </div>
            </>
          ) : (
            <div className="month-selector">
              <div className="month-selector-header">
                <button
                  type="button"
                  className="calendar-nav"
                  onClick={() => setVista('calendario')}
                >
                  <ChevronLeft size={18} />
                </button>
                <div>
                  <strong>{anioVisible}</strong>
                  <span>Selecciona un mes</span>
                </div>
              </div>

              <div className="month-grid">
                {nombresMeses.map((mes, indice) => (
                  <button
                    type="button"
                    key={mes}
                    className={`month-option ${mesVisible === indice ? 'month-selected' : ''}`}
                    onClick={() => {
                      setMesVisible(indice)
                      setVista('calendario')
                    }}
                  >
                    {mes}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="calendar-footer">
            <span>Fechas disponibles de {anioVisible}</span>
          </div>
        </div>
      )}
    </div>
  )
}

const menuPrincipal = [
    { nombre: 'Inicio', icono: LayoutDashboard },
    { nombre: 'Clientes', icono: Users },
    { nombre: 'Membresías', icono: CalendarCheck },
    { nombre: 'Promociones', icono: Tag },
    { nombre: 'Pagos', icono: CreditCard },
    { nombre: 'Ventas diarias', icono: Wallet },
    { nombre: 'Corte de caja', icono: Receipt },
    { nombre: 'Cierre de caja', icono: Vault },
    { nombre: 'Asistencia', icono: UserCheck },
    { nombre: 'Instructores', icono: Users },
    { nombre: 'Mediciones', icono: Ruler },
    { nombre: 'Finanzas', icono: Landmark },
    { nombre: 'Reportes', icono: BarChart3 }
  ]

// Accesos fijos de la barra inferior; el resto queda en "Más".
const SECCIONES_BARRA = ['Inicio', 'Instructores', 'Clientes', 'Ventas diarias']

function leerUsosMenu(clave) {
  try {
    const datos = JSON.parse(localStorage.getItem(clave))
    return Object.fromEntries(menuPrincipal.slice(1).map(({ nombre }) => [
      nombre, Number.isSafeInteger(datos?.[nombre]) && datos[nombre] > 0 ? datos[nombre] : 0
    ]))
  } catch {
    return {}
  }
}

function Aplicacion({ user }) {
  const [datosCargados, setDatosCargados] = useState(false)
  const [errorDatos, setErrorDatos] = useState('')
const [mostrarConfirmacionCerrarSesion, setMostrarConfirmacionCerrarSesion] = useState(false)
  const cambiarTema = (evento) => {  const rect = evento.currentTarget.getBoundingClientRect()

  const x = rect.left + rect.width / 2
  const y = rect.top + rect.height / 2

  document.documentElement.style.setProperty(
    '--theme-origin-x',
    `${x}px`
  )

  document.documentElement.style.setProperty(
    '--theme-origin-y',
    `${y}px`
  )

  const actualizarTema = () => {
    setModoOscuro((anterior) => !anterior)
  }

  if (document.startViewTransition) {
    document.startViewTransition(actualizarTema)
  } else {
    actualizarTema()
  }
}
 const [modoOscuro, setModoOscuro] = useState(() => {
  return localStorage.getItem('zona-fitness-tema') === 'oscuro'
})

useEffect(() => {
  localStorage.setItem(
    'zona-fitness-tema',
    modoOscuro ? 'oscuro' : 'claro'
  )
}, [modoOscuro])
  const [puedeUsarCorte, setPuedeUsarCorte] = useState(false)
  useEffect(() => {
    let vigente = true
    supabase.rpc('puede_usar_corte').then(({ data }) => {
      if (vigente) setPuedeUsarCorte(data === true)
    })
    return () => { vigente = false }
  }, [user.id])

  const claveMenu = `zona-fitness-menu-${user.id}`
  const [menu] = useState(() => {
    const usos = leerUsosMenu(claveMenu)
    return [menuPrincipal[0], ...menuPrincipal.slice(1).sort((a, b) =>
      (usos[b.nombre] || 0) - (usos[a.nombre] || 0)
    )]
  })

  function abrirSeccion(nombre) {
    if (nombre !== 'Inicio' && nombre !== seccion) {
      try {
        const usos = leerUsosMenu(claveMenu)
        usos[nombre] = (usos[nombre] || 0) + 1
        localStorage.setItem(claveMenu, JSON.stringify(usos))
      } catch {
        // La navegación sigue disponible si el navegador bloquea el almacenamiento.
      }
    }
    setSeccion(nombre)
    setMenuMovilAbierto(false)
    setHojaMasAbierta(false)
  }

 const [seccion, setSeccion] = useState('Inicio')
 const [contandoEfectivo, setContandoEfectivo] = useState(false)
 const [menuMovilAbierto, setMenuMovilAbierto] = useState(false)
 const [hojaMasAbierta, setHojaMasAbierta] = useState(false)
 const cerrarHojaMas = useCallback(() => setHojaMasAbierta(false), [])
  const [clientes, setClientes] = useState([])
  const [familias, setFamilias] = useState([])
  const [familiaAltaId, setFamiliaAltaId] = useState('')
  const [guardandoAltaFamiliar, setGuardandoAltaFamiliar] = useState(false)
  const operacionAltaFamiliar = useRef(null)
  const altaFamiliarEnCurso = useRef(false)
  const familiaAlta = familias.find(familia => familia.id === familiaAltaId)
  const etiquetaFamilia = familia => `${familia.responsable} · ${familia.telefono}`
  const telefonoPersonal = 'Usar número personal'
  const [errorFamilias, setErrorFamilias] = useState('')
  const familiaPorCliente = new Map(familias.flatMap(familia => familia.integrantes.map(id => [id, familia])))
  const familiaDe = id => familiaPorCliente.get(String(id))

  useEffect(() => {
    let activo = true
    async function actualizar() {
      const { data, error } = await supabase.rpc('listar_familias_clientes')
      if (!activo) return
      setErrorFamilias(error ? 'No se pudieron consultar las familias. Recarga la página o aplica la actualización en Supabase.' : '')
      if (!error) setFamilias(data || [])
    }
    actualizar()
    window.addEventListener('focus', actualizar)
    const intervalo = setInterval(actualizar, 15000)
    return () => {
      activo = false
      window.removeEventListener('focus', actualizar)
      clearInterval(intervalo)
    }
  }, [user.id])
  const [registrosVentas, setRegistrosVentas] = useState([])
  const [ventasCajaMesActual, setVentasCajaMesActual] = useState([])
  const [productosVenta, setProductosVenta] = useState(PRODUCTOS_BASE_VENTAS)
  const [fechaVenta, setFechaVenta] = useState(obtenerFecha())
  const [formularioVentas, setFormularioVentas] = useState({ visitas: '0', agua: '0', proteina: '0', creatina: '0', productos: {} })
  const [mostrarNuevoProducto, setMostrarNuevoProducto] = useState(false)
  const [productoAEliminar, setProductoAEliminar] = useState(null)
  const [productoEditando, setProductoEditando] = useState(null)
  const [modoEdicionCatalogo, setModoEdicionCatalogo] = useState(false)
  const [formularioProductoEdicion, setFormularioProductoEdicion] = useState({ nombre: '', precio: '' })
  const [nuevoProducto, setNuevoProducto] = useState({ nombre: '', precio: '' })
  const [avisoVentas, setAvisoVentas] = useState('')
  const [busqueda, setBusqueda] = useState('')
  const [mostrarFormulario, setMostrarFormulario] = useState(false)
  const [aviso, setAviso] = useState(null)
  const [eliminandoCliente, setEliminandoCliente] = useState(false)
  const [errorEliminarCliente, setErrorEliminarCliente] = useState('')
  const [eliminandoFamilia, setEliminandoFamilia] = useState(false)
  const [errorEliminarFamilia, setErrorEliminarFamilia] = useState('')
  const [generandoRecibo, setGenerandoRecibo] = useState(false)
  const [errorRecibo, setErrorRecibo] = useState('')

  // ESTADOS DE REPORTES
  const [reporte, setReporte] = useState({
    nombre: '',
    seccion: '',
    descripcion: ''
  })
  const [enviandoReporte, setEnviandoReporte] = useState(false)
  const [resultadoReporte, setResultadoReporte] = useState(null)
// ESTADOS DEL RESUMEN MENSUAL
const [mesSeleccionado, setMesSeleccionado] = useState(obtenerFecha().slice(0, 7))
const [mesGenerado, setMesGenerado] = useState('')
  const [clienteExpandido, setClienteExpandido] = useState(null)
  const [clienteEditando, setClienteEditando] = useState(null)
const [cobrarInscripcion, setCobrarInscripcion] = useState(false)
  const [promociones, setPromociones] = useState(() => asegurarPromocionesSistema([
    {
      id: 1,
      nombre: 'Estudiantes',
      precio: '175',
      fechaInicio: '2026-11-01',
      fechaFin: '2026-12-31',
      aplicaA: 'Mensual'
    }
  ]))
  const { notificaciones, notificar } = useNotificaciones()
  const hoyMembresias = useFechaGuatemala()
  const fechaLargaHoy = new Intl.DateTimeFormat('es-GT', { dateStyle: 'full', timeZone: 'UTC' })
    .format(new Date(hoyMembresias))
  const [beneficiosMedicion, setBeneficiosMedicion] = useState([])

  const [promocionExpandida, setPromocionExpandida] = useState(null)
  const [mostrarFormularioPromo, setMostrarFormularioPromo] = useState(false)
  const [promocionEditando, setPromocionEditando] = useState(null)
  const [filtroMembresias, setFiltroMembresias] = useState('Todas')
  const [membresiaExpandida, setMembresiaExpandida] = useState(null)
  const [registroHistorialEditando, setRegistroHistorialEditando] = useState(null)
  const [promocionHistorial, setPromocionHistorial] = useState('')
  const [guardandoHistorial, setGuardandoHistorial] = useState(false)
  const [clienteRenovando, setClienteRenovando] = useState(null)

  const [configuracionAvisos, setConfiguracionAvisos] = useState([
    {
      diasAntes: 3,
      activo: true,
      mensaje: '{saludo}, {nombre}. Te recordamos que en 3 días vence tu membresía en Zona Fitness Club. Te esperamos para tu renovación.'
    },
    {
      diasAntes: 2,
      activo: true,
      mensaje: '{saludo}, {nombre}. Te recordamos que en 2 días vence tu membresía en Zona Fitness Club. Puedes acercarte a recepción para renovarla.'
    },
    {
      diasAntes: 1,
      activo: true,
      mensaje: '{saludo}, {nombre}. ¡Tu membresía vence mañana! Te esperamos en Zona Fitness Club para realizar tu renovación.'
    },
    {
      diasAntes: 0,
      activo: true,
      mensaje: '{saludo}, {nombre}. Te recordamos que hoy vence tu membresía en Zona Fitness Club. ¡Te esperamos para tu renovación!'
    },
    {
      diasAntes: -1,
      activo: true,
      mensaje: '{saludo}, {nombre}. Tu membresía venció ayer. Puedes acercarte a Zona Fitness Club para renovarla y seguir entrenando con nosotros.'
    },
    {
      diasAntes: -2,
      activo: true,
      mensaje: '{saludo}, {nombre}. Te recordamos que tu membresía lleva 2 días vencida. ¡Te esperamos en Zona Fitness Club para que puedas renovarla!'
    },
    {
      diasAntes: -3,
      activo: true,
      mensaje: '{saludo}, {nombre}. Tu membresía lleva 3 días vencida. Puedes acercarte a recepción a renovarla.'
    }
  ])
useEffect(() => {
  let activo = true

  async function cargarDatos() {
    const { data, error } = await supabase
      .from('zona_fitness_datos')
      .select('clientes, promociones, configuracion_avisos, registros_ventas, productos_venta')
      .eq('user_id', user.id)
      .maybeSingle()

    if (!activo) return

    if (error) {
      console.error('Error cargando datos:', error)
      setErrorDatos('No se pudieron cargar los datos de Supabase. Recarga la página para intentarlo de nuevo.')
      return
    }

    if (data) {
      setClientes(Array.isArray(data.clientes) ? data.clientes : [])
      setPromociones(asegurarPromocionesSistema(Array.isArray(data.promociones) ? data.promociones : []))
      setConfiguracionAvisos(
        base => base.map(aviso => (data.configuracion_avisos || []).find(item => item.diasAntes === aviso.diasAntes) || aviso)
      )
      setRegistrosVentas(Array.isArray(data.registros_ventas) ? data.registros_ventas : [])
      const catalogoGuardado = Array.isArray(data.productos_venta) ? data.productos_venta : []
      const productosBaseGuardados = catalogoGuardado.filter(producto => producto.tipo === 'base')
      const productosPersonalizados = catalogoGuardado.filter(producto => producto.tipo !== 'base')
      setProductosVenta([
        ...PRODUCTOS_BASE_VENTAS.map(productoBase => ({
          ...productoBase,
          ...(productosBaseGuardados.find(producto => producto.id === productoBase.id) || {})
        })),
        ...productosPersonalizados
      ])
    }

    setDatosCargados(true)
  }

  cargarDatos()

  return () => {
    activo = false
  }
}, [user.id])

useEffect(() => {
  if (!datosCargados) return

  const temporizador = setTimeout(async () => {
    const { error } = await supabase
      .from('zona_fitness_datos')
      .upsert({
        user_id: user.id,
        clientes,
        promociones,
        configuracion_avisos: configuracionAvisos,
        registros_ventas: registrosVentas,
        productos_venta: productosVenta,
        updated_at: new Date().toISOString()
      }, { onConflict: 'user_id' })

    if (error) {
      console.error('Error guardando datos:', error)
      setErrorDatos(error.code === 'P0001' ? error.message
        : !navigator.onLine ? 'Sin conexión. Vuelve a intentarlo cuando recuperes la conexión.'
        : 'No se pudieron guardar los cambios. Intenta de nuevo.')
    } else {
      setErrorDatos('')
    }
  }, 600)

  return () => clearTimeout(temporizador)
}, [datosCargados, user.id, clientes, promociones, configuracionAvisos, registrosVentas, productosVenta])
  const [mostrarConfiguracionAvisos, setMostrarConfiguracionAvisos] = useState(false)

  const formularioPromoInicial = {
    nombre: '',
    precio: '',
    fechaInicio: obtenerFecha(),
    fechaFin: '',
    aplicaA: 'Mensual'
  }

  const [formularioPromo, setFormularioPromo] = useState(formularioPromoInicial)

  const [formulario, setFormulario] = useState({
    nombre: '',
    telefono: '',
    fechaInicio: fechaGuatemala(),
    tipo: 'Mensual',
    precio: '200',
    metodoPago: 'Efectivo',
    promocion: ''
  })

  const [formularioRenovacion, setFormularioRenovacion] = useState({
    modalidad: 'normal',
    tipo: 'Mensual',
    metodoPago: 'Efectivo',
    promocion: '',
    fechaPago: fechaGuatemala(),
    fechaInicioManual: ''
  })



  const promocionesDisponibles = promociones.filter(promo =>
    (!clienteEditando || promo.aplicaA !== tipoPaqueteNavidad) &&
    promocionDisponible(promo, formulario.tipo, formulario.fechaInicio)
  )
  const promocionSeleccionada = promocionesDisponibles.find(promo => promo.nombre === formulario.promocion)
  const altaNavidena = promocionSeleccionada?.aplicaA === tipoPaqueteNavidad
  const editandoPaquete = clienteEditando && clientes.some(cliente => cliente.id === clienteEditando && (cliente.tipo === tipoPaqueteNavidad || obtenerUltimaMembresia(cliente)?.ventaId))

  const precioFinal = promocionSeleccionada
    ? (altaNavidena ? precioNavidad : promocionSeleccionada.precio)
    : formulario.precio

  const paqueteAlta = altaNavidena && formulario.fechaInicio
    ? registrarPaquete(null, promocionSeleccionada, formulario.fechaInicio) : null
  const fechaVencimiento = paqueteAlta?.fechaFin ?? calcularVencimiento(formulario.fechaInicio, formulario.tipo)

  // Promoción de inscripción (p. ej. Promoción de Enero): solo para personas nuevas,
  // según la fecha de inscripción registrada.
  const promocionInscripcionAlta = !clienteEditando
    ? promocionInscripcionVigente(promociones, formulario.fechaInicio) : null
  const cuotaInscripcionAlta = clienteEditando ? 0
    : promocionInscripcionAlta ? Number(promocionInscripcionAlta.precio ?? 0)
    : cobrarInscripcion ? CUOTA_INSCRIPCION : 0
  const validacionPrecioEspecial = formulario.precioEspecialActivo
    ? validarPrecioEspecial(formulario.precioEspecial) : { valido: true }
  const promocionVisibleInicio = promociones.find(promo => esPromocionInscripcion(promo)
    && ['Activa', 'Próximamente'].includes(estadoVigencia(promo, fechaGuatemala())))

  useEffect(() => {
    const registro = registrosVentas.find(item => item.fecha === fechaVenta)
    setFormularioVentas(registro ? {
      visitas: String(registro.visitas ?? 0),
      agua: String(registro.agua ?? 0),
      proteina: String(registro.proteina ?? 0),
      creatina: String(registro.creatina ?? 0),
      productos: registro.productos || {}
    } : { visitas: '0', agua: '0', proteina: '0', creatina: '0', productos: {} })
    setAvisoVentas('')
  }, [fechaVenta, registrosVentas])

  const productosActivosVenta = productosVenta.filter(producto => producto.activo !== false)
  const registroVentaSeleccionado = registrosVentas.find(item => item.fecha === fechaVenta)
  const ingresosVentasDia = registroVentaSeleccionado
    ? calcularIngresosRegistroVenta({ ...registroVentaSeleccionado, ...formularioVentas })
    : productosActivosVenta.reduce((total, producto) => {
    const cantidad = producto.tipo === 'base'
      ? Number(formularioVentas[producto.clave] || 0)
      : Number(formularioVentas.productos?.[producto.id] || 0)
    return total + cantidad * Number(producto.precio || 0)
  }, 0)

  // Ingreso total de un registro de Ventas diarias (cantidad x precio histórico).
  // Usa registro.precios; si el registro es antiguo y no tiene ese precio, usa el catálogo actual.
  function calcularIngresosRegistroVenta(registro) {
    if (!registro) return 0
    return productosVenta.reduce((suma, producto) => {
      const clave = producto.tipo === 'base' ? producto.clave : producto.id
      const cantidad = producto.tipo === 'base'
        ? Number(registro[producto.clave] || 0)
        : Number(registro.productos?.[producto.id] || 0)
      const precio = Number(registro.precios?.[clave] ?? producto.precio ?? 0)
      return suma + (Number.isFinite(cantidad) ? cantidad : 0) * (Number.isFinite(precio) ? precio : 0)
    }, 0)
  }

  function agregarProductoVenta(evento) {
    evento.preventDefault()
    const nombre = nuevoProducto.nombre.trim()
    const precio = Number(nuevoProducto.precio)
    if (!nombre || !Number.isFinite(precio) || precio <= 0) return
    const producto = { id: `producto-${Date.now()}`, nombre, precio }
    setProductosVenta(actuales => [...actuales, producto])
    setFormularioVentas(actual => ({ ...actual, productos: { ...actual.productos, [producto.id]: '0' } }))
    setNuevoProducto({ nombre: '', precio: '' })
    setMostrarNuevoProducto(false)
  }

  function abrirEdicionProductoVenta(producto) {
    setProductoEditando(producto)
    setFormularioProductoEdicion({ nombre: producto.nombre || '', precio: String(producto.precio ?? '') })
  }

  function guardarEdicionProductoVenta(evento) {
    evento.preventDefault()
    if (!productoEditando) return
    const nombre = formularioProductoEdicion.nombre.trim()
    const precio = Number(formularioProductoEdicion.precio)
    if (!nombre || !Number.isFinite(precio) || precio <= 0) return

    // Antes de cambiar precios, fijamos los precios actuales en registros antiguos
    // que todavía no tenían una copia histórica de su catálogo.
    setRegistrosVentas(actuales => actuales.map(registro => registro.precios ? registro : ({
      ...registro,
      precios: Object.fromEntries(productosVenta.map(producto => [
        producto.tipo === 'base' ? producto.clave : producto.id,
        Number(producto.precio || 0)
      ]))
    })))

    setProductosVenta(actuales => actuales.map(producto =>
      producto.id === productoEditando.id ? { ...producto, nombre, precio } : producto
    ))
    setProductoEditando(null)
    setModoEdicionCatalogo(false)
    setAvisoVentas('Producto actualizado correctamente.')
  }

  function confirmarEliminarProductoVenta() {
    if (!productoAEliminar) return
    // Se desactiva en lugar de borrarlo para conservar los importes de ventas históricas.
    setProductosVenta(actuales => actuales.map(producto =>
      producto.id === productoAEliminar.id ? { ...producto, activo: false } : producto
    ))
    setProductoAEliminar(null)
    setModoEdicionCatalogo(false)
    setAvisoVentas('Producto eliminado de la lista de ventas.')
  }

  const fichasClientes = clientes.filter(cliente => !cliente.eliminado)
  const numeroPersonalOpcional = Boolean(clienteEditando && (
    familiaDe(clienteEditando) || !fichasClientes.find(cliente => cliente.id === clienteEditando)?.telefono
  ))
  const clientesDirectorio = fichasClientes.filter(cliente => !cliente.archivado)
  const clientesFiltrados = clientesDirectorio.filter(cliente =>
    normalizarBusqueda(`${cliente.nombre} ${cliente.telefono} ${familiaDe(cliente.id)?.telefono || ''}`).includes(normalizarBusqueda(busqueda))
  )

  const clientesActivos = fichasClientes.filter(cliente => membresiaVigente(cliente.vencimiento, hoyMembresias))
  const clientesVencidos = fichasClientes.filter(cliente => !membresiaVigente(cliente.vencimiento, hoyMembresias))

  const ingresosMes = clientes.reduce((total, cliente) => {
    const historial = obtenerHistorial(cliente)
    const ingresosCliente = historial
      .filter(membresia =>
        !membresia.ventaId &&
        (membresia.fechaPago || membresia.fechaInicio)?.slice(0, 7) === obtenerFecha().slice(0, 7)
      )
      .reduce((suma, membresia) => suma + Number(membresia.precio || 0), 0)
    return total + ingresosCliente
  }, 0)

  // Las ventas cobradas en caja son la fuente principal. Las hojas antiguas
  // solo se suman en días sin cobros válidos de caja para evitar duplicarlas.
  const ventasCajaValidasMesActual = ventasCajaMesActual.filter(venta =>
    !venta.anulada_en && venta.fecha.startsWith(obtenerFecha().slice(0, 7))
  )
  const ingresosMembresiasCajaMesActual = ventasCajaValidasMesActual.reduce(
    (total, venta) => total + sumaMembresiasEnVentaCaja(venta), 0
  )
  const diasConCajaMesActual = new Set(ventasCajaValidasMesActual.map(venta => venta.fecha))
  const ventasCajaAntiguasMesActual = registrosVentas.filter(registro =>
    registro.fecha?.startsWith(obtenerFecha().slice(0, 7)) && !diasConCajaMesActual.has(registro.fecha)
  )
  const ingresosVentasDiariasMes = ventasCajaValidasMesActual.reduce(
    (total, venta) => total + Number(venta.total || 0) - sumaMembresiasEnVentaCaja(venta), 0
  ) + ventasCajaAntiguasMesActual
    .filter(registro => (registro.fecha || '').slice(0, 7) === obtenerFecha().slice(0, 7))
    .reduce((total, registro) => total + calcularIngresosRegistroVenta(registro), 0)

  const ingresosMesTotal = ingresosMes + ingresosMembresiasCajaMesActual + ingresosVentasDiariasMes

  const fechaPagoRenovacion = formularioRenovacion.fechaPago || hoyMembresias
  const inicioRenovacionAnterior = clienteRenovando
    ? formularioRenovacion.modalidad === 'anticipado' &&
      membresiaVigente(clienteRenovando.vencimiento, hoyMembresias)
      ? clienteRenovando.vencimiento
      : formularioRenovacion.fechaInicioManual || fechaPagoRenovacion
    : fechaPagoRenovacion

  const cicloMensual = formularioRenovacion.tipo === 'Mensual' && clienteRenovando
    ? calcularCicloMensual({
        fechaPago: fechaPagoRenovacion,
        inicioAlternativo: inicioRenovacionAnterior,
        inicioManual: formularioRenovacion.modalidad === 'anticipado' ? '' : formularioRenovacion.fechaInicioManual,
        anterior: obtenerUltimaMembresia(clienteRenovando),
        reactivacion: clienteRenovando.activo === false
      })
    : null
  const inicioRenovacionNormal = cicloMensual?.fechaInicio ?? inicioRenovacionAnterior

  const promocionesDisponiblesRenovacion = clienteRenovando
    ? promociones.filter(promo => promocionDisponible(promo, formularioRenovacion.tipo,
      inicioRenovacionNormal))
    : []
  const promocionRenovacion = promocionesDisponiblesRenovacion.find(promo => promo.nombre === formularioRenovacion.promocion)
  const renovacionNavidena = promocionRenovacion?.aplicaA === tipoPaqueteNavidad
  const paqueteRenovacion = renovacionNavidena
    ? registrarPaquete(clienteRenovando, promocionRenovacion, formularioRenovacion.fechaPago || hoyMembresias) : null
  const fechaInicioRenovacion = paqueteRenovacion?.fechaInicio ?? inicioRenovacionNormal

  // La promoción reemplaza la tarifa (también el precio especial); nunca se acumulan.
  const calculoRenovacion = calcularImporteMembresia({
    tipo: formularioRenovacion.tipo,
    cliente: clienteRenovando,
    precioPromocion: promocionRenovacion
      ? (renovacionNavidena ? precioNavidad : promocionRenovacion.precio) : null
  })
  const precioRenovacion = String(calculoRenovacion.importe)
  const precioEspecialRenovando = clienteRenovando ? precioEspecialDe(clienteRenovando) : null

  const fechaFinRenovacion = paqueteRenovacion?.fechaFin ?? cicloMensual?.fechaFin ?? calcularVencimiento(
    fechaInicioRenovacion,
    formularioRenovacion.tipo
  )

  const membresiasFiltradas = fichasClientes.filter(cliente => {
    if (cliente.archivado && filtroMembresias !== 'Inactivas') return false
    const coincideBusqueda = normalizarBusqueda(`${cliente.nombre} ${cliente.telefono} ${familiaDe(cliente.id)?.telefono || ''}`).includes(normalizarBusqueda(busqueda))

    const inactivo = cliente.activo === false
    const vigente = membresiaVigente(cliente.vencimiento, hoyMembresias)

    let coincideFiltro = true
    if (filtroMembresias === 'Activas') coincideFiltro = vigente && !inactivo
    if (filtroMembresias === 'Vencidas') coincideFiltro = !vigente && !inactivo
    if (filtroMembresias === 'Inactivas') coincideFiltro = inactivo

    return coincideBusqueda && coincideFiltro
  })

  const [recibosRecepcion, setRecibosRecepcion] = useState([])
  const [errorRecibosRecepcion, setErrorRecibosRecepcion] = useState('')
  const [recepcionRevision, setRecepcionRevision] = useState(0)
  const [confirmandoEnvio, setConfirmandoEnvio] = useState(false)
  const [guardandoVigencia, setGuardandoVigencia] = useState(false)
  useEffect(() => {
    if (!datosCargados) return
    let vigente = true
    async function actualizarRecepcion() {
      const { data, error } = await supabase.from('renovaciones_recepcion')
        .select('id,cliente_id,registro').is('recibo_enviado_en', null)
      if (!vigente) return
      if (error) { setErrorRecibosRecepcion('No se pudieron consultar los recibos pendientes.'); return }
      setErrorRecibosRecepcion('')
      setRecibosRecepcion((data || []).sort((a, b) => a.registro.cobradoEn.localeCompare(b.registro.cobradoEn)))
      const { data: directorio } = await supabase.from('zona_fitness_datos').select('clientes').eq('user_id', user.id).maybeSingle()
      if (!vigente || !Array.isArray(directorio?.clientes)) return
      const porId = new Map(directorio.clientes.map(cliente => [String(cliente.id), cliente]))
      setClientes(actuales => {
        let cambio = false
        const siguientes = actuales.map(cliente => {
          const remoto = porId.get(String(cliente.id))
          if (!remoto || cliente.eliminado) return cliente
          if (remoto.eliminado) {
            cambio = true
            return remoto
          }
          const historial = obtenerHistorial(cliente)
          const remotoHistorial = obtenerHistorial(remoto)
          if (!remotoHistorial.some(r => r.ventaId && !historial.some(p =>
            p.ventaId === r.ventaId && p.fechaInicio === r.fechaInicio && p.fechaFin === r.fechaFin))) return cliente
          cambio = true
          return { ...remoto, nombre: cliente.nombre, telefono: cliente.telefono,
            recordatoriosEnviados: cliente.recordatoriosEnviados }
        })
        const altas = directorio.clientes.filter(cliente => !actuales.some(actual => String(actual.id) === String(cliente.id))
          && (cliente.altaFamiliarAdmin || obtenerHistorial(cliente).some(registro => registro.ventaId && registro.modalidad === 'Inscripción inicial')))
        return cambio || altas.length ? [...siguientes, ...altas] : actuales
      })
    }
    actualizarRecepcion()
    const timer = setInterval(actualizarRecepcion, 15000)
    window.addEventListener('focus', actualizarRecepcion)
    return () => { vigente = false; clearInterval(timer); window.removeEventListener('focus', actualizarRecepcion) }
  }, [datosCargados, user.id, recepcionRevision])

  const [errorBeneficios, setErrorBeneficios] = useState('')
  useEffect(() => {
    if (!datosCargados || !['Inicio', 'Promociones', 'Clientes'].includes(seccion)) return
    let vigente = true
    supabase.rpc('beneficios_medicion').then(({ data, error }) => {
      if (!vigente) return
      if (error) {
        setErrorBeneficios(error.code === 'PGRST202'
          ? 'Aplica en Supabase la actualización de la Promoción de Enero para ver las mediciones gratis.'
          : 'No se pudieron consultar las mediciones gratis.')
        return
      }
      setErrorBeneficios('')
      setBeneficiosMedicion(data || [])
    })
    return () => { vigente = false }
  }, [datosCargados, seccion])

  async function guardarPromocionHistorial(evento) {
    evento.preventDefault()
    if (!registroHistorialEditando || !promocionHistorial || guardandoHistorial) return
    setGuardandoHistorial(true)
    setErrorRecibo('')
    try {
      const { data, error } = await supabase.rpc('editar_promocion_historial', {
        p_cliente: String(registroHistorialEditando.cliente.id),
        p_venta: registroHistorialEditando.registro.ventaId,
        p_promocion: promocionHistorial,
        p_registro_anterior: registroHistorialEditando.registro
      })
      if (error) throw error
      const clienteActualizado = data.cliente
      const registroActualizado = data.registro
      setClientes(actuales => actuales.map(cliente => String(cliente.id) === String(clienteActualizado.id)
        ? { ...cliente, ...clienteActualizado } : cliente))
      setRegistroHistorialEditando(null)
      setPromocionHistorial('')
      setRecepcionRevision(n => n + 1)
      setAviso({ tipo: 'renovacionExitosa', cliente: clienteActualizado, registro: registroActualizado,
        esConsultaRecibo: true, reciboPendiente: true, esNuevoCliente: false })
    } catch (error) {
      setErrorRecibo(error.code === 'PGRST202'
        ? 'Ejecuta en Supabase la actualización para corregir promociones del historial.'
        : error.message || 'No se pudo actualizar el historial.')
    } finally { setGuardandoHistorial(false) }
  }

  async function guardarVigenciaRecibo(evento) {
    evento.preventDefault()
    if (guardandoVigencia || !aviso?.reciboPendiente || !aviso.inicioEdicion) return

    setGuardandoVigencia(true)
    setErrorRecibo('')
    try {
      const { data, error } = await supabase.rpc('editar_vigencia_recibo_recepcion', {
        p_id: aviso.registro.ventaId,
        p_inicio: aviso.inicioEdicion,
        p_inicio_anterior: aviso.registro.fechaInicio,
        p_fin_anterior: aviso.registro.fechaFin
      })
      if (error) throw error
      setRecibosRecepcion(actuales => actuales.map(item => item.id === data.id ? { ...item, registro: data.registro } : item))
      setAviso(actual => actual?.registro?.ventaId === data.id ? {
        ...actual, registro: data.registro, inicioEdicion: null, vigenciaGuardada: true
      } : actual)
      setRecepcionRevision(n => n + 1)
    } catch (error) {
      setErrorRecibo(error.code === 'PGRST202'
        ? 'Instala la actualización de edición de vigencia en Supabase.'
        : error.message || 'No se pudo guardar la vigencia.')
    } finally {
      setGuardandoVigencia(false)
    }
  }

  async function confirmarEnvioRecepcion() {
    if (confirmandoEnvio || !aviso?.registro?.ventaId) return
    setConfirmandoEnvio(true)
    setErrorRecibo('')
    try {
      const { error } = await supabase.rpc('confirmar_recibo_recepcion', { p_id: aviso.registro.ventaId })
      if (error) throw error
      setRecibosRecepcion(actuales => actuales.filter(item => item.id !== aviso.registro.ventaId))
      setRecepcionRevision(n => n + 1)
      cerrarAviso()
    } catch {
      setErrorRecibo('No se pudo guardar la confirmación. Puedes reintentar.')
    } finally {
      setConfirmandoEnvio(false)
    }
  }

  const historialPagos = clientes
    .flatMap(cliente =>
      obtenerHistorial(cliente).map(registro => ({
        ...registro,
        clienteId: cliente.id,
        nombreCliente: cliente.nombre,
        telefonoCliente: cliente.telefono ?? registro.telefonoCliente
      }))
    )
    .sort((a, b) =>
      (b.cobradoEn || b.fechaPago || b.fechaInicio || '').localeCompare(a.cobradoEn || a.fechaPago || a.fechaInicio || '')
    )
// Ingresos para Finanzas: misma regla que el resumen mensual (pagos de administración sin venta de caja
// y hojas diarias antiguas; los cobros de caja los consulta Finanzas por período).
const pagosAdminFinanzas = historialPagos.filter(pago => !pago.ventaId).map((pago, indice) => ({
  id: `${pago.clienteId}-${pago.id || indice}`, fecha: pago.fechaPago || pago.fechaInicio, monto: Number(pago.precio || 0),
  concepto: `${pago.modalidad || pago.tipo || 'Membresía'} · ${pago.nombreCliente}`
}))
const hojasFinanzas = registrosVentas.map(registro => ({ fecha: registro.fecha, total: calcularIngresosRegistroVenta(registro) }))

// DATOS DEL RESUMEN MENSUAL
const pagosDelMes = mesGenerado
  ? historialPagos.filter(pago => !pago.ventaId &&
      (pago.fechaPago || pago.fechaInicio || '').slice(0, 7) === mesGenerado
    )
  : []

const fechaMesAnterior = mesGenerado
  ? (() => {
      const [anio, mes] = mesGenerado.split('-').map(Number)
      const fecha = new Date(anio, mes - 2, 1)
      return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}`
    })()
  : ''

const pagosMesAnterior = fechaMesAnterior
  ? historialPagos.filter(pago => !pago.ventaId &&
      (pago.fechaPago || pago.fechaInicio || '').slice(0, 7) === fechaMesAnterior
    )
  : []

const [resumenCaja, setResumenCaja] = useState(null)
const [revisionResumen, setRevisionResumen] = useState(0)

useEffect(() => {
  if (!mesGenerado) return
  let vigente = true
  cargarReporteMensual(mesGenerado, fechaMesAnterior)
    .then(datos => { if (vigente) setResumenCaja({ mes: mesGenerado, revision: revisionResumen, ...datos }) })
    .catch(() => { if (vigente) setResumenCaja({ mes: mesGenerado, revision: revisionResumen, error: true }) })
  return () => { vigente = false }
}, [mesGenerado, fechaMesAnterior, revisionResumen])

useEffect(() => {
  let vigente = true
  async function actualizarVentasCaja() {
    try {
      const ventas = await cargarVentasCajaDelMes(obtenerFecha().slice(0, 7))
      if (vigente) setVentasCajaMesActual(ventas)
    } catch (error) {
      console.error('No se pudieron actualizar las ventas de caja del mes:', error)
    }
  }
  actualizarVentasCaja()
  const timer = setInterval(actualizarVentasCaja, 30000)
  function alRecibirVenta() { actualizarVentasCaja() }
  function alCambiarPestana(evento) {
    if (evento.key === 'zona-fitness:venta-registrada' && evento.newValue) actualizarVentasCaja()
  }
  window.addEventListener('focus', actualizarVentasCaja)
  window.addEventListener('zona-fitness:venta-registrada', alRecibirVenta)
  window.addEventListener('storage', alCambiarPestana)
  return () => {
    vigente = false
    clearInterval(timer)
    window.removeEventListener('focus', actualizarVentasCaja)
    window.removeEventListener('zona-fitness:venta-registrada', alRecibirVenta)
    window.removeEventListener('storage', alCambiarPestana)
  }
}, [user.id])

const resultadoCaja = resumenCaja?.mes === mesGenerado && resumenCaja.revision === revisionResumen ? resumenCaja : null
const ventasCaja = resultadoCaja?.ventas || []
const cajaDelMes = ventasCaja.filter(venta => !venta.anulada_en && venta.fecha.startsWith(mesGenerado))
const diasConCaja = new Set(ventasCaja.filter(venta => !venta.anulada_en).map(venta => venta.fecha))
// Las hojas antiguas y los cobros de caja pueden contener la misma venta.
const ingresosCaja = [
  ...ventasCaja.filter(venta => !venta.anulada_en).map(venta => ({ fecha: venta.fecha, total: Number(venta.total) })),
  ...registrosVentas.filter(registro => !diasConCaja.has(registro.fecha))
    .map(registro => ({ fecha: registro.fecha, total: calcularIngresosRegistroVenta(registro) }))
]
const registrosVentasDelMes = ingresosCaja.filter(registro => registro.fecha?.startsWith(mesGenerado))
const registrosVentasMesAnterior = ingresosCaja.filter(registro => registro.fecha?.startsWith(fechaMesAnterior))
const membresiasCajaDelMes = cajaDelMes.reduce((total, venta) => total + sumaMembresiasEnVentaCaja(venta), 0)
const cajaDelMesAnterior = ventasCaja.filter(venta => !venta.anulada_en && venta.fecha.startsWith(fechaMesAnterior))
const membresiasCajaMesAnterior = cajaDelMesAnterior.reduce((total, venta) => total + sumaMembresiasEnVentaCaja(venta), 0)
const asistenciaMes = resultadoCaja?.asistencias || []
const asistenciaResumen = resumirAsistencia(asistenciaMes)
const diasAsistenciaMaxima = asistenciaResumen.dias.filter(([, cantidad]) => cantidad === asistenciaResumen.dias[0]?.[1])
const turnosAsistenciaMaxima = asistenciaResumen.turnos.filter(([, cantidad]) => cantidad === asistenciaResumen.turnos[0]?.[1])
const ventasPorConcepto = new Map()
for (const venta of cajaDelMes) {
  for (const linea of venta.ventas_detalle || []) {
    const concepto = ventasPorConcepto.get(linea.nombre) || { cantidad: 0, total: 0 }
    concepto.cantidad += Number(linea.cantidad)
    concepto.total += Math.round(Number(linea.subtotal) * 100)
    ventasPorConcepto.set(linea.nombre, concepto)
  }
}

const ingresosMembresiasReporte = pagosDelMes.reduce(
  (total, pago) => total + Number(pago.precio || 0), 0
)+ membresiasCajaDelMes

const ingresosVentasReporte = registrosVentasDelMes.reduce((total, registro) => total + registro.total, 0) - membresiasCajaDelMes

const ingresosReporte = ingresosMembresiasReporte + ingresosVentasReporte

const ingresosMembresiasMesAnterior = pagosMesAnterior.reduce(
  (total, pago) => total + Number(pago.precio || 0), 0
)+ membresiasCajaMesAnterior

const ingresosVentasMesAnterior = registrosVentasMesAnterior.reduce((total, registro) => total + registro.total, 0) - membresiasCajaMesAnterior

const ingresosMesAnterior = ingresosMembresiasMesAnterior + ingresosVentasMesAnterior

const diferenciaIngresos = ingresosReporte - ingresosMesAnterior

const porcentajeCambio = ingresosMesAnterior > 0
  ? (diferenciaIngresos / ingresosMesAnterior) * 100
  : ingresosReporte > 0 ? 100 : 0

const nuevasInscripciones = pagosDelMes.filter(
  pago => pago.modalidad === 'Inscripción inicial'
).length

const renovacionesReporte = pagosDelMes.filter(
  pago => pago.modalidad !== 'Inscripción inicial'
).length

const diasDelMes = mesGenerado
  ? new Date(
      Number(mesGenerado.slice(0, 4)),
      Number(mesGenerado.slice(5, 7)),
      0
    ).getDate()
  : 0

const ventasDiarias = Array.from({ length: diasDelMes }, (_, indice) => {
  const dia = String(indice + 1).padStart(2, '0')
  const fecha = `${mesGenerado}-${dia}`

  const pagosDia = pagosDelMes.filter(
    pago => (pago.fechaPago || pago.fechaInicio) === fecha
  )

  const ingresosMembresiasDia = pagosDia.reduce(
    (total, pago) => total + Number(pago.precio || 0), 0
  ) + cajaDelMes.filter(venta => venta.fecha === fecha)
    .reduce((total, venta) => total + sumaMembresiasEnVentaCaja(venta), 0)

  const ingresosVentasDiaBruto = registrosVentasDelMes
    .filter(registro => registro.fecha === fecha)
    .reduce((total, registro) => total + registro.total, 0)
  const ingresosVentasDiaReporte = ingresosVentasDiaBruto - cajaDelMes.filter(venta => venta.fecha === fecha)
    .reduce((total, venta) => total + sumaMembresiasEnVentaCaja(venta), 0)

  return {
    dia: indice + 1,
    ingresosMembresias: ingresosMembresiasDia,
    ingresosVentas: ingresosVentasDiaReporte,
    ingresos: ingresosMembresiasDia + ingresosVentasDiaReporte,
    cantidad: pagosDia.length + cajaDelMes.filter(venta => venta.fecha === fecha).length
  }
})

const maximoDiario = Math.max(
  0,
  ...ventasDiarias.map(dia => dia.ingresos)
)

const diaMayorIngreso = ventasDiarias.reduce(
  (mayor, dia) => dia.ingresos > mayor.ingresos ? dia : mayor,
  { dia: 0, ingresos: 0, cantidad: 0 }
)

const mayorVentaDiaria = Math.max(0, ...ventasDiarias.map(dia => dia.ingresosVentas))
const diasMayorVenta = ventasDiarias.filter(dia => mayorVentaDiaria > 0 && dia.ingresosVentas === mayorVentaDiaria)
const diaMasPagos = ventasDiarias.reduce(
  (mayor, dia) => dia.cantidad > mayor.cantidad ? dia : mayor,
  { dia: 0, ingresos: 0, cantidad: 0 }
)

const ventasSemanales = [1, 2, 3, 4, 5].map(semana => {
  const inicio = (semana - 1) * 7 + 1
  const fin = Math.min(semana * 7, diasDelMes)

  const pagosSemana = pagosDelMes.filter(pago => {
    const fecha = pago.fechaPago || pago.fechaInicio
    if (!fecha) return false

    const dia = Number(fecha.slice(8, 10))
    return dia >= inicio && dia <= fin
  })

  const ingresosMembresiasSemana = pagosSemana.reduce(
    (total, pago) => total + Number(pago.precio || 0), 0
  )

  const ingresosVentasSemana = registrosVentasDelMes
    .filter(registro => {
      const dia = Number((registro.fecha || '').slice(8, 10))
      return dia >= inicio && dia <= fin
    })
    .reduce((total, registro) => total + registro.total, 0)

  return {
    semana,
    inicio,
    fin,
    ingresosMembresias: ingresosMembresiasSemana,
    ingresosVentas: ingresosVentasSemana,
    ingresos: ingresosMembresiasSemana + ingresosVentasSemana,
    cantidad: pagosSemana.length
  }
}).filter(semana => semana.inicio <= diasDelMes)

const maximoSemanal = Math.max(
  0,
  ...ventasSemanales.map(semana => semana.ingresos)
)

const cobrosConMetodo = [
  ...pagosDelMes.map(pago => ({ metodo: pago.metodoPago, total: Number(pago.precio || 0) })),
  ...cajaDelMes.map(venta => ({ metodo: venta.metodo_pago, total: Number(venta.total) }))
]
const metodosPagoReporte = [...new Set(cobrosConMetodo.map(cobro => cobro.metodo || 'Sin especificar'))]
  .map(nombre => {
    const cobros = cobrosConMetodo.filter(cobro => (cobro.metodo || 'Sin especificar') === nombre)
    return { nombre, cantidad: cobros.length, ingresos: cobros.reduce((total, cobro) => total + cobro.total, 0) }
  })

const nombreMesReporte = mesGenerado
  ? new Date(
      Number(mesGenerado.slice(0, 4)),
      Number(mesGenerado.slice(5, 7)) - 1,
      1
    ).toLocaleDateString('es-GT', { month: 'long', year: 'numeric' })
  : ''
  const clientesPorVencer = fichasClientes
    .filter(cliente => {
      const diasRestantes = diferenciaDias(hoyMembresias, cliente.vencimiento)
      return cliente.activo !== false && diasRestantes >= -3 && diasRestantes <= 3
    })
    .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento))

  const pagosPendientes = fichasClientes
    .filter(cliente =>
      cliente.activo !== false &&
      cliente.vencimiento <= sumarDias(hoyMembresias, 3)
    )
    .sort((a, b) => a.vencimiento.localeCompare(b.vencimiento))

  const fechasGrupo = [
    [-3, 'Hace tres días'], [-2, 'Antier'], [-1, 'Ayer'],
    [0, 'Hoy'], [1, 'Mañana'], [2, 'Pasado mañana']
  ].map(([dias, etiqueta]) => {
    const fecha = sumarDias(hoyMembresias, dias)
    return { etiqueta, fecha, clientes: pagosPendientes.filter(cliente => cliente.vencimiento === fecha) }
  }).filter(grupo => grupo.clientes.length > 0)

  function compartirPendientes() {
    const bloques = fechasGrupo.map(({ etiqueta, fecha, clientes }) =>
      [`*${etiqueta} · ${formatearFecha(fecha)}*`, ...clientes.map(cliente =>
        `• ${cliente.nombre.trim().replace(/\s+/g, ' ')}`
      )].join('\n')
    )
    const mensaje = ['*Zona Fitness Club · Renovaciones pendientes*', ...bloques].join('\n\n')
    window.open(`https://wa.me/?text=${encodeURIComponent(mensaje)}`, '_blank', 'noopener,noreferrer')
  }

  function obtenerRecordatorioEnviado(cliente) {
    const dias = diferenciaDias(hoyMembresias, cliente.vencimiento)
    const clave = `${cliente.vencimiento}-${dias}`
    return (cliente.recordatoriosEnviados || []).find(registro => registro.clave === clave)
  }

  function obtenerAvisoPendiente(cliente) {
    if (cliente.activo === false || obtenerRecordatorioEnviado(cliente)) return null
    const diasRestantes = diferenciaDias(hoyMembresias, cliente.vencimiento)
    const configuracion = configuracionAvisos.find(
      aviso => aviso.diasAntes === diasRestantes && aviso.activo
    )
    return configuracion ? { ...configuracion, clave: `${cliente.vencimiento}-${diasRestantes}` } : null
  }

  function mostrarEstadoRecordatorio(cliente) {
    const enviado = obtenerRecordatorioEnviado(cliente)
    if (enviado) {
      return <span className="reminder-status" role="status"><Check size={15} /> Aviso enviado</span>
    }
    if (!obtenerAvisoPendiente(cliente)) {
      return <span className="reminder-status">Sin aviso programado para hoy</span>
    }
    return (
      <button type="button" className="whatsapp-button" onClick={() => prepararWhatsApp(cliente)}>
        <MessageCircle size={16} /> Enviar aviso
      </button>
    )
  }

  function prepararWhatsApp(cliente) {
    const avisoPendiente = obtenerAvisoPendiente(cliente) 

    if (!avisoPendiente) {
      setAviso({
        tipo: 'fecha',
        titulo: 'No hay un aviso pendiente',
        mensaje: 'Este cliente no tiene un recordatorio programado para hoy o el aviso correspondiente ya fue registrado como enviado.'
      })
      return
    }

    const familia = familiaDe(cliente.id)
    const telefono = familia?.telefono || cliente.telefono
    if (!/^[0-9]{8}$/.test(telefono || '')) {
      setAviso({
        tipo: 'fecha',
        titulo: 'Teléfono no válido',
        mensaje: 'El número de teléfono del cliente debe tener exactamente 8 dígitos para abrir WhatsApp.'
      })
      return
    }

   const mensaje = avisoPendiente.mensaje
  .replaceAll('{saludo}', obtenerSaludo())
  .replaceAll('{nombre}', cliente.nombre)
  .replaceAll('{fecha_vencimiento}', formatearFecha(cliente.vencimiento))
  .replaceAll('{dias}', String(Math.abs(avisoPendiente.diasAntes)))
    const url = `https://wa.me/502${telefono}?text=${encodeURIComponent(mensaje)}`
    window.open(url, '_blank', 'noopener,noreferrer')

    setAviso({
      tipo: 'confirmarRecordatorio',
      cliente,
      familia,
      clave: avisoPendiente.clave,
      diasAntes: avisoPendiente.diasAntes
    })
  }

  function confirmarRecordatorioEnviado() {
    if (aviso?.tipo !== 'confirmarRecordatorio') return

    const clienteId = aviso.cliente.id
    const registro = {
      clave: aviso.clave,
      diasAntes: aviso.diasAntes,
      fechaVencimiento: aviso.cliente.vencimiento,
      fechaEnviado: obtenerFecha()
    }

    setClientes(actuales =>
      actuales.map(cliente =>
        cliente.id === clienteId
          ? {
              ...cliente,
              recordatoriosEnviados: [
                ...(cliente.recordatoriosEnviados || []).filter(item => item.clave !== registro.clave),
                registro
              ]
            }
          : cliente
      )
    )

    setAviso(null)
  }

  function actualizarConfiguracionAviso(diasAntes, campo, valor) {
    setConfiguracionAvisos(actuales =>
      actuales.map(aviso =>
        aviso.diasAntes === diasAntes
          ? { ...aviso, [campo]: valor }
          : aviso
      )
    )
  }

  function obtenerTituloAviso(diasAntes) {
    if (diasAntes === 0) return 'Aviso el día del vencimiento'
    if (diasAntes > 0) return `Aviso ${diasAntes} días antes`
    return `Aviso ${Math.abs(diasAntes)} días después`
  }

  function obtenerDescripcionAviso(diasAntes) {
    if (diasAntes === 0) return 'Se prepara el día que termina la membresía.'
    if (diasAntes > 0) return `Se prepara ${diasAntes} días antes de la fecha de vencimiento.`
    return `Se prepara ${Math.abs(diasAntes)} días después de la fecha de vencimiento.`
  }

  function cambiarTipo(tipo) {
    setFormulario(actual => ({
      ...actual,
      tipo,
      precio: tipo === 'Mensual' ? '200' : '125',
      promocion: ''
    }))
  }

  function abrirEdicionCliente(cliente) {
    setFormulario({
      nombre: cliente.nombre,
      telefono: cliente.telefono,
      fechaInicio: cliente.fechaInicio,
      tipo: cliente.tipo,
      precio: String(cliente.precio || (cliente.tipo === 'Mensual' ? '200' : '125')),
      metodoPago: cliente.metodoPago || 'Efectivo',
      promocion: cliente.promocion || '',
      precioEspecialActivo: cliente.precioEspecialActivo === true,
      precioEspecial: cliente.precioEspecial !== undefined && cliente.precioEspecial !== null
        ? String(cliente.precioEspecial) : ''
    })

    setClienteEditando(cliente.id)
    setMostrarFormulario(true)
    setClienteExpandido(null)
  }

  function cancelarEdicionCliente() {
  if (altaFamiliarEnCurso.current) return
  setFamiliaAltaId('')
  operacionAltaFamiliar.current = null
  setFormulario({
    nombre: '',
    telefono: '',
    fechaInicio: fechaGuatemala(),
    tipo: 'Mensual',
    precio: '200',
    metodoPago: 'Efectivo',
    promocion: ''
  })

  setClienteEditando(null)
  setCobrarInscripcion(false)
  setClienteExpandido(null)
  setMostrarFormulario(false)
}

  async function guardarCliente(confirmarNombre = false) {
    if (altaFamiliarEnCurso.current) return
    const nombre = convertirNombre(formulario.nombre.trim().replace(/\s+/g, ' '))
    const fichaActual = fichasClientes.find(cliente => cliente.id === clienteEditando)
    if (clienteEditando && !fichaActual) {
      setAviso({ tipo: 'fecha', titulo: 'Ficha eliminada', mensaje: 'Esta ficha ya se eliminó del directorio.' })
      return
    }
    if ((!fichaActual || formulario.nombre.trim() !== fichaActual.nombre.trim()) &&
        !nombreClienteCompleto(nombre, clienteEditando ? 3 : 2)) {
      setAviso({ tipo: 'fecha', titulo: 'Revisa el nombre',
        mensaje: clienteEditando
          ? 'Escribe al menos un nombre y dos apellidos.'
          : 'Escribe al menos un nombre y un apellido. Usa solo letras en el nombre.' })
      return
    }

    if (!editandoPaquete && (
      !formulario.fechaInicio ||
      formulario.fechaInicio.slice(0, 4) !== String(new Date().getFullYear())
    )) {
      setAviso({
        tipo: 'fecha',
        titulo: 'Fecha no válida',
        mensaje: 'La fecha de inscripción debe pertenecer al año actual.'
      })
      return
    }

    const vincularFamilia = !clienteEditando && Boolean(familiaAltaId)
    if (vincularFamilia && !familiaAlta) {
      setAviso({ tipo: 'fecha', titulo: 'Revisa la familia', mensaje: 'Selecciona una familia disponible.' })
      return
    }
    const telefonoLimpio = vincularFamilia ? '' : formulario.telefono.trim()
    const clienteExistente = telefonoLimpio && telefonoLimpio !== fichaActual?.telefono?.trim()
      && clientesDirectorio.find(cliente => cliente.telefono?.trim() === telefonoLimpio && cliente.id !== clienteEditando)

    if (!clienteEditando && familias.some(familia => familia.telefono === telefonoLimpio)) {
      setAviso({ tipo: 'fecha', titulo: 'Teléfono familiar',
        mensaje: 'Elige esta familia en Vincular a una familia existente y vuelve a guardar.' })
      return
    }

    if (clienteExistente) {
      setAviso({ tipo: 'duplicado', cliente: clienteExistente })
      return
    }

    if (clienteEditando && !validacionPrecioEspecial.valido) {
      setAviso({ tipo: 'fecha', titulo: 'Revisa el precio especial', mensaje: validacionPrecioEspecial.error })
      return
    }

    // El precio especial vive en la ficha y solo afecta cobros futuros:
    // el historial de pagos conserva el monto que realmente se cobró.
    const camposPrecioEspecial = fichaActual ? (formulario.precioEspecialActivo
      ? {
          precioEspecialActivo: true,
          precioEspecial: validacionPrecioEspecial.monto,
          precioEspecialDesde: fichaActual.precioEspecialActivo === true && Number(fichaActual.precioEspecial) === validacionPrecioEspecial.monto
            ? fichaActual.precioEspecialDesde || obtenerFecha() : obtenerFecha()
        }
      : { precioEspecialActivo: false }) : {}
    const mensajePrecioEspecial = !fichaActual ? ''
      : formulario.precioEspecialActivo
        ? (fichaActual.precioEspecialActivo === true && Number(fichaActual.precioEspecial) === validacionPrecioEspecial.monto
          ? 'Cambios guardados' : `Precio especial guardado · Q${validacionPrecioEspecial.monto.toFixed(2)}`)
        : fichaActual.precioEspecialActivo === true ? 'Precio especial desactivado · vuelve a la tarifa habitual' : 'Cambios guardados'

    if (editandoPaquete) {
      setClientes(actuales => actuales.map(cliente => cliente.id === clienteEditando
        ? { ...cliente, nombre, telefono: telefonoLimpio, ...camposPrecioEspecial } : cliente))
      cancelarEdicionCliente()
      notificar(mensajePrecioEspecial)
      return
    }

    if (altaNavidena && formulario.fechaInicio > hoyMembresias) {
      setAviso({ tipo: 'fecha', titulo: 'Fecha de pago no válida', mensaje: 'Registra la fecha real en que se recibió el pago del paquete.' })
      return
    }

    if (!clienteEditando && nombre.split(' ').length === 2 && !confirmarNombre) {
      setAviso({ tipo: 'sinSegundoApellido', nombre })
      return
    }

    if (clienteEditando) {
      setClientes(actuales =>
        actuales.map(cliente => {
          if (cliente.id !== clienteEditando) return cliente

          // Si no cambió ningún dato de la membresía (por ejemplo, solo se activó el
          // precio especial), el último pago del historial queda intacto.
          const cambioMembresia = formulario.fechaInicio !== cliente.fechaInicio
            || formulario.tipo !== cliente.tipo
            || formulario.metodoPago !== (cliente.metodoPago || 'Efectivo')
            || (promocionSeleccionada?.nombre || '') !== (cliente.promocion || '')
            || String(precioFinal) !== String(cliente.precio || (cliente.tipo === 'Mensual' ? PRECIO_MENSUAL : PRECIO_QUINCENAL))
          if (!cambioMembresia) {
            return { ...cliente, nombre, telefono: telefonoLimpio, ...camposPrecioEspecial }
          }

          const historial = obtenerHistorial(cliente)
          const ultimo = historial.at(-1)
          const diaCobro = formulario.tipo === 'Mensual'
            ? (ultimo?.tipo === 'Mensual' && formulario.fechaInicio === ultimo.fechaInicio && ultimo.diaCobro)
              || diaDelMes(formulario.fechaInicio)
            : null
          const nuevoVencimiento = diaCobro ? sumarMesesCalendario(formulario.fechaInicio, 1, diaCobro)
            : calcularVencimiento(formulario.fechaInicio, formulario.tipo)
          const historialActualizado = historial.map((registro, indice) =>
            indice === historial.length - 1
              ? {
                  ...registro,
                  fechaInicio: formulario.fechaInicio,
                  fechaFin: nuevoVencimiento,
                  diaCobro,
                  tipo: formulario.tipo,
                  precio: precioFinal,
                  metodoPago: formulario.metodoPago,
                  promocion: promocionSeleccionada?.nombre || ''
                }
              : registro
          )

          return {
            ...cliente,
            nombre,
            telefono: telefonoLimpio,
            fechaInicio: formulario.fechaInicio,
            tipo: formulario.tipo,
            precio: precioFinal,
            metodoPago: formulario.metodoPago,
            promocion: promocionSeleccionada?.nombre || '',
            vencimiento: nuevoVencimiento,
            historialMembresias: historialActualizado,
            ...camposPrecioEspecial
          }
        })
      )

      cancelarEdicionCliente()
      notificar(mensajePrecioEspecial)
      return
    }
    const promocionInscripcion = registroPromocionInscripcion(promocionInscripcionAlta, formulario.fechaInicio)
    const precioCobrado = Number(precioFinal) + cuotaInscripcionAlta
    const registroInicial = {
      id: Date.now() + 1,
      numeroRecibo: obtenerSiguienteNumeroRecibo(clientes),
      fechaInicio: formulario.fechaInicio,
      fechaFin: fechaVencimiento,
      tipo: formulario.tipo,
      ...(!paqueteAlta && formulario.tipo === 'Mensual' && { diaCobro: diaDelMes(formulario.fechaInicio) }),
      precio: precioCobrado,
      metodoPago: formulario.metodoPago,
      promocion: promocionSeleccionada?.nombre || '',
      fechaPago: formulario.fechaInicio,
      fechaRegistro: fechaGuatemala(),
      incluyeInscripcion: Boolean(promocionInscripcion) || cobrarInscripcion,
      ...(promocionInscripcion && { promocionInscripcion, cuotaInscripcion: cuotaInscripcionAlta }),
      modalidad: 'Inscripción inicial',
      ...paqueteAlta
    }

    let nuevoCliente = {
      id: vincularFamilia ? (operacionAltaFamiliar.current ||= crypto.randomUUID()) : Date.now(),
      ...formulario,
      nombre,
      precio: precioFinal,
      promocion: promocionSeleccionada?.nombre || '',
      telefono: telefonoLimpio,
      vencimiento: fechaVencimiento,
      ...(paqueteAlta ? { fechaInicio: paqueteAlta.fechaInicio, tipo: paqueteAlta.tipo } : {}),
      ...(promocionInscripcion && { promocionInscripcion }),
      activo: true,
      recordatoriosEnviados: [],
      historialMembresias: [registroInicial]
    }

    if (vincularFamilia) {
      altaFamiliarEnCurso.current = true
      setGuardandoAltaFamiliar(true)
      try {
        const { data, error } = await supabase.rpc('inscribir_familiar_administracion', {
          p_familia: familiaAltaId,
          p_cliente: nuevoCliente
        })
        if (error) throw error
        if (!data?.cliente || !data?.familia) throw new Error('No se recibió la confirmación de la inscripción.')
        nuevoCliente = data.cliente
        setFamilias(actuales => [...actuales.filter(familia => familia.id !== data.familia.id), data.familia])
        operacionAltaFamiliar.current = null
      } catch (error) {
        setAviso({ tipo: 'fecha', titulo: 'No se confirmó la inscripción', mensaje: error.code === 'PGRST202'
          ? 'Aplica en Supabase la actualización de inscripción familiar desde Administración.'
          : error.message || 'Vuelve a pulsar Guardar cliente para confirmar la misma inscripción.' })
        return
      } finally {
        altaFamiliarEnCurso.current = false
        setGuardandoAltaFamiliar(false)
      }
    }

    setClientes(actuales => [...actuales.filter(cliente => cliente.id !== nuevoCliente.id), nuevoCliente])
    setFamiliaAltaId('')
    setFormulario({
      nombre: '',
      telefono: '',
      fechaInicio: fechaGuatemala(),
      tipo: 'Mensual',
      precio: '200',
      metodoPago: 'Efectivo',
      promocion: ''
    })
    setMostrarFormulario(false)
    setCobrarInscripcion(false)
    setErrorRecibo('')
    setAviso({
      tipo: 'renovacionExitosa',
      cliente: nuevoCliente,
      registro: nuevoCliente.historialMembresias[0],
      esNuevoCliente: true
    })
  }

  function abrirRenovacion(cliente) {
    const vigente = membresiaVigente(cliente.vencimiento, hoyMembresias)
    setClienteRenovando(cliente)

    const tipoAnterior = obtenerUltimaMembresia(cliente)?.tipo || cliente.tipo
    setFormularioRenovacion({
      modalidad: vigente ? 'anticipado' : 'normal',
      tipo: tipoAnterior === 'Quincenal' ? 'Quincenal' : 'Mensual',
      metodoPago: 'Efectivo',
      promocion: '',
      fechaPago: fechaGuatemala(),
      fechaInicioManual: ''
    })

    setMembresiaExpandida(null)
  }

  function cerrarRenovacion() {
    setClienteRenovando(null)
    setFormularioRenovacion({
      modalidad: 'normal',
      tipo: 'Mensual',
      metodoPago: 'Efectivo',
      promocion: '',
      fechaPago: fechaGuatemala(),
      fechaInicioManual: ''
    })
  }

  function guardarRenovacion(evento) {
    evento.preventDefault()
    if (!clienteRenovando) return

    const clienteActual = fichasClientes.find(cliente => cliente.id === clienteRenovando.id)
    if (!clienteActual) {
      cerrarRenovacion()
      setAviso({ tipo: 'fecha', titulo: 'Ficha eliminada', mensaje: 'Esta ficha ya se eliminó del directorio.' })
      return
    }

    const vigente = membresiaVigente(clienteActual.vencimiento, hoyMembresias)

    if (renovacionNavidena && clienteActual.tipo === tipoPaqueteNavidad && vigente) {
      setAviso({ tipo: 'fecha', titulo: 'Paquete ya registrado', mensaje: 'Esta persona ya tiene un paquete navideño vigente o programado.' })
      return
    }

    if (!renovacionNavidena && clienteActual.tipo === tipoPaqueteNavidad &&
        (hoyMembresias < clienteActual.fechaInicio || (vigente && formularioRenovacion.modalidad !== 'anticipado'))) {
      setAviso({ tipo: 'fecha', titulo: 'El paquete ya está pagado', mensaje: 'La siguiente renovación debe comenzar después de que termine el paquete navideño.' })
      return
    }

    if (!renovacionNavidena && !vigente && formularioRenovacion.modalidad === 'anticipado') {
      setAviso({
        tipo: 'fecha',
        titulo: 'Modalidad no disponible',
        mensaje: 'Este cliente ya tiene su membresía vencida. Elige Renovación normal.'
      })
      return
    }

    const fechaPagoSeleccionada = formularioRenovacion.fechaPago || hoyMembresias

    if (fechaPagoSeleccionada > fechaGuatemala()) {
      setAviso({
        tipo: 'fecha',
        titulo: 'Fecha de pago no válida',
        mensaje: 'La fecha de pago no puede ser posterior a hoy.'
      })
      return
    }

    const inicioManual = formularioRenovacion.fechaInicioManual
    if (!renovacionNavidena && formularioRenovacion.modalidad !== 'anticipado' && inicioManual && (
      inicioManual > fechaPagoSeleccionada ||
      (clienteActual.vencimiento && inicioManual < clienteActual.vencimiento)
    )) {
      setAviso({
        tipo: 'fecha', titulo: 'Revisa el inicio de la membresía',
        mensaje: 'Elige una fecha entre el vencimiento anterior y la fecha en que recibiste el pago.'
      })
      return
    }

    const paqueteConfirmado = renovacionNavidena
      ? registrarPaquete(clienteActual, promocionRenovacion, fechaPagoSeleccionada) : null
    const fechaInicio = paqueteConfirmado?.fechaInicio ?? fechaInicioRenovacion
    const fechaFin = paqueteConfirmado?.fechaFin ?? fechaFinRenovacion
    const vigenciaAnteriorHasta = fechaInicio > fechaPagoSeleccionada ? clienteActual.vencimiento : null

    const nuevoRegistro = {
      id: Date.now(),
      numeroRecibo: obtenerSiguienteNumeroRecibo(clientes),
      fechaInicio,
      fechaFin,
      tipo: formularioRenovacion.tipo,
      ...(!paqueteConfirmado && cicloMensual && { diaCobro: cicloMensual.diaCobro }),
      precio: precioRenovacion,
      ...(calculoRenovacion.origen === 'especial' && { precioEspecial: calculoRenovacion.importe }),
      ...(calculoRenovacion.precioEspecialOmitido !== null && { precioEspecialOmitido: calculoRenovacion.precioEspecialOmitido }),
      metodoPago: formularioRenovacion.metodoPago,
      promocion: promocionRenovacion?.nombre || '',
      fechaPago: fechaPagoSeleccionada,
      fechaRegistro: fechaGuatemala(),
      modalidad: vigente && formularioRenovacion.modalidad === 'anticipado'
        ? 'Pago anticipado'
        : 'Renovación normal',
      ...(paqueteConfirmado ? { ...paqueteConfirmado, modalidad: 'Paquete pagado' } : {})
    }

    setClientes(actuales =>
      actuales.map(cliente => {
        if (cliente.id !== clienteActual.id) return cliente

        return {
          ...cliente,
          fechaInicio,
          tipo: nuevoRegistro.tipo,
          vigenciaAnteriorHasta: nuevoRegistro.vigenciaAnteriorHasta || vigenciaAnteriorHasta,
          precio: precioRenovacion,
          metodoPago: formularioRenovacion.metodoPago,
          promocion: promocionRenovacion?.nombre || '',
          vencimiento: fechaFin,
          activo: true,
          historialMembresias: [
            ...obtenerHistorial(cliente),
            nuevoRegistro
          ]
        }
      })
    )

    cerrarRenovacion()
    setErrorRecibo('')
    setAviso({
      tipo: 'renovacionExitosa',
      cliente: clienteActual,
      registro: nuevoRegistro
    })
  }

  async function generarReciboYEnviarWhatsApp() {
    if (!aviso?.cliente || !aviso?.registro || generandoRecibo) return

    const { cliente, registro } = aviso

    const familia = familiaDe(cliente.id ?? registro.clienteId)
    const telefono = familia?.telefono ?? cliente.telefono ?? registro.telefonoCliente
    if (!/^[0-9]{8}$/.test(telefono || '')) {
      setErrorRecibo('El número de teléfono del cliente debe tener exactamente 8 dígitos para abrir WhatsApp.')
      return
    }

    setGenerandoRecibo(true)
    setErrorRecibo('')

    try {
      const imagen = await crearImagenRecibo(registro, cliente.nombre)
      const nombreArchivo = `Recibo-${formatearNumeroRecibo(registro.numeroRecibo)}.png`

      const mensaje = `${obtenerSaludo()}, ${cliente.nombre}. Le compartimos su recibo de pago No. ${formatearNumeroRecibo(registro.numeroRecibo)} de Zona Fitness Club.${registro.tipo === tipoPaqueteNavidad ? ` Paquete navideño pagado del ${formatearFecha(registro.fechaInicio)} al ${formatearFecha(registro.fechaFin)}.` : ''} ¡Gracias por su preferencia! 💪`

      // En celular: menú Compartir del teléfono con la imagen ya adjunta
      const archivoRecibo = new File([imagen], nombreArchivo, { type: 'image/png' })
      const esMovil = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

      if (esMovil && !familia && navigator.canShare && navigator.canShare({ files: [archivoRecibo] })) {
        try {
          await navigator.share({ files: [archivoRecibo], text: mensaje })
          setAviso({ tipo: 'reciboGenerado', cliente, registro, compartido: true, nombreArchivo })
          return
        } catch (errorCompartir) {
          if (errorCompartir?.name === 'AbortError') return
        }
      }

      let copiado = false
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': imagen })])
        copiado = true
      } catch {
        copiado = false
      }

      if (!copiado) {
        const enlaceDescarga = document.createElement('a')
        enlaceDescarga.href = URL.createObjectURL(imagen)
        enlaceDescarga.download = nombreArchivo
        enlaceDescarga.click()
        setTimeout(() => URL.revokeObjectURL(enlaceDescarga.href), 1000)
      }

      const url = `https://wa.me/502${telefono}?text=${encodeURIComponent(mensaje)}`
      window.open(url, '_blank', 'noopener,noreferrer')

      setAviso({
        tipo: 'reciboGenerado',
        cliente,
        registro,
        copiado,
        whatsappUrl: url,
        nombreArchivo
      })
    } catch (error) {
      console.error('Error generando el recibo:', error)
      setErrorRecibo('No se pudo generar el recibo. Intenta de nuevo.')
    } finally {
      setGenerandoRecibo(false)
    }
  }

  function cambiarEstadoCliente(cliente) {
    const titular = cliente.archivado && clientesDirectorio.find(actual =>
      cliente.telefono?.trim() && actual.telefono?.trim() === cliente.telefono.trim())
    if (titular) {
      setAviso({ tipo: 'fecha', titulo: 'El teléfono está en uso',
        mensaje: `El teléfono de esta ficha quedó registrado a nombre de ${titular.nombre}. Cambia el número en esa ficha antes de reactivar la anterior.` })
      return
    }

    setClientes(actuales =>
      actuales.map(actual =>
        actual.id === cliente.id
          ? { ...actual, activo: actual.activo === false, archivado: false,
              inactivoDesde: actual.activo === false ? null : new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Guatemala' }).format(new Date()) }
          : actual
      )
    )
    setMembresiaExpandida(null)
  }

  function guardarPromocion(evento) {
    evento.preventDefault()

    if (formularioPromo.aplicaA !== tipoPaqueteNavidad && formularioPromo.fechaFin < formularioPromo.fechaInicio) {
      setAviso({
        tipo: 'fecha',
        titulo: 'Fechas incorrectas',
        mensaje: 'La fecha de finalización no puede ser anterior a la fecha de inicio.'
      })
      return
    }

    const nombreRepetido = promociones.some(promo =>
      promo.nombre.trim().toLowerCase() === formularioPromo.nombre.trim().toLowerCase() &&
      promo.id !== promocionEditando
    )

    if (nombreRepetido) {
      setAviso({
        tipo: 'fecha',
        titulo: 'Nombre repetido',
        mensaje: 'Ya existe una promoción con ese nombre. Utiliza otro nombre.'
      })
      return
    }

    const esInscripcion = formularioPromo.aplicaA === TIPO_PROMOCION_INSCRIPCION
    if (esInscripcion) {
      const precioInscripcion = Number(formularioPromo.precio || 0)
      const dias = Number(formularioPromo.diasMedicion)
      if (!formularioPromo.fechaInicio || !formularioPromo.fechaFin) {
        setAviso({ tipo: 'fecha', titulo: 'Faltan las fechas', mensaje: 'Indica la fecha de inicio y de finalización de la promoción.' })
        return
      }
      if (!Number.isFinite(precioInscripcion) || precioInscripcion < 0 || precioInscripcion > CUOTA_INSCRIPCION) {
        setAviso({ tipo: 'fecha', titulo: 'Revisa el precio', mensaje: `La inscripción promocional debe estar entre Q0 y Q${CUOTA_INSCRIPCION}.` })
        return
      }
      if (formularioPromo.medicionGratis && (!Number.isInteger(dias) || dias < 1 || dias > 365)) {
        setAviso({ tipo: 'fecha', titulo: 'Revisa la vigencia', mensaje: 'Indica entre 1 y 365 días para usar la medición gratis.' })
        return
      }
    }

    const { medicionGratis, ...camposPromo } = formularioPromo
    const datos = {
      ...camposPromo,
      nombre: formularioPromo.nombre.trim(),
      precio: formularioPromo.aplicaA === tipoPaqueteNavidad ? precioNavidad : String(Number(formularioPromo.precio || 0)),
      ...(formularioPromo.aplicaA === tipoPaqueteNavidad
        ? { fechaInicio: '', fechaFin: '', activa: formularioPromo.activa !== false } : {}),
      ...(esInscripcion ? {
        activa: formularioPromo.activa !== false,
        beneficios: { inscripcionGratis: Number(formularioPromo.precio || 0) === 0, medicionGratis: Boolean(medicionGratis) },
        elegibilidadMedicion: 'nuevos',
        diasMedicion: Number(formularioPromo.diasMedicion) || 60
      } : {})
    }

    if (promocionEditando) {
      setPromociones(actuales =>
        actuales.map(promo =>
          promo.id === promocionEditando ? { ...promo, ...datos } : promo
        )
      )
    } else {
      setPromociones(actuales => [...actuales, { id: Date.now(), ...datos }])
    }

    setFormularioPromo(formularioPromoInicial)
    setPromocionEditando(null)
    setMostrarFormularioPromo(false)
    setPromocionExpandida(null)
    notificar(promocionEditando ? 'Promoción actualizada' : 'Promoción guardada')
  }

  function editarPromocion(promo) {
    setFormularioPromo({
      nombre: promo.nombre,
      precio: promo.precio,
      fechaInicio: promo.fechaInicio,
      fechaFin: promo.fechaFin,
      aplicaA: promo.aplicaA,
      activa: promo.activa,
      ...(esPromocionInscripcion(promo) && {
        medicionGratis: promo.beneficios?.medicionGratis === true,
        diasMedicion: String(promo.diasMedicion ?? 60),
        descripcion: promo.descripcion || ''
      })
    })
    setPromocionEditando(promo.id)
    setMostrarFormularioPromo(true)
    setPromocionExpandida(null)
  }

  function cancelarFormularioPromo() {
    setFormularioPromo(formularioPromoInicial)
    setPromocionEditando(null)
    setMostrarFormularioPromo(false)
    setPromocionExpandida(null)
  }

  function solicitarEliminar(cliente) {
    setErrorEliminarCliente('')
    setAviso({ tipo: 'eliminar', cliente })
  }

  function solicitarEliminarPromocion(promo) {
    setAviso({ tipo: 'eliminarPromocion', promocion: promo })
  }

  async function confirmarEliminar() {
    if (!aviso || eliminandoCliente) return

    if (aviso.tipo === 'eliminar' && aviso.cliente) {
      setEliminandoCliente(true)
      setErrorEliminarCliente('')
      try {
        const { data, error } = await supabase.rpc('eliminar_ficha_cliente', {
          p_cliente: String(aviso.cliente.id)
        })
        if (error) throw error
        setClientes(actuales => actuales.map(cliente => cliente.id === aviso.cliente.id ? data : cliente))
        setClienteExpandido(null)
        setMembresiaExpandida(null)
        setRecepcionRevision(revision => revision + 1)
      } catch (error) {
        setErrorEliminarCliente(error.code === 'PGRST202'
          ? 'Aplica la actualización para eliminar fichas en Supabase.'
          : error.message || 'No se pudo eliminar la ficha. Intenta de nuevo.')
        return
      } finally {
        setEliminandoCliente(false)
      }
    }

    if (aviso.tipo === 'eliminarPromocion' && aviso.promocion) {
      setPromociones(actuales =>
        actuales.filter(promo => promo.id !== aviso.promocion.id)
      )
      setPromocionExpandida(null)
    }

    setAviso(null)
  }

  function solicitarEliminarFamilia(familia) {
    setErrorEliminarFamilia('')
    setAviso({ tipo: 'eliminarFamilia', familia })
  }

  async function confirmarEliminarFamilia() {
    if (eliminandoFamilia || aviso?.tipo !== 'eliminarFamilia') return
    const { familia } = aviso
    setEliminandoFamilia(true)
    setErrorEliminarFamilia('')
    try {
      const { error } = await supabase.rpc('eliminar_familia_cliente', {
        p_id: familia.id, p_responsable: familia.responsable, p_telefono: familia.telefono,
        p_integrantes: familia.integrantes
      })
      if (error) throw error
      setFamilias(actuales => actuales.filter(item => item.id !== familia.id))
      setAviso(null)
    } catch (error) {
      setErrorEliminarFamilia(error.code === 'PGRST202' ? 'Aplica en Supabase la actualización para eliminar familias.'
        : error.message || 'No se pudo eliminar la familia. Intenta de nuevo.')
    } finally {
      setEliminandoFamilia(false)
    }
  }

  function cerrarAviso() {
    if (eliminandoCliente || eliminandoFamilia) return
    setAviso(null)
  }

  function cambiarDisponibilidadNavidad(id) {
    setPromociones(actuales => actuales.map(promo => promo.id === id
      && (promo.aplicaA === tipoPaqueteNavidad || esPromocionInscripcion(promo))
      ? { ...promo, activa: promo.activa === false } : promo))
  }

  function estadoPromocion(promo) {
    if (promo.aplicaA === tipoPaqueteNavidad) return promo.activa === false ? 'Desactivada' : 'Activa'
    if (esPromocionInscripcion(promo)) return estadoVigencia(promo, fechaGuatemala())
    const hoy = obtenerFecha()
    if (hoy < promo.fechaInicio) return 'Próximamente'
    if (hoy > promo.fechaFin) return 'Vencida'
    return 'Activa'
  }

  function estadoMembresia(cliente) {
    if (cliente.archivado) return 'Archivado'
    if (cliente.activo === false) return 'Inactivo'
    if (cliente.tipo === tipoPaqueteNavidad && cliente.fechaInicio > hoyMembresias &&
        !membresiaVigente(cliente.vigenciaAnteriorHasta, hoyMembresias)) return 'Programada'
    if (!membresiaVigente(cliente.vencimiento, hoyMembresias)) return 'Vencida'
    return 'Vigente'
  }

  function textoVencimiento(cliente) {
    const dias = diferenciaDias(hoyMembresias, cliente.vencimiento)
    if (dias === 0) return 'Venció hoy'
    if (dias === 1) return 'Vence mañana'
    if (dias > 1) return `Vence en ${dias} días`
    return `Venció hace ${Math.abs(dias)} días`
  }

  // ENVÍO DE REPORTES POR EMAILJS
  async function enviarReporte(evento) {
    evento.preventDefault()

    if (enviandoReporte) return

    if (!reporte.seccion || !reporte.descripcion.trim()) {
      setResultadoReporte({
        tipo: 'error',
        mensaje: 'Selecciona la sección y describe el error antes de enviar.'
      })
      return
    }

    if (reporte.descripcion.trim().length < 10) {
      setResultadoReporte({
        tipo: 'error',
        mensaje: 'La descripción debe tener al menos 10 caracteres.'
      })
      return
    }

    setEnviandoReporte(true)
    setResultadoReporte(null)

    const ahora = new Date()

    const parametros = {
      reporter_name: reporte.nombre.trim() || 'No especificado',
      section: reporte.seccion,
      description: reporte.descripcion.trim(),
      report_date: ahora.toLocaleDateString('es-GT'),
      report_time: ahora.toLocaleTimeString('es-GT'),
      to_email: 'sthibermartinez280@gmail.com'
    }

    try {
      const respuesta = await fetch(
        'https://api.emailjs.com/api/v1.0/email/send',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            service_id: EMAILJS_SERVICE_ID,
            template_id: EMAILJS_TEMPLATE_ID,
            user_id: EMAILJS_PUBLIC_KEY,
            template_params: parametros
          })
        }
      )

      const detalle = await respuesta.text()

      if (!respuesta.ok) {
        throw new Error(
          `EmailJS respondió con error (${respuesta.status}): ${detalle}`
        )
      }

      setResultadoReporte({
        tipo: 'exito',
        mensaje: '¡Reporte enviado correctamente! El correo fue aceptado por EmailJS.'
      })

      setReporte({
        nombre: '',
        seccion: '',
        descripcion: ''
      })

    } catch (error) {
      console.error('Error al enviar el reporte:', error)

      setResultadoReporte({
        tipo: 'error',
        mensaje: `No se pudo enviar el reporte: ${error.message || 'Error desconocido.'}`
      })

    } finally {
      setEnviandoReporte(false)
    }
  }

  return (
  <div className={`app ${modoOscuro ? 'dark-mode' : ''}`}>
{mostrarConfirmacionCerrarSesion && (
  <div className="logout-modal-overlay">
    <div className="logout-modal">
      <div className="logout-modal-icon">
        <AlertTriangle size={26} />
      </div>

      <h3>¿Cerrar sesión?</h3>

      <p>
        ¿Estás seguro de que deseas cerrar tu sesión?
        Tendrás que ingresar nuevamente para acceder al sistema.
      </p>

      <div className="logout-modal-actions">
        <button
          type="button"
          className="logout-cancel"
          onClick={() => setMostrarConfirmacionCerrarSesion(false)}
        >
          Cancelar
        </button>

        <button
          type="button"
          className="logout-confirm"
          onClick={async () => {
            await supabase.auth.signOut({ scope: 'local' })
          }}
        >
          Sí, cerrar sesión
        </button>
      </div>
    </div>
  </div>
)}
      <aside className={`sidebar ${menuMovilAbierto ? 'sidebar-open' : ''}`}>
        <div className="brand">
          <h2>ZONA FITNESS CLUB</h2>
          <small>Donde empieza tu cambio</small>
        </div>

        <p className="menu-title">Menú principal</p>

        <nav>
          {menu.filter(item => item.nombre !== 'Corte de caja' || puedeUsarCorte).map(item => {
            const Icono = item.icono
            return (
              <button
                key={item.nombre}
                className={seccion === item.nombre ? 'active' : ''}
                onClick={() => abrirSeccion(item.nombre)}
              >
                <Icono size={19} strokeWidth={2} />
                <span>{item.nombre}</span>
              </button>
            )
          })}
        </nav>
      </aside>
      <BarraInferior etiqueta="Navegación principal" items={[
        { clave: 'Inicio', etiqueta: 'Inicio', Icono: LayoutDashboard, activo: seccion === 'Inicio' && !hojaMasAbierta, alPulsar: () => { abrirSeccion('Inicio'); window.scrollTo(0, 0) } },
        { clave: 'Instructores', etiqueta: 'Instructores', Icono: UserCog, activo: seccion === 'Instructores' && !hojaMasAbierta, alPulsar: () => { abrirSeccion('Instructores'); window.scrollTo(0, 0) } },
        { clave: 'Clientes', etiqueta: 'Clientes', Icono: Users, activo: seccion === 'Clientes' && !hojaMasAbierta, alPulsar: () => { abrirSeccion('Clientes'); window.scrollTo(0, 0) } },
        { clave: 'Ventas diarias', etiqueta: 'Caja', titulo: 'Caja y ventas diarias', Icono: Wallet, activo: seccion === 'Ventas diarias' && !hojaMasAbierta, alPulsar: () => { abrirSeccion('Ventas diarias'); window.scrollTo(0, 0) } },
        { clave: 'Más', etiqueta: 'Más', titulo: 'Más secciones', Icono: LayoutGrid, abreHoja: true, hojaAbierta: hojaMasAbierta, activo: hojaMasAbierta || !SECCIONES_BARRA.includes(seccion), alPulsar: () => setHojaMasAbierta(abierta => !abierta) }
      ]} />
      <HojaOpciones abierta={hojaMasAbierta} titulo="Más secciones" descripcion="Todas las herramientas del panel administrativo." alCerrar={cerrarHojaMas}
        alElegir={nombre => { abrirSeccion(nombre); window.scrollTo(0, 0) }}
        opciones={menu.filter(item => !SECCIONES_BARRA.includes(item.nombre) && (item.nombre !== 'Corte de caja' || puedeUsarCorte)).map(item => ({ clave: item.nombre, etiqueta: item.nombre, Icono: item.icono, activo: seccion === item.nombre }))} />
<button
  type="button"
  className={`mobile-menu-backdrop ${menuMovilAbierto ? 'visible' : ''}`}
  onClick={() => setMenuMovilAbierto(false)}
  aria-label="Cerrar menú"
  tabIndex={menuMovilAbierto ? 0 : -1}
/>
      <main className="main">
        <header className="topbar">
<button
  type="button"
  className="mobile-menu-button"
  onClick={() => setMenuMovilAbierto(true)}
  aria-label="Abrir menú"
  aria-expanded={menuMovilAbierto}
>
  <Menu size={22} />
</button>
  <h1>{seccion}</h1>

  <div className="topbar-actions">
    <button
      className="theme-toggle"
onClick={cambiarTema}      title={modoOscuro ? 'Activar modo claro' : 'Activar modo oscuro'}
      aria-label={modoOscuro ? 'Activar modo claro' : 'Activar modo oscuro'}
    >
      {modoOscuro ? <Sun size={20} /> : <Moon size={20} />}
    </button>

<div className="user">
  <span>{user.email || 'Administrador'}</span>
  <div className="avatar">A</div>
<button
  type="button"
  className="logout-button"
  onClick={() => setMostrarConfirmacionCerrarSesion(true)}
  title="Cerrar sesión"
>
  Cerrar sesión
</button>
</div>
  </div>
</header>

        {errorDatos && <div className="cloud-error" role="alert">{errorDatos}</div>}

        <div key={seccion} className="vista-seccion">

        {/* INICIO */}
        {seccion === 'Inicio' && (
          <>
            <div className="welcome">
              <div>
                <h2>Resumen del gimnasio</h2>
                <p>{fechaLargaHoy}</p>
              </div>
              <span className="welcome-estado">{clientesActivos.filter(cliente => cliente.activo !== false).length} membresías vigentes</span>
            </div>

            {promocionVisibleInicio && (
              <TarjetaPromocion promocion={promocionVisibleInicio} estado={estadoPromocion(promocionVisibleInicio)}
                acciones={<button type="button" className="cancel-button" onClick={() => abrirSeccion('Promociones')}>Ver detalle</button>} />
            )}

            <TareasInicio puedeEditarPendiente={user.id === '957283e7-1a4b-46b9-a1dd-81b941b10a92'} clientes={fichasClientes} SelectorFecha={SelectorFecha} SelectorOpcion={SelectorOpcion}
              alCompletar={ficha => setClientes(prev => prev.some(c => String(c.id) === String(ficha.id)) ? prev : [...prev,ficha])} avisos={fichasClientes.filter(c => obtenerAvisoPendiente(c)).length} recibos={errorRecibosRecepcion ? null : recibosRecepcion.length} />
            <section className="content-card recepcion-recibos" aria-labelledby="titulo-recibos-recepcion">
              <h3 id="titulo-recibos-recepcion">Recibos pendientes por enviar</h3>
              {errorRecibosRecepcion && <p role="alert">{errorRecibosRecepcion}</p>}
              {!errorRecibosRecepcion && recibosRecepcion.length === 0 && <p>No hay recibos pendientes.</p>}
              {recibosRecepcion.length > 0 && <ul className="recepcion-recibos-lista">
                {recibosRecepcion.map(({ id, cliente_id, registro }) => {
                  const cliente = clientes.find(item => String(item.id) === cliente_id) || {
                    nombre: registro.nombreCliente, telefono: registro.telefonoCliente
                  }
                  return <li className="recepcion-recibo" key={id}>
                    <div className="recepcion-recibo-cliente">
                      <strong>{cliente.nombre}</strong>
                      <time dateTime={registro.cobradoEn}>{new Date(registro.cobradoEn).toLocaleString('es-GT', {
                        dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Guatemala'
                      })}</time>
                    </div>
                    <div className="recepcion-recibo-importe">
                      <strong>Q{Number(registro.precio).toFixed(2)}</strong>
                      <span>{registro.metodoPago || 'Efectivo'}</span>
                    </div>
                    <button type="button" className="primary-button" onClick={() => {
                      setErrorRecibo('')
                      setAviso({ tipo: 'renovacionExitosa', cliente, registro, esConsultaRecibo: true, reciboPendiente: true,
                        esNuevoCliente: registro.modalidad === 'Inscripción inicial' })
                    }}><MessageCircle size={16} /> Ver y enviar recibo</button>
                  </li>
                })}
              </ul>}
            </section>

            <div id="avisos-del-dia" className="content-card reminders-card">
              <div className="reminders-heading">
                <div>
                  <h3><Bell size={18} /> Vencimientos y recordatorios</h3>
                  <p>Clientes desde 3 días antes hasta 3 días después del vencimiento.</p>
                </div>
                <span className="promo-total">{clientesPorVencer.length} clientes</span>
              </div>

              {clientesPorVencer.length === 0 ? (
                <p className="empty">No hay clientes dentro del período de recordatorios.</p>
              ) : (
                <div className="reminder-list">
                  {[
                    ['Vencieron hoy', cliente => cliente.vencimiento === hoyMembresias],
                    ['Vencen pronto', cliente => membresiaVigente(cliente.vencimiento, hoyMembresias)],
                    ['Vencieron antes de hoy', cliente => cliente.vencimiento < hoyMembresias]
                  ].map(([titulo, filtrar]) => {
                    const personas = clientesPorVencer.filter(filtrar)
                    return personas.length > 0 && <section key={titulo}>
                      <h4>{titulo} · {personas.length}</h4>
                      {personas.map(cliente => (

                      <div className="reminder-item" key={cliente.id}>
                        <div className="reminder-person">
                          <div className="reminder-avatar">
                            <Users size={18} />
                          </div>
                          <div>
                            <strong>{obtenerNombreCorto(cliente.nombre)}</strong>
                            <span>{cliente.telefono}</span>
                          </div>
                        </div>

                        <div className="reminder-date">
                          <strong>{textoVencimiento(cliente)}</strong>
                          <span>{formatearFecha(cliente.vencimiento)}</span>
                        </div>

                        <div className="reminder-action">
                          {mostrarEstadoRecordatorio(cliente)}
                          <button type="button" className="cancel-button" onClick={() => {
                            setBusqueda(cliente.telefono || cliente.nombre)
                            setMembresiaExpandida(cliente.id)
                            setFiltroMembresias('Todas')
                            abrirSeccion('Membresías')
                          }}>Ver membresía</button>
                        </div>
                      </div>
                      ))}
                    </section>
                  })}
                </div>
              )}
            </div>

            <h3 className="dashboard-section-title">Resumen general</h3>

            <div className="stats">
              <div className="stat-card">
                <p>Clientes registrados</p>
                <h2>{clientesDirectorio.length}</h2>
                <small>Total de clientes</small>
              </div>

              <div className="stat-card">
                <p>Membresías activas</p>
                <h2>{clientesActivos.filter(cliente => cliente.activo !== false).length}</h2>
                <small>Clientes vigentes</small>
              </div>

              <div className="stat-card">
                <p>Membresías vencidas</p>
                <h2>{clientesVencidos.filter(cliente => cliente.activo !== false).length}</h2>
                <small>Requieren renovación</small>
              </div>

              <div className="stat-card">
                <p>Ingresos del mes</p>
                <h2>Q{ingresosMesTotal.toFixed(2)}</h2>
                <small>Membresías Q{(ingresosMes + ingresosMembresiasCajaMesActual).toFixed(2)} · Ventas Q{ingresosVentasDiariasMes.toFixed(2)}</small>
              </div>
            </div>

            <div className="content-card">
              <h3>Actividad reciente</h3>
              {historialPagos.length === 0 ? (
                <p className="empty">Todavía no hay movimientos registrados.</p>
              ) : (
                <div className="recent-activity-list">
                  {historialPagos.slice(0, 5).map(pago => (
                    <div className="recent-activity-item" key={pago.id}>
                      <div className="activity-icon"><Wallet size={17} /></div>
                      <div>
                        <strong>{pago.nombreCliente}</strong>
                        <span>{pago.modalidad || 'Pago de membresía'} · {formatearFecha(pago.fechaPago || pago.fechaInicio)}</span>
                      </div>
                      <strong>Q{Number(pago.precio || 0).toFixed(2)}</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

        {/* CLIENTES */}
        {seccion === 'Clientes' && (
          <>
            <div className="section-actions">
              <div>
                <h2>Directorio de clientes</h2>
                <p>Administra los clientes de Zona Fitness Club.</p>
              </div>
              <button
                className="primary-button"
                disabled={guardandoAltaFamiliar}
                onClick={() => {
                  if (mostrarFormulario) {
                    cancelarEdicionCliente()
                  } else {
                    setFormulario({
                      nombre: '',
                      telefono: '',
                      fechaInicio: fechaGuatemala(),
                      tipo: 'Mensual',
                      precio: '200',
                      metodoPago: 'Efectivo',
                      promocion: ''
                    })
                    setClienteEditando(null)
                    setMostrarFormulario(true)
                  }
                }}
              >
                <Plus size={18} /> Agregar cliente
              </button>
            </div>

            <FamiliasClientes clientes={clientesDirectorio} familias={familias} error={errorFamilias}
              alSolicitarEliminar={solicitarEliminarFamilia} alGuardar={familia => setFamilias(actuales => [...actuales.filter(item => item.id !== familia.id), familia])} />

            {mostrarFormulario && !clienteEditando && promocionVisibleInicio && (
              <TarjetaPromocion promocion={promocionVisibleInicio} estado={estadoPromocion(promocionVisibleInicio)} compacta />
            )}

            {mostrarFormulario && (
              <div className="content-card form-card">
                <h3>{clienteEditando ? 'Editar información del cliente' : 'Registrar nuevo cliente'}</h3>
                <p>
                  {clienteEditando
                    ? 'Modifica los datos personales y de la membresía del cliente.'
                    : 'Completa los datos personales y de su membresía.'}
                </p>

                <form onSubmit={evento => {
                  evento.preventDefault()
                  guardarCliente()
                }}>
                  <fieldset className="form-grid cliente-campos" disabled={guardandoAltaFamiliar}>
                    <label>
                      Nombre y dos apellidos
                      <input
                        type="text"
                        id="cliente-nombre-completo"
                        placeholder="Ej. Luis Pérez García"
                        autoCapitalize="words"
                        value={formulario.nombre}
                        onChange={e => {
                          const campo = e.currentTarget
                          const nombre = convertirNombre(campo.value)
                          if (nombre !== campo.value) {
                            const cursor = campo.selectionStart
                            const posicion = cursor === null ? null : convertirNombre(campo.value.slice(0, cursor)).length
                            campo.value = nombre
                            if (posicion !== null) campo.setSelectionRange(posicion, posicion)
                          }
                          setFormulario(actual => ({ ...actual, nombre }))
                        }}
                        required
                      />
                    </label>

                    {!clienteEditando && familias.length > 0 && (
                      <label>
                        Vincular a una familia existente
                        <SelectorOpcion
                          value={familiaAlta ? etiquetaFamilia(familiaAlta) : telefonoPersonal}
                          options={[telefonoPersonal, ...familias.map(etiquetaFamilia)]}
                          onChange={opcion => setFamiliaAltaId(familias.find(familia => etiquetaFamilia(familia) === opcion)?.id || '')}
                        />
                      </label>
                    )}

                    {(!familiaAltaId || clienteEditando) && (
                      <label>
                        {numeroPersonalOpcional ? 'Número personal (opcional)' : 'Número de celular'}
                        <input
                          type="tel"
                          inputMode="numeric"
                          placeholder="Ej. 55555555"
                          value={formulario.telefono}
                          onChange={e => setFormulario({
                            ...formulario,
                            telefono: e.target.value.replace(/\D/g, '').slice(0, 8)
                          })}
                          minLength={8}
                          maxLength={8}
                          pattern="[0-9]{8}"
                          title="Ingresa exactamente 8 números"
                          required={!numeroPersonalOpcional}
                        />
                      </label>
                    )}

                    {!editandoPaquete && <>
                    <label>
                      {altaNavidena ? 'Fecha de pago' : 'Fecha de inscripción'}
                      <SelectorFecha
                        value={formulario.fechaInicio}
                        onChange={fecha => setFormulario({ ...formulario, fechaInicio: fecha, promocion: '' })}
                      />
                    </label>

                    <label>
                      Tipo de membresía
                      <SelectorOpcion
                        value={formulario.tipo}
                        options={['Mensual', 'Quincenal']}
                        onChange={cambiarTipo}
                      />
                    </label>

                    {promocionesDisponibles.length > 0 && (
                      <label>
                        Promoción
                        <SelectorOpcion
                          value={formulario.promocion || 'Sin promoción'}
                          options={['Sin promoción', ...promocionesDisponibles.map(promo => promo.nombre)]}
                          onChange={valor => setFormulario({
                            ...formulario,
                            promocion: valor === 'Sin promoción' ? '' : valor
                          })}
                        />
                      </label>
                    )}

                    {paqueteAlta && <p>Vigencia del {formatearFecha(paqueteAlta.fechaInicio)} al {formatearFecha(paqueteAlta.fechaFin)}.</p>}
                    <label>
                      Precio de membresía
                      <input type="text" value={`Q${Number(precioFinal).toFixed(2)}`} readOnly />
                    </label>

                    {!clienteEditando && (promocionInscripcionAlta ? (
                      <div className="inscripcion-promocion" role="status">
                        <span>Inscripción inicial</span>
                        <strong>Q{cuotaInscripcionAlta.toFixed(2)} <s>Q{CUOTA_INSCRIPCION.toFixed(2)}</s></strong>
                        <small>{promocionInscripcionAlta.nombre}{promocionInscripcionAlta.beneficios?.medicionGratis ? ' · incluye medición corporal gratis' : ''}</small>
                      </div>
                    ) : (
                      <label className="inscripcion-option">
                        <span>Inscripción inicial</span>
                        <div>
                          <input
                            type="checkbox"
                            checked={cobrarInscripcion}
                            onChange={e => setCobrarInscripcion(e.target.checked)}
                          />
                          Agregar Q{CUOTA_INSCRIPCION} de inscripción
                        </div>
                      </label>
                    ))}

                    <label>
                      Total a cobrar
                      <input
                        type="text"
                        value={`Q${(Number(precioFinal) + cuotaInscripcionAlta).toFixed(2)}`}
                        readOnly
                      />
                    </label>

                    <label>
                      Método de pago
                      <SelectorOpcion
                        value={formulario.metodoPago}
                        options={['Efectivo', 'Transferencia']}
                        onChange={metodoPago => setFormulario({ ...formulario, metodoPago })}
                      />
                    </label>

                    <label>
                      Fecha de vencimiento
                      <input type="text" value={formatearFecha(fechaVencimiento)} readOnly />
                    </label>
                    </>}
                  </fieldset>

                  {clienteEditando && (
                    <section className={`precio-especial ${formulario.precioEspecialActivo ? 'precio-especial-activo' : ''}`} aria-labelledby="precio-especial-titulo">
                      <div className="campo-interruptor">
                        <div>
                          <span className="campo-interruptor-titulo" id="precio-especial-titulo">Precio especial de membresía</span>
                          <span className="campo-interruptor-ayuda">
                            {formulario.precioEspecialActivo
                              ? `Reemplaza la mensualidad habitual de Q${PRECIO_MENSUAL} en las próximas renovaciones mensuales`
                              : `Usa la tarifa habitual: mensual Q${PRECIO_MENSUAL}, quincenal Q${PRECIO_QUINCENAL}`}
                          </span>
                        </div>
                        <label className="switch-control">
                          <input
                            type="checkbox"
                            role="switch"
                            aria-checked={Boolean(formulario.precioEspecialActivo)}
                            aria-labelledby="precio-especial-titulo"
                            checked={Boolean(formulario.precioEspecialActivo)}
                            onChange={e => setFormulario(actual => ({ ...actual, precioEspecialActivo: e.target.checked }))}
                          />
                          <span className="switch-slider" />
                        </label>
                      </div>
                      {formulario.precioEspecialActivo && (
                        <div className="precio-especial-campo">
                          <label>
                            Precio especial
                            <span className="campo-moneda">
                              <span aria-hidden="true">Q</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                autoComplete="off"
                                placeholder="150.00"
                                value={formulario.precioEspecial ?? ''}
                                aria-invalid={!validacionPrecioEspecial.valido}
                                aria-describedby="precio-especial-mensaje"
                                onChange={e => setFormulario(actual => ({ ...actual, precioEspecial: e.target.value.replace(/[^0-9.,]/g, '').slice(0, 9) }))}
                              />
                            </span>
                          </label>
                          <p id="precio-especial-mensaje" className={validacionPrecioEspecial.valido ? 'campo-ayuda' : 'campo-error'}>
                            {validacionPrecioEspecial.valido
                              ? `Se cobrará Q${validacionPrecioEspecial.monto.toFixed(2)} en lugar de Q${PRECIO_MENSUAL}. Los pagos anteriores no cambian.`
                              : validacionPrecioEspecial.error}
                          </p>
                        </div>
                      )}
                    </section>
                  )}

                  <div className="form-buttons">
                    <button type="button" className="cancel-button" disabled={guardandoAltaFamiliar} onClick={cancelarEdicionCliente}>
                      Cancelar
                    </button>
                    <button type="submit" className="primary-button" disabled={guardandoAltaFamiliar}>
                      {guardandoAltaFamiliar ? 'Guardando…' : clienteEditando ? 'Guardar cambios' : 'Guardar cliente'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            <div className="content-card">
              <div className="search-box">
                <Search size={18} />
                <input
                  type="text"
                  placeholder="Buscar por nombre o teléfono..."
                  value={busqueda}
                  onChange={e => setBusqueda(e.target.value)}
                />
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Teléfono</th>
                      <th>Membresía</th>
                      <th>Vencimiento</th>
                      <th>Estado</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {clientesFiltrados.map(cliente => {
                      const activo = membresiaVigente(cliente.vencimiento, hoyMembresias)
                      const expandido = clienteExpandido === cliente.id

                      return (
                        <Fragment key={cliente.id}>
                          <tr
                            className={`promo-row ${expandido ? 'promo-row-expanded' : ''}`}
                            onClick={() => setClienteExpandido(expandido ? null : cliente.id)}
                          >
                            <td>
                              <div className="promo-name-cell">
                                <strong>{cliente.nombre}</strong>
                                <ChevronDown size={15} className={`promo-expand-icon ${expandido ? 'promo-icon-open' : ''}`} />
                              </div>
                            </td>
                            <td>
                              {familiaDe(cliente.id)?.telefono || cliente.telefono || '—'}
                              {familiaDe(cliente.id) && <small className="client-promo-label">Familiar · {familiaDe(cliente.id).responsable}</small>}
                            </td>
                            <td>
                              {cliente.tipo}
                              {cliente.promocion && (
                                <small className="client-promo-label">{cliente.promocion}</small>
                              )}
                              {precioEspecialDe(cliente) !== null && (
                                <small className="client-promo-label etiqueta-precio-especial">Precio especial · Q{precioEspecialDe(cliente).toFixed(2)}</small>
                              )}
                            </td>
                            <td>{formatearFecha(cliente.vencimiento)}</td>
                            <td>
                              <span className={
                                cliente.activo === false
                                  ? 'status-expired'
                                  : activo ? 'status-active' : 'status-expired'
                              }>
                                {cliente.activo === false ? 'Inactivo' : activo ? 'Vigente' : 'Vencida'}
                              </span>
                            </td>
                            <td>
                              {expandido && <span className="promo-expanded-indicator">Opciones</span>}
                            </td>
                          </tr>

                          {expandido && (
                            <tr className="promo-details-row">
                              <td colSpan="6">
                                <div className="promo-expanded-actions">
                                  <button
                                    type="button"
                                    className="promo-delete-expanded"
                                    onClick={() => solicitarEliminar(cliente)}
                                  >
                                    <Trash2 size={16} /> Eliminar
                                  </button>

                                  <button
                                    type="button"
                                    className="promo-edit-expanded"
                                    onClick={() => abrirEdicionCliente(cliente)}
                                  >
                                    <Pencil size={16} /> Editar cliente
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>

                {clientesFiltrados.length === 0 && (
                  <p className="empty">
                    {clientesDirectorio.length === 0 ? 'Todavía no hay clientes en el directorio.' : 'No se encontraron clientes.'}
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {/* MEMBRESÍAS */}
        {seccion === 'Membresías' && (
          <>
            <div className="section-actions">
              <div>
                <h2>Control de membresías</h2>
                <p>Administra vencimientos, renovaciones y clientes.</p>
              </div>
            </div>

            <div className="stats">
              <div className="stat-card">
                <p>Membresías vigentes</p>
                <h2>{clientesActivos.filter(c => c.activo !== false).length}</h2>
                <small>Clientes al día</small>
              </div>
              <div className="stat-card">
                <p>Membresías vencidas</p>
                <h2>{clientesVencidos.filter(c => c.activo !== false).length}</h2>
                <small>Pendientes de renovación</small>
              </div>
              <div className="stat-card">
                <p>Clientes inactivos</p>
                <h2>{fichasClientes.filter(c => c.activo === false).length}</h2>
                <small>Marcados como inactivos</small>
              </div>
              <div className="stat-card">
                <p>Total de clientes</p>
                <h2>{fichasClientes.length}</h2>
                <small>Registros del gimnasio</small>
              </div>
            </div>

            <div className="content-card">
              <div className="promo-list-heading">
                <div>
                  <h3>Listado de membresías</h3>
                </div>
              </div>

              <div className="search-box">
                <Search size={18} />
                <input
                  type="text"
                  placeholder="Buscar por nombre o teléfono..."
                  value={busqueda}
                  onChange={e => setBusqueda(e.target.value)}
                />
              </div>

              <div className="membership-filter-control" style={{
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                maxWidth: '280px',
                marginBottom: '22px'
              }}>
                <span style={{
                  color: '#777',
                  fontSize: '11px',
                  fontWeight: 700,
                  whiteSpace: 'nowrap'
                }}>Mostrar:</span>
                <div style={{ flex: 1 }}>
                  <SelectorOpcion
                    value={filtroMembresias}
                    options={['Todas', 'Activas', 'Vencidas', 'Inactivas']}
                    onChange={filtro => {
                      setFiltroMembresias(filtro)
                      setMembresiaExpandida(null)
                    }}
                  />
                </div>
              </div>

              <div className="table-container">
                <table>
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Membresía</th>
                      <th>Precio</th>
                      <th>Vencimiento</th>
                      <th>Estado</th>
                      <th>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {membresiasFiltradas.map(cliente => {
                      const expandida = membresiaExpandida === cliente.id
                      const estado = estadoMembresia(cliente)

                      return (
                        <Fragment key={cliente.id}>
                          <tr
                            className="promo-row"
                            onClick={() => setMembresiaExpandida(expandida ? null : cliente.id)}
                          >
                            <td>
                              <div className="promo-name-cell">
                                <strong>{cliente.nombre}</strong>
                                <ChevronDown size={15} className={`promo-expand-icon ${expandida ? 'promo-icon-open' : ''}`} />
                              </div>
                              <small>{cliente.telefono}</small>
                            </td>
                            <td>{cliente.tipo}</td>
                            <td>Q{Number(cliente.precio).toFixed(2)}</td>
                            <td>{formatearFecha(cliente.vencimiento)}</td>
                            <td>
                              <span className={estado === 'Vigente' ? 'status-active' : 'status-expired'}>
                                {estado}
                              </span>
                            </td>
                            <td>{expandida && <span className="promo-expanded-indicator">Opciones</span>}</td>
                          </tr>

                          {expandida && (
                            <tr className="promo-details-row">
                              <td colSpan="6">
                                <div className="membership-expanded-content">
                                  <div className="promo-expanded-actions">
                                    {!cliente.archivado && <button
                                      type="button"
                                      className="promo-edit-expanded"
                                      onClick={() => abrirRenovacion(cliente)}
                                    >
                                      <RefreshCw size={16} /> Renovar membresía
                                    </button>}

                                    {cliente.activo === false ? (
                                      <button
                                        type="button"
                                        className="promo-edit-expanded"
                                        onClick={() => cambiarEstadoCliente(cliente)}
                                      >
                                        <UserCheck size={16} /> Reactivar cliente
                                      </button>
                                    ) : (
                                      <button
                                        type="button"
                                        className="promo-delete-expanded"
                                        onClick={() => cambiarEstadoCliente(cliente)}
                                      >
                                        <UserX size={16} /> Marcar inactivo
                                      </button>
                                    )}
                                    {cliente.archivado && (
                                      <button type="button" className="promo-delete-expanded" onClick={() => solicitarEliminar(cliente)}>
                                        <Trash2 size={16} /> Eliminar cliente
                                      </button>
                                    )}
                                  </div>

                                  <div className="membership-history">
                                    <h4>
                                      <History size={16} /> Historial de membresías
                                    </h4>
                                    <div className="table-container">
                                      <table style={{ minWidth: '500px' }}>
                                        <thead>
                                          <tr>
                                            <th>Membresía y período</th>
                                            <th>Fecha de pago</th>
                                            <th>Método y modalidad</th>
                                            <th>Precio</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {obtenerHistorial(cliente).slice().reverse().map((registro, indice) => (
                                            <tr key={registro.id || indice}>
                                              <td>
                                                <strong>{registro.tipo}</strong>
                                                {indice === 0 && <span className="latest-label">Más reciente</span>}
                                                <br />
                                                <small>
                                                  {formatearFecha(registro.fechaInicio)} al {formatearFecha(registro.fechaFin)}
                                                </small>
                                              </td>
                                              <td>{formatearFecha(registro.fechaPago || registro.fechaInicio)}
                                                {registro.cobradoEn && <small> · {new Date(registro.cobradoEn).toLocaleTimeString('es-GT', { timeZone: 'America/Guatemala' })}</small>}
                                              </td>
                                              <td>
                                                {registro.metodoPago || 'Sin especificar'}
                                                <br />
                                                <small>{registro.modalidad || 'Membresía'}</small>
                                                {(registro.tipo === tipoPaqueteNavidad || registro.ventaId) && registro.numeroRecibo && (
                                                  <button type="button" className="cancel-button"
                                                    onClick={() => { setErrorRecibo(''); setAviso({ tipo: 'renovacionExitosa', cliente, registro, esConsultaRecibo: true,
                      esNuevoCliente: registro.modalidad === 'Inscripción inicial' }) }}>
                                                    Ver recibo
                                                  </button>
                                                )}
                                              </td>
                                              <td>
                                                <strong>Q{Number(registro.precio || 0).toFixed(2)}</strong>
                                                {indice === 0 && registro.ventaId && ['Mensual', tipoPaqueteNavidad].includes(registro.tipo) &&
                                                  ['Renovación en recepción', 'Pago anticipado', 'Paquete pagado', 'Renovación normal'].includes(registro.modalidad) &&
                                                  <button type="button" className="cancel-button" disabled={guardandoHistorial}
                                                    onClick={() => {
                                                      setErrorRecibo('')
                                                      setRegistroHistorialEditando({ cliente, registro })
                                                      setPromocionHistorial(registro.tipo === tipoPaqueteNavidad ? registro.promocion || '' : '')
                                                    }}>Editar promoción</button>}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                    {registroHistorialEditando?.cliente?.id === cliente.id && <form className="form-grid" onSubmit={guardarPromocionHistorial}>
                                      <label>Promoción del paquete navideño
                                        <SelectorOpcion value={promocionHistorial || 'Selecciona una promoción'}
                                          options={['Selecciona una promoción', ...promociones.filter(promo => promo.aplicaA === tipoPaqueteNavidad).map(promo => promo.nombre)]}
                                          onChange={valor => setPromocionHistorial(valor === 'Selecciona una promoción' ? '' : valor)} />
                                      </label>
                                      <p>Se actualizará el historial y el recibo a Q480 por tres meses. La vigencia se contará desde {formatearFecha(registroHistorialEditando.registro.fechaInicio)}.</p>
                                      {errorRecibo && <p role="alert">{errorRecibo}</p>}
                                      <div className="form-buttons">
                                        <button type="button" className="cancel-button" disabled={guardandoHistorial}
                                          onClick={() => { setRegistroHistorialEditando(null); setPromocionHistorial(''); setErrorRecibo('') }}>Cancelar</button>
                                        <button type="submit" className="primary-button" disabled={guardandoHistorial || !promocionHistorial}>
                                          {guardandoHistorial ? 'Guardando…' : 'Guardar promoción · Q480'}
                                        </button>
                                      </div>
                                    </form>}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      )
                    })}
                  </tbody>
                </table>

                {membresiasFiltradas.length === 0 && (
                  <p className="empty">
                    {fichasClientes.length === 0 ? 'Todavía no hay clientes registrados.' : 'No se encontraron clientes en este filtro.'}
                  </p>
                )}
              </div>
            </div>
          </>
        )}

        {/* PROMOCIONES */}
        {seccion === 'Promociones' && (
          <>
            <div className="section-actions">
              <div>
                <h2>Administración de promociones</h2>
                <p>Crea y administra los precios especiales del gimnasio.</p>
              </div>
              <button
                className="primary-button"
                onClick={() => {
                  if (mostrarFormularioPromo) {
                    cancelarFormularioPromo()
                  } else {
                    setFormularioPromo(formularioPromoInicial)
                    setPromocionEditando(null)
                    setMostrarFormularioPromo(true)
                  }
                }}
              >
                <Plus size={18} /> Agregar promoción
              </button>
            </div>

            {mostrarFormularioPromo && (
              <div className="content-card form-card">
                <h3>{promocionEditando ? 'Editar promoción' : 'Nueva promoción'}</h3>
                <p>Configura el precio y el período en el que estará disponible.</p>

                <form onSubmit={guardarPromocion}>
                  <div className="form-grid">
                    <label>
                      Nombre de la promoción
                      <input
                        type="text"
                        placeholder="Ej. Estudiantes"
                        value={formularioPromo.nombre}
                        onChange={e => setFormularioPromo({ ...formularioPromo, nombre: e.target.value })}
                        required
                      />
                    </label>
                    <label>
                      {formularioPromo.aplicaA === TIPO_PROMOCION_INSCRIPCION ? 'Precio de la inscripción (Q)' : 'Precio promocional (Q)'}
                      <input
                        type="number"
                        inputMode="decimal"
                        min={formularioPromo.aplicaA === TIPO_PROMOCION_INSCRIPCION ? '0' : '1'}
                        max={formularioPromo.aplicaA === TIPO_PROMOCION_INSCRIPCION ? String(CUOTA_INSCRIPCION) : undefined}
                        step="0.01"
                        placeholder={formularioPromo.aplicaA === TIPO_PROMOCION_INSCRIPCION ? 'Ej. 0' : 'Ej. 175'}
                        value={formularioPromo.precio}
                        readOnly={formularioPromo.aplicaA === tipoPaqueteNavidad}
                        onChange={e => setFormularioPromo({ ...formularioPromo, precio: e.target.value })}
                        required
                      />
                    </label>
                    {formularioPromo.aplicaA !== tipoPaqueteNavidad && <>
                    <label>
                      Fecha de inicio
                      <SelectorFecha
                        value={formularioPromo.fechaInicio}
                        onChange={fecha => setFormularioPromo({ ...formularioPromo, fechaInicio: fecha })}
                      />
                    </label>
                    <label>
                      Fecha de finalización
                      <SelectorFecha
                        value={formularioPromo.fechaFin}
                        onChange={fecha => setFormularioPromo({ ...formularioPromo, fechaFin: fecha })}
                      />
                    </label>
                    </>}
                    <label>
                      Aplicar a membresía
                      <SelectorOpcion
                        value={formularioPromo.aplicaA}
                        disabled={promociones.some(promo => promo.id === promocionEditando && promo.sistema)}
                        options={['Mensual', 'Quincenal', 'Ambas', tipoPaqueteNavidad, TIPO_PROMOCION_INSCRIPCION]}
                        onChange={aplicaA => setFormularioPromo(actual => aplicaA === tipoPaqueteNavidad
                          ? { ...actual, aplicaA, nombre: actual.nombre || 'Promoción navideña', precio: precioNavidad }
                          : aplicaA === TIPO_PROMOCION_INSCRIPCION
                            ? { ...actual, aplicaA, precio: '0', medicionGratis: actual.medicionGratis ?? true, diasMedicion: actual.diasMedicion || '60' }
                            : { ...actual, aplicaA, precio: actual.aplicaA === tipoPaqueteNavidad || actual.aplicaA === TIPO_PROMOCION_INSCRIPCION ? '' : actual.precio })}
                      />
                    </label>
                    {formularioPromo.aplicaA === TIPO_PROMOCION_INSCRIPCION && <>
                      <div className="campo-interruptor">
                        <div>
                          <span className="campo-interruptor-titulo">Medición corporal gratis</span>
                          <span className="campo-interruptor-ayuda">Para quienes se inscriben nuevos con esta promoción</span>
                        </div>
                        <label className="switch-control">
                          <input type="checkbox" checked={Boolean(formularioPromo.medicionGratis)}
                            aria-label="Medición corporal gratis"
                            onChange={e => setFormularioPromo({ ...formularioPromo, medicionGratis: e.target.checked })} />
                          <span className="switch-slider" />
                        </label>
                      </div>
                      {formularioPromo.medicionGratis && <label>
                        Días para usar la medición
                        <input type="number" inputMode="numeric" min="1" max="365" step="1"
                          value={formularioPromo.diasMedicion ?? '60'}
                          onChange={e => setFormularioPromo({ ...formularioPromo, diasMedicion: e.target.value })} required />
                      </label>}
                    </>}
                  </div>

                  {formularioPromo.aplicaA === tipoPaqueteNavidad && (
                    <p>Q480 por tres meses. La oferta se controla desde la lista de promociones.</p>
                  )}
                  {formularioPromo.aplicaA === TIPO_PROMOCION_INSCRIPCION && (
                    <p className="nota-formulario">Se aplica sola a las personas nuevas inscritas dentro de las fechas (hora de Guatemala). La mensualidad mantiene su tarifa. Las renovaciones y reactivaciones no la reciben.</p>
                  )}
                  <div className="form-buttons">
                    <button type="button" className="cancel-button" onClick={cancelarFormularioPromo}>Cancelar</button>
                    <button type="submit" className="primary-button">
                      {promocionEditando ? 'Guardar cambios' : 'Guardar promoción'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {promociones.filter(esPromocionInscripcion).map(promo => {
              const inscritos = fichasClientes.filter(cliente => cliente.promocionInscripcion?.id === promo.id)
              const beneficios = beneficiosMedicion.filter(beneficio => beneficio.promocion_id === promo.id)
              return <TarjetaPromocion key={promo.id} promocion={promo} estado={estadoPromocion(promo)} detallada
                metricas={[
                  ['Inscritos con la promoción', inscritos.length],
                  ...(promo.beneficios?.medicionGratis ? [
                    ['Mediciones gratis pendientes', errorBeneficios ? '—' : beneficios.filter(b => !b.usado_en && !b.vencido).length],
                    ['Mediciones gratis usadas', errorBeneficios ? '—' : beneficios.filter(b => b.usado_en).length]
                  ] : [])
                ]}
                aviso={promo.beneficios?.medicionGratis ? errorBeneficios : ''}
                acciones={<>
                  <button type="button" className="cancel-button" onClick={() => cambiarDisponibilidadNavidad(promo.id)}>
                    {promo.activa === false ? 'Activar' : 'Desactivar'}
                  </button>
                  <button type="button" className="primary-button" onClick={() => editarPromocion(promo)}>
                    <Pencil size={16} /> Editar
                  </button>
                </>}
                detalle={inscritos.length > 0 && <details className="promo-inscritos">
                  <summary>Ver personas inscritas</summary>
                  <ul>{inscritos.map(cliente => {
                    const beneficio = beneficios.find(b => b.cliente_id === String(cliente.id))
                    return <li key={cliente.id}>
                      <strong>{cliente.nombre}</strong>
                      <span>Inscripción {formatearFecha(cliente.promocionInscripcion.fecha)}</span>
                      {promo.beneficios?.medicionGratis && <span className={beneficio?.usado_en ? 'etiqueta-estado etiqueta-ok' : beneficio?.vencido ? 'etiqueta-estado etiqueta-error' : 'etiqueta-estado etiqueta-aviso'}>
                        {beneficio?.usado_en ? `Medición usada ${formatearFecha(beneficio.medicion_fecha)}`
                          : beneficio?.vencido ? 'Medición vencida'
                          : beneficio ? `Medición pendiente${beneficio.vigente_hasta ? ` · hasta ${formatearFecha(beneficio.vigente_hasta)}` : ''}`
                          : 'Medición por registrar'}
                      </span>}
                    </li>
                  })}</ul>
                </details>}
              />
            })}

            <div className="content-card">
              <div className="promo-list-heading">
                <div><h3>Promociones registradas</h3></div>
                <span className="promo-total">{promociones.length} en total</span>
              </div>

              {promociones.length === 0 ? (
                <p className="empty">Todavía no hay promociones registradas.</p>
              ) : (
                <div className="promo-table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Promoción</th>
                        <th>Precio</th>
                        <th>Membresía</th>
                        <th>Vigencia</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {promociones.map(promo => {
                        const estado = estadoPromocion(promo)
                        const expandida = promocionExpandida === promo.id

                        return (
                          <Fragment key={promo.id}>
                            <tr
                              className={`promo-row ${expandida ? 'promo-row-expanded' : ''}`}
                              onClick={() => setPromocionExpandida(expandida ? null : promo.id)}
                            >
                              <td>
                                <div className="promo-name-cell">
                                  <strong>{promo.nombre}</strong>
                                  <ChevronDown size={15} className={`promo-expand-icon ${expandida ? 'promo-icon-open' : ''}`} />
                                </div>
                              </td>
                              <td className="celda-numero">Q{Number(promo.precio || 0).toFixed(2)}</td>
                              <td>{esPromocionInscripcion(promo) ? `Inscripción${promo.beneficios?.medicionGratis ? ' + medición' : ''}` : promo.aplicaA}</td>
                              <td>
                                {promo.aplicaA === tipoPaqueteNavidad ? 'Control manual' : <>
                                  {formatearFecha(promo.fechaInicio)}
                                  <span className="promo-date-separator"> al </span>
                                  {formatearFecha(promo.fechaFin)}
                                </>}
                              </td>
                              <td>
                                <span className={
                                  estado === 'Activa'
                                    ? 'status-active'
                                    : estado === 'Vencida' || estado === 'Finalizada' || estado === 'Desactivada' ? 'status-expired' : 'status-upcoming'
                                }>{estado}</span>
                              </td>
                              <td>{promo.aplicaA === tipoPaqueteNavidad || esPromocionInscripcion(promo) ? (
                                <button type="button" className="cancel-button" onClick={evento => {
                                  evento.stopPropagation()
                                  cambiarDisponibilidadNavidad(promo.id)
                                }}>{promo.activa === false ? 'Activar' : 'Desactivar'}</button>
                              ) : expandida && <span className="promo-expanded-indicator">Opciones</span>}</td>
                            </tr>

                            {expandida && (
                              <tr className="promo-details-row">
                                <td colSpan="6">
                                  <div className="promo-expanded-actions">
                                    {!promo.sistema && <button
                                      type="button"
                                      className="promo-delete-expanded"
                                      onClick={() => solicitarEliminarPromocion(promo)}
                                    >
                                      <Trash2 size={16} /> Eliminar
                                    </button>}
                                    <button
                                      type="button"
                                      className="promo-edit-expanded"
                                      onClick={() => editarPromocion(promo)}
                                    >
                                      <Pencil size={16} /> Editar promoción
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* PAGOS */}
        {seccion === 'Pagos' && (
          <>
            <div className="section-actions">
              <div>
                <h2>Administración de pagos</h2>
                <p>Consulta los pagos registrados y administra las renovaciones.</p>
              </div>
              <button
                className="primary-button"
                onClick={() => setMostrarConfiguracionAvisos(!mostrarConfiguracionAvisos)}
              >
                <Settings size={17} />
                Configurar avisos
              </button>
            </div>

            <div className="stats payment-stats">
              <div className="stat-card">
                <p>Pagos registrados</p>
                <h2>{historialPagos.length}</h2>
                <small>Inscripciones y renovaciones</small>
              </div>
              <div className="stat-card">
                <p>Ingresos del mes</p>
                <h2>Q{ingresosMes.toFixed(2)}</h2>
                <small>Pagos recibidos este mes</small>
              </div>
              <div className="stat-card">
                <p>Renovaciones pendientes</p>
                <h2>{pagosPendientes.length}</h2>
                <small>Vencidos y próximos a vencer</small>
              </div>
              <div className="stat-card">
                <p>Avisos pendientes</p>
                <h2>{fichasClientes.filter(cliente => obtenerAvisoPendiente(cliente)).length}</h2>
                <small>Recordatorios programados para hoy</small>
              </div>
            </div>

            {mostrarConfiguracionAvisos && (
              <div className="content-card reminder-settings">
                <div className="settings-heading">
                  <div>
                    <h3><Settings size={18} /> Configuración de recordatorios</h3>
                    <p>Activa los avisos y personaliza el mensaje que se prepara en WhatsApp.</p>
                  </div>
                </div>

                {configuracionAvisos.map(config => (
                  <div className="template-card" key={config.diasAntes}>
                    <div className="template-top">
                      <div>
                        <strong>{obtenerTituloAviso(config.diasAntes)}</strong>
                        <span>{obtenerDescripcionAviso(config.diasAntes)}</span>
                      </div>

                      <label className="switch-control">
                        <input
                          type="checkbox"
                          checked={config.activo}
                          onChange={e => actualizarConfiguracionAviso(config.diasAntes, 'activo', e.target.checked)}
                        />
                        <span className="switch-slider" />
                      </label>
                    </div>

                    <label className="template-message-label">
                      Mensaje de WhatsApp
                      <textarea
                        rows="3"
                        value={config.mensaje}
                        onChange={e => actualizarConfiguracionAviso(config.diasAntes, 'mensaje', e.target.value)}
                      />
                    </label>
                    <small className="template-hint">
                      Puedes utilizar <strong>{'{saludo}'}</strong> para insertar el saludo según la hora, <strong>{'{nombre}'}</strong> para insertar el nombre del cliente y <strong>{'{dias}'}</strong> para insertar la cantidad de días.
                    </small>
                  </div>
                ))}

                <div className="settings-footer">
                  <span>Los mensajes nunca se envían automáticamente.</span>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={() => setMostrarConfiguracionAvisos(false)}
                  >
                    <Check size={16} /> Guardar configuración
                  </button>
                </div>
              </div>
            )}

            <div className="content-card">
              <div className="promo-list-heading">
                <div>
                  <h3><Clock size={17} /> Clientes pendientes de renovar</h3>
                  <p>Clientes vencidos o que vencen durante los próximos tres días.</p>
                </div>
                <button type="button" className="primary-button"
                  disabled={fechasGrupo.length === 0} onClick={compartirPendientes}>
                  <MessageCircle size={17} /> Compartir pendientes al grupo
                </button>
                <span className="promo-total">{pagosPendientes.length} pendientes</span>
              </div>

              {pagosPendientes.length === 0 ? (
                <p className="empty">No hay clientes pendientes de renovación.</p>
              ) : (
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th>Teléfono</th>
                        <th>Vencimiento</th>
                        <th>Estado</th>
                        <th>Acciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pagosPendientes.map(cliente => (
                        <tr key={cliente.id}>
                          <td><strong>{cliente.nombre}</strong></td>
                          <td>{cliente.telefono}</td>
                          <td>
                            {formatearFecha(cliente.vencimiento)}
                            <small className="client-promo-label">{textoVencimiento(cliente)}</small>
                          </td>
                          <td>
                            <span className={!membresiaVigente(cliente.vencimiento, hoyMembresias) ? 'status-expired' : 'status-upcoming'}>
                              {!membresiaVigente(cliente.vencimiento, hoyMembresias) ? 'Vencida' : 'Por vencer'}
                            </span>
                          </td>
                          <td>
                            {mostrarEstadoRecordatorio(cliente)}
                            <button
                              type="button"
                              className="payment-renew-button"
                              onClick={() => abrirRenovacion(cliente)}
                            >
                              <RefreshCw size={15} /> Registrar renovación
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="content-card">
              <div className="promo-list-heading">
                <div>
                  <h3><History size={17} /> Historial de pagos</h3>
                  <p>Inscripciones y renovaciones registradas en el sistema.</p>
                </div>
                <span className="promo-total">{historialPagos.length} registros</span>
              </div>

              {historialPagos.length === 0 ? (
                <p className="empty">Todavía no hay pagos registrados.</p>
              ) : (
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th>Fecha de pago</th>
                        <th>Concepto</th>
                        <th>Método</th>
                        <th>Precio</th>
                        <th>Recibo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {historialPagos.map((pago, indice) => (
                        <tr key={`${pago.clienteId}-${pago.id || indice}`}>
                          <td>
                            <strong>{pago.nombreCliente}</strong>
                            <small className="client-promo-label">{pago.telefonoCliente}</small>
                          </td>
                          <td>
                            {formatearFecha(pago.fechaPago || pago.fechaInicio)}
                            {pago.cobradoEn && <small className="client-promo-label">{new Date(pago.cobradoEn).toLocaleTimeString('es-GT', { timeZone: 'America/Guatemala' })}</small>}
                          </td>
                          <td>
                            {pago.pagoAnticipado ? 'Renovación anticipada' : pago.modalidad || 'Membresía'}
                            <small className="client-promo-label">
                              {pago.tipo} · hasta {formatearFecha(pago.fechaFin)}
                            </small>
                          </td>
                          <td>{pago.metodoPago || 'Sin especificar'}</td>
                          <td><strong>Q{Number(pago.precio || 0).toFixed(2)}</strong></td>
                          <td>{pago.numeroRecibo ? <button type="button" className="cancel-button" onClick={() => {
                            setErrorRecibo('')
                            setAviso({ tipo: 'renovacionExitosa', registro: pago, esConsultaRecibo: true,
                              cliente: { nombre: pago.nombreCliente, telefono: pago.telefonoCliente },
                              esNuevoCliente: pago.modalidad === 'Inscripción inicial' })
                          }}>Ver o reenviar recibo</button> : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </>
        )}

        {/* REPORTES */}
{seccion === 'Reportes' && (
  <>
    <div className="section-actions">
      <div>
        <h2>Centro de reportes</h2>
        <p>Consulta el rendimiento del gimnasio y reporta cualquier problema.</p>
      </div>
    </div>

    <div className="report-tabs">
      <button
        type="button"
        className="report-tab active"
        onClick={() => setMesGenerado(mesGenerado)}
      >
        <BarChart3 size={17} />
        Resumen mensual
      </button>
      <button
        type="button"
        className="report-tab"
        onClick={() => {
          document.getElementById('formulario-reporte-problema')?.scrollIntoView({
            behavior: 'smooth'
          })
        }}
      >
        <AlertTriangle size={17} />
        Reportar un problema
      </button>
    </div>

    <div className="content-card report-period-card">
      <div>
        <h3>Generar resumen mensual</h3>
        <p>Selecciona cualquier mes para consultar sus resultados históricos.</p>
      </div>

      <div className="report-period-controls">
        <label>
          Mes del informe
          <SelectorMes
            value={mesSeleccionado}
            onChange={setMesSeleccionado}
          />
        </label>

        <button
          type="button"
          className="primary-button"
          disabled={!mesSeleccionado || mesSeleccionado > obtenerFecha().slice(0, 7)}
          onClick={() => { setMesGenerado(mesSeleccionado); setRevisionResumen(valor => valor + 1) }}
        >
          <BarChart3 size={17} />
          Generar resumen
        </button>
      </div>
    </div>

    {!mesGenerado ? (
      <div className="content-card report-empty">
        <BarChart3 size={35} />
        <h3>Tu resumen mensual aparecerá aquí</h3>
        <p>Selecciona un mes y presiona «Generar resumen» para consultar los resultados.</p>
      </div>
    ) : (
      !resultadoCaja || resultadoCaja.error ? (
        <div className="content-card">
          <p role={resultadoCaja?.error ? 'alert' : 'status'}>{resultadoCaja?.error
            ? 'No se pudo cargar la caja y la asistencia. Pulsa Generar resumen para reintentar.'
            : 'Cargando ventas y asistencias del mes…'}</p>
        </div>
      ) :
      <>
        <div className="report-heading">
          <div>
            <span>Informe generado</span>
            <h2>{nombreMesReporte.charAt(0).toUpperCase() + nombreMesReporte.slice(1)}</h2>
          </div>
          <span className="report-payment-count">
            {pagosDelMes.length + cajaDelMes.length} cobros registrados
          </span>
        </div>

        <div className="report-kpi-grid">
          <div className="report-kpi">
            <span>Ingresos totales</span>
            <h2>Q{ingresosReporte.toFixed(2)}</h2>
            <small>
              {diferenciaIngresos >= 0 ? '+' : ''}
              Q{diferenciaIngresos.toFixed(2)} frente al mes anterior
            </small>
            <small>
              Membresías Q{ingresosMembresiasReporte.toFixed(2)} · Ventas diarias Q{ingresosVentasReporte.toFixed(2)}
            </small>
          </div>

          <div className="report-kpi">
            <span>Cobros registrados</span>
            <h2>{pagosDelMes.length + cajaDelMes.length}</h2>
            <small>Pagos de membresía y cobros de caja</small>
          </div>

          <div className="report-kpi">
            <span>Nuevas inscripciones</span>
            <h2>{nuevasInscripciones}</h2>
            <small>Clientes registrados inicialmente</small>
          </div>

          <div className="report-kpi">
            <span>Renovaciones</span>
            <h2>{renovacionesReporte}</h2>
            <small>Pagos de renovación</small>
          </div>
        </div>

        <div className="content-card report-comparison-card">
          <div>
            <h3>Comparación con el mes anterior</h3>
            <p>
              Ingresos de {new Date(
                Number(fechaMesAnterior.slice(0, 4)),
                Number(fechaMesAnterior.slice(5, 7)) - 1,
                1
              ).toLocaleDateString('es-GT', { month: 'long', year: 'numeric' })}
            </p>
          </div>

          <div className="report-comparison-values">
            <strong>Q{ingresosMesAnterior.toFixed(2)}</strong>
            <span className={
              diferenciaIngresos > 0
                ? 'report-positive'
                : diferenciaIngresos < 0
                  ? 'report-negative'
                  : ''
            }>
              {diferenciaIngresos > 0 ? '+' : ''}
              {porcentajeCambio.toFixed(1)}%
            </span>
          </div>
        </div>

        <div className="content-card report-chart-card">
          <div className="report-card-heading">
            <div>
              <h3>Ingresos diarios</h3>
              <p>Dinero recibido en cada día del mes.</p>
            </div>
            <span>En quetzales</span>
          </div>

          {pagosDelMes.length === 0 && ingresosVentasReporte === 0 ? (
            <p className="empty">No hay pagos registrados durante este mes.</p>
          ) : (
            <>
              <div className="report-daily-chart">
                {ventasDiarias.map(dia => (
                  <div className="report-daily-column" key={dia.dia}>
                    <div className="report-daily-bar-area">
                      <div
                        className={`report-daily-bar ${dia.ingresos === maximoDiario && dia.ingresos > 0 ? 'report-bar-highlight' : ''}`}
                        style={{
                          height: `${maximoDiario > 0 ? Math.max(dia.ingresos > 0 ? 4 : 0, (dia.ingresos / maximoDiario) * 100) : 0}%`
                        }}
                        title={`${dia.dia}: Q${dia.ingresos.toFixed(2)} · ${dia.cantidad} pagos · Ventas diarias Q${dia.ingresosVentas.toFixed(2)}`}
                      />
                    </div>
                    <span>{dia.dia % 5 === 0 || dia.dia === 1 || dia.dia === diasDelMes ? dia.dia : ''}</span>
                  </div>
                ))}
              </div>
              <div className="report-chart-legend">
                <span>Ingresos por día</span>
                <strong>Máximo: Q{maximoDiario.toFixed(2)}</strong>
              </div>
            </>
          )}
        </div>

        <div className="report-two-columns">
          <div className="content-card report-chart-card">
            <div className="report-card-heading">
              <div>
                <h3>Ventas por semana</h3>
                <p>Comparación de ingresos semanales.</p>
              </div>
            </div>

            {ventasSemanales.map(semana => (
              <div className="report-week-row" key={semana.semana}>
                <div className="report-week-info">
                  <strong>Semana {semana.semana}</strong>
                  <span>Días {semana.inicio} al {semana.fin}</span>
                </div>
                <div className="report-week-track">
                  <div
                    className="report-week-fill"
                    style={{
                      width: `${maximoSemanal > 0 ? (semana.ingresos / maximoSemanal) * 100 : 0}%`
                    }}
                  />
                </div>
                <strong>Q{semana.ingresos.toFixed(2)}</strong>
              </div>
            ))}
          </div>

          <div className="content-card report-chart-card">
            <div className="report-card-heading">
              <div>
                <h3>Métodos de pago</h3>
                <p>Distribución de los pagos recibidos.</p>
              </div>
            </div>

            {metodosPagoReporte.map(metodo => (
              <div className="report-method-row" key={metodo.nombre}>
                <div>
                  <strong>{metodo.nombre}</strong>
                  <span>{metodo.cantidad} pagos</span>
                </div>
                <strong>Q{metodo.ingresos.toFixed(2)}</strong>
              </div>
            ))}
          </div>
        </div>

        <div className="content-card report-highlights">
          <h3>Datos destacados del mes</h3>

          <div className="report-highlight-grid">
            <div>
              <span>Día con más ventas de caja</span>
              <strong>{diasMayorVenta.map(({ dia }) => formatearFecha(`${mesGenerado}-${String(dia).padStart(2, '0')}`)).join(' · ') || 'Sin registros'}</strong>
              <small>Q{mayorVentaDiaria.toFixed(2)} por día destacado</small>
            </div>
            <div>
              <span>Día con más ingresos</span>
              <strong>
                {diaMayorIngreso.ingresos > 0
                  ? `Día ${diaMayorIngreso.dia}`
                  : 'Sin registros'}
              </strong>
              <small>Q{diaMayorIngreso.ingresos.toFixed(2)} recibidos</small>
            </div>

            <div>
              <span>Día con más cobros</span>
              <strong>
                {diaMasPagos.cantidad > 0
                  ? `Día ${diaMasPagos.dia}`
                  : 'Sin registros'}
              </strong>
              <small>{diaMasPagos.cantidad} cobros registrados</small>
            </div>
          </div>

          <div className="report-highlight-grid">
            <div>
              <span>Día con más asistencias</span>
              <strong>{diasAsistenciaMaxima.map(([fecha]) => formatearFecha(fecha)).join(' · ') || 'Sin registros'}</strong>
              <small>{diasAsistenciaMaxima[0]?.[1] || 0} asistencias por día destacado</small>
            </div>
            <div>
              <span>Turno con más asistencias</span>
              <strong>{turnosAsistenciaMaxima.map(([numero]) => `Turno ${numero}`).join(' · ') || 'Sin registros'}</strong>
              <small>{turnosAsistenciaMaxima[0]?.[1] || 0} asistencias por turno destacado</small>
            </div>
            <div>
              <span>Asistencias del mes</span>
              <strong>{asistenciaMes.length}</strong>
              <small>Incluye las visitas registradas</small>
            </div>
          </div>
          {asistenciaResumen.turnos.length > 0 && (
            <div className="table-container">
              <table>
                <thead><tr><th>Turno</th><th>Asistencias acumuladas</th></tr></thead>
                <tbody>{asistenciaResumen.turnos.map(([turno, cantidad]) => <tr key={turno}><td>Turno {turno}</td><td>{cantidad}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </div>
        {registrosVentas.some(registro => registro.fecha?.startsWith(mesGenerado) && diasConCaja.has(registro.fecha)) && (
          <p className="report-disclaimer">En las fechas con hoja antigua y ventas en caja, el total usa los cobros de caja para evitar duplicados.</p>
        )}
        {ventasPorConcepto.size > 0 && (
          <div className="content-card">
            <h3>Ventas de caja por artículo</h3>
            <div className="table-container">
              <table>
                <thead><tr><th>Artículo</th><th>Unidades</th><th>Importe</th></tr></thead>
                <tbody>{[...ventasPorConcepto].sort(([, a], [, b]) => b.total - a.total).map(([nombre, datos]) => (
                  <tr key={nombre}><td>{nombre}</td><td>{datos.cantidad}</td><td>Q{(datos.total / 100).toFixed(2)}</td></tr>
                ))}</tbody>
              </table>
            </div>
          </div>
        )}
      </>
    )}

    <div id="formulario-reporte-problema">
      <div className="section-actions report-problem-heading">
        <div>
          <h2>Reportar un problema</h2>
          <p>Ayúdanos a mejorar Zona Fitness Club informando cualquier error que encuentres.</p>
        </div>
      </div>

      <div className="content-card form-card">
        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '22px'
        }}>
          <div style={{
            width: '45px',
            height: '45px',
            borderRadius: '12px',
            background: '#fff4d6',
            color: '#b98500',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}>
            <AlertTriangle size={23} />
          </div>

          <div>
            <h3 style={{ margin: 0 }}>Formulario de reporte</h3>
            <p style={{ margin: '5px 0 0' }}>
              Describe qué ocurrió para que podamos revisarlo.
            </p>
          </div>
        </div>

        <form onSubmit={enviarReporte}>
          <div className="form-grid">
            <label>
              Tu nombre
              <input
                type="text"
                placeholder="Escribe tu nombre (opcional)"
                value={reporte.nombre}
                onChange={e => {
                  setReporte({ ...reporte, nombre: e.target.value })
                  setResultadoReporte(null)
                }}
              />
            </label>

            <label>
              ¿En qué sección ocurrió el error?
              <SelectorOpcion
                value={reporte.seccion}
                placeholder="Seleccionar sección"
                options={[
                  'Inicio',
                  'Clientes',
                  'Membresías',
                  'Promociones',
                  'Pagos',
                  'Mediciones',
                  'Reportes',
                  'Otra sección'
                ]}
                onChange={valor => {
                  setReporte({ ...reporte, seccion: valor })
                  setResultadoReporte(null)
                }}
              />
            </label>

            <label style={{ gridColumn: '1 / -1' }}>
              Describe el problema
              <textarea
                rows="6"
                placeholder="Explica qué estabas haciendo, qué ocurrió y qué esperabas que sucediera..."
                value={reporte.descripcion}
                onChange={e => {
                  setReporte({ ...reporte, descripcion: e.target.value })
                  setResultadoReporte(null)
                }}
                required
                minLength={10}
                style={{
                  width: '100%',
                  padding: '13px 14px',
                  border: '1px solid #dedede',
                  borderRadius: '9px',
                  fontFamily: 'inherit',
                  fontSize: '13px',
                  resize: 'vertical',
                  outlineColor: '#e5b400'
                }}
              />
              <small style={{
                display: 'block',
                marginTop: '7px',
                color: '#888',
                fontWeight: 400
              }}>
                Mínimo 10 caracteres.
              </small>
            </label>
          </div>

          {resultadoReporte && (
            <div
              role="status"
              aria-live="polite"
              style={{
                marginTop: '20px',
                padding: '14px 16px',
                borderRadius: '9px',
                background: resultadoReporte.tipo === 'exito' ? '#eaf7ed' : '#fff0ee',
                color: resultadoReporte.tipo === 'exito' ? '#24743b' : '#b83227',
                fontSize: '13px',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'flex-start',
                gap: '9px'
              }}
            >
              {resultadoReporte.tipo === 'exito'
                ? <Check size={18} />
                : <AlertTriangle size={18} />}
              <span>{resultadoReporte.mensaje}</span>
            </div>
          )}

          <div className="form-buttons">
            <button
              type="button"
              className="cancel-button"
              disabled={enviandoReporte}
              onClick={() => {
                setReporte({
                  nombre: '',
                  seccion: '',
                  descripcion: ''
                })
                setResultadoReporte(null)
              }}
            >
              Limpiar formulario
            </button>

            <button
              type="submit"
              className="primary-button"
              disabled={
                enviandoReporte ||
                !reporte.seccion ||
                reporte.descripcion.trim().length < 10
              }
            >
              {enviandoReporte ? (
                <>
                  <RefreshCw size={17} />
                  Enviando reporte...
                </>
              ) : (
                <>
                  <MessageCircle size={17} />
                  Enviar reporte
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      <div className="content-card" style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: '13px'
      }}>
        <Bell size={20} color="#b98500" />
        <div>
          <h3 style={{ marginBottom: '6px' }}>¿Qué sucede al enviar un reporte?</h3>
          <p style={{
            color: '#777',
            fontSize: '13px',
            lineHeight: 1.7
          }}>
            El reporte llegará al correo del administrador con la descripción,
            la sección donde ocurrió el problema y la fecha y hora del envío.
          </p>
        </div>
      </div>
    </div>
  </>
)}

        {/* MEDICIONES */}
        {seccion === 'Corte de caja' && puedeUsarCorte && <CorteCaja />}
        {seccion === 'Cierre de caja' && <CajaAdmin />}

        {seccion === 'Ventas diarias' && (
          <>
            <div className="section-actions">
              <div>
                <h2>Registro de ventas y visitas</h2>
                <p>Consulta los cobros del día y administra el catálogo.</p>
              </div>
              <button type="button" className="primary-button" onClick={() => setMostrarNuevoProducto(!mostrarNuevoProducto)}>
                <Plus size={17} /> Agregar producto
              </button>
            </div>

            <CajaTurno operador={user.id} administrador SelectorOpcion={SelectorOpcion} ocultarVentas={contandoEfectivo} />
            <CierreEfectivo alContar={setContandoEfectivo} SelectorMes={SelectorMes} />

            {mostrarNuevoProducto && (
              <div className="content-card form-card daily-product-form">
                <h3>Agregar nuevo producto</h3>
                <p>Define el nombre y el precio de venta. Luego aparecerá en el registro diario.</p>
                <form onSubmit={agregarProductoVenta}>
                  <div className="form-grid">
                    <label>Nombre del producto
                      <input value={nuevoProducto.nombre} onChange={e => setNuevoProducto(actual => ({ ...actual, nombre: e.target.value }))} placeholder="Ej. Barra de proteína" required />
                    </label>
                    <label>Precio de venta (Q)
                      <input type="number" min="0.01" step="0.01" value={nuevoProducto.precio} onChange={e => setNuevoProducto(actual => ({ ...actual, precio: e.target.value }))} placeholder="0.00" required />
                    </label>
                  </div>
                  <div className="form-buttons">
                    <button type="button" className="cancel-button" onClick={() => setMostrarNuevoProducto(false)}>Cancelar</button>
                    <button type="submit" className="primary-button"><Plus size={16} /> Guardar producto</button>
                  </div>
                </form>
              </div>
            )}

            <div className="content-card daily-sales-date-card">
              <label>Fecha del registro
                <SelectorFecha value={fechaVenta} onChange={setFechaVenta} />
              </label>
              <div className="daily-sales-total">
                <span>Ingresos del día</span>
                <strong>Q{ingresosVentasDia.toFixed(2)}</strong>
              </div>
            </div>

            <div className="content-card daily-sales-list-card">
              <div className="daily-sales-list-heading">
                <div className="daily-sales-heading-main">
                  <button
                    type="button"
                    className={`daily-sales-catalog-toggle ${modoEdicionCatalogo ? 'is-active' : ''}`}
                    onClick={() => setModoEdicionCatalogo(actual => !actual)}
                    aria-pressed={modoEdicionCatalogo}
                  >
                    <Pencil size={14} />
                    {modoEdicionCatalogo ? 'Terminar' : 'Editar'}
                  </button>
                  <div>
                    <h3>Detalle de ventas</h3>
                    <p>{modoEdicionCatalogo ? 'Selecciona un producto para cambiar su nombre, precio o eliminarlo.' : 'Consulta el catálogo y las cantidades históricas de la fecha elegida.'}</p>
                  </div>
                </div>
                <span>Importe</span>
              </div>

              <div className="daily-sales-list">
                {productosVenta.filter(producto => {
                  if (producto.activo !== false || modoEdicionCatalogo) return true
                  const cantidadGuardada = producto.tipo === 'base'
                    ? registroVentaSeleccionado?.[producto.clave]
                    : registroVentaSeleccionado?.productos?.[producto.id]
                  return Number(cantidadGuardada || 0) > 0
                }).map(producto => {
                  const clavePrecio = producto.tipo === 'base' ? producto.clave : producto.id
                  return {
                    key: producto.tipo === 'base' ? producto.clave : `producto-${producto.id}`,
                    productoId: producto.id,
                    clave: producto.clave,
                    nombre: producto.nombre,
                    detalle: producto.activo === false ? 'Fuera del catálogo' : producto.detalle || 'Producto adicional',
                    precio: Number(registroVentaSeleccionado?.precios?.[clavePrecio] ?? producto.precio ?? 0),
                    icono: producto.icono === 'Users' ? Users : Package,
                    tipo: producto.tipo === 'base' ? 'base' : 'producto',
                    activo: producto.activo !== false
                  }
                })
                  .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
                  .map(item => {
                    const Icono = item.icono
                    const cantidadActual = item.tipo === 'base'
                      ? formularioVentas[item.clave]
                      : (formularioVentas.productos?.[item.productoId] ?? '0')
                    const cantidad = Number(cantidadActual || 0)
                    return (
                      <div className={`daily-sales-row ${modoEdicionCatalogo ? "catalog-editing" : ""}`} key={item.key}>
                        <div className="daily-sales-row-product">
                          <span className="daily-sales-icon"><Icono size={19} /></span>
                          <div><strong>{item.nombre}</strong><small>{(item.detalle)} · Q{item.precio.toFixed(2)} c/u</small></div>
                        </div>
                        <label className="daily-sales-quantity">
                          <span>Cantidad</span>
                          <input type="number" min="0" step="1" inputMode="numeric" value={cantidadActual} readOnly />
                        </label>
                        <strong className="daily-sales-row-total">Q{(cantidad * item.precio).toFixed(2)}</strong>
                        {modoEdicionCatalogo && item.activo && (
                          <button
                            type="button"
                            className="daily-sales-edit-product"
                            onClick={() => abrirEdicionProductoVenta(productosVenta.find(producto => producto.id === item.productoId))}
                          >
                            <Pencil size={14} /> Editar
                          </button>
                        )}
                      </div>
                    )
                  })}
              </div>
            </div>

            <div className="content-card">
              <h3>Historial de registros</h3>
              <p>Resumen de las fechas que ya tienen ventas o visitas registradas.</p>
              {registrosVentas.length === 0 ? <p className="empty">Todavía no hay registros diarios.</p> : (
                <div className="table-container">
                  <table><thead><tr><th>Fecha</th><th>Visitas</th><th>Agua</th><th>Proteína</th><th>Creatina</th><th>Ingresos</th></tr></thead>
                    <tbody>{[...registrosVentas].sort((a, b) => b.fecha.localeCompare(a.fecha)).map(registro => {
                      const total = registro.precios
                        ? productosVenta.reduce((suma, producto) => {
                            const clave = producto.tipo === 'base' ? producto.clave : producto.id
                            const cantidad = producto.tipo === 'base'
                              ? Number(registro[producto.clave] || 0)
                              : Number(registro.productos?.[producto.id] || 0)
                            return suma + cantidad * Number(registro.precios[clave] ?? producto.precio ?? 0)
                          }, 0)
                        : Number(registro.visitas || 0) * 15 + Number(registro.agua || 0) * 8 + Number(registro.proteina || 0) * 13 + Number(registro.creatina || 0) * 5 + productosVenta.filter(producto => producto.tipo !== 'base').reduce((suma, producto) => suma + Number(registro.productos?.[producto.id] || 0) * Number(producto.precio || 0), 0)
                      return <tr key={registro.fecha}><td><strong>{formatearFecha(registro.fecha)}</strong></td><td>{registro.visitas || 0}</td><td>{registro.agua || 0}</td><td>{registro.proteina || 0}</td><td>{registro.creatina || 0}</td><td><strong>Q{total.toFixed(2)}</strong></td></tr>
                    })}</tbody>
                  </table>
                </div>
              )}
            </div>

            {productoEditando && (
              <div className="modal-overlay" onClick={() => setProductoEditando(null)}>
                <div className="confirmation-modal product-edit-modal" role="dialog" aria-modal="true" aria-labelledby="edit-product-title" onClick={evento => evento.stopPropagation()}>
                  <button type="button" className="modal-close" aria-label="Cerrar" onClick={() => setProductoEditando(null)}><X size={18} /></button>
                  <span className="modal-icon"><Pencil size={24} /></span>
                  <h2 id="edit-product-title">Editar producto</h2>
                  <p className="modal-description">Modifica el nombre o el precio. Los cambios se aplicarán a los próximos registros.</p>
                  <form onSubmit={guardarEdicionProductoVenta}>
                    <div className="form-grid">
                      <label>Nombre del producto
                        <input value={formularioProductoEdicion.nombre} onChange={e => setFormularioProductoEdicion(actual => ({ ...actual, nombre: e.target.value }))} required />
                      </label>
                      <label>Precio de venta (Q)
                        <input type="number" min="0.01" step="0.01" value={formularioProductoEdicion.precio} onChange={e => setFormularioProductoEdicion(actual => ({ ...actual, precio: e.target.value }))} required />
                      </label>
                    </div>
                    <div className="modal-actions product-edit-actions">
                      <button type="button" className="modal-delete-button" onClick={() => { setProductoAEliminar(productoEditando); setProductoEditando(null) }}><Trash2 size={15} /> Eliminar</button>
                      <button type="button" className="modal-cancel-button" onClick={() => setProductoEditando(null)}>Cancelar</button>
                      <button type="submit" className="modal-primary-button"><Check size={15} /> Guardar cambios</button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {productoAEliminar && (
              <div className="modal-overlay" onClick={() => setProductoAEliminar(null)}>
                <div className="confirmation-modal" role="dialog" aria-modal="true" aria-labelledby="delete-product-title" onClick={evento => evento.stopPropagation()}>
                  <button type="button" className="modal-close" aria-label="Cerrar" onClick={() => setProductoAEliminar(null)}><X size={18} /></button>
                  <span className="modal-icon modal-icon-danger"><Trash2 size={25} /></span>
                  <h2 id="delete-product-title">¿Eliminar este producto?</h2>
                  <p className="modal-description">Ya no aparecerá en los registros de ventas nuevos. Los registros anteriores conservarán sus importes.</p>
                  <div className="modal-client-info">
                    <span>Producto seleccionado</span>
                    <strong>{(productoAEliminar.nombre)}</strong>
                    <small>Q{Number(productoAEliminar.precio || 0).toFixed(2)} por unidad</small>
                  </div>
                  <div className="modal-actions">
                    <button type="button" className="modal-cancel-button" onClick={() => setProductoAEliminar(null)}>Cancelar</button>
                    <button type="button" className="modal-delete-button" onClick={confirmarEliminarProductoVenta}><Trash2 size={16} /> Sí, eliminar</button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {seccion === 'Asistencia' && (
          <>
            <VisitasAdmin puedeEditar={user.id === '957283e7-1a4b-46b9-a1dd-81b941b10a92'} />
            <AsistenciaAdmin SelectorFecha={SelectorFecha} SelectorOpcion={SelectorOpcion} />
          </>
        )}

        {seccion === 'Instructores' && <GestionEmpleados />}

        {seccion === 'Finanzas' && <Finanzas pagosAdmin={pagosAdminFinanzas} hojas={hojasFinanzas} SelectorOpcion={SelectorOpcion} SelectorFecha={SelectorFecha} notificar={notificar} />}

        {seccion === 'Mediciones' && <Mediciones operador={user.id} administrador clientes={clientes} SelectorOpcion={SelectorOpcion} SelectorFecha={SelectorFecha} />}
        </div>
      </main>
      <Notificaciones notificaciones={notificaciones} />

      {/* MODAL DE RENOVACIÓN */}
      {clienteRenovando && (
        <div className="modal-overlay">
          <div
            className="confirmation-modal renewal-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="renewal-title"
          >
            <button
              type="button"
              className="modal-close"
              onClick={cerrarRenovacion}
              aria-label="Cerrar renovación"
            >
              <X size={19} />
            </button>

            <div className="modal-icon modal-icon-warning">
              <RefreshCw size={25} />
            </div>

            <h2 id="renewal-title">Renovar membresía</h2>
            <p className="modal-description">
              Registra el pago y el nuevo período de {clienteRenovando.nombre}.
            </p>

            <form onSubmit={guardarRenovacion}>
              <div className="renewal-form">
                {!renovacionNavidena && <>
                <label>
                  Tipo de renovación
                  <SelectorOpcion
                    value={formularioRenovacion.modalidad === 'anticipado' ? 'Pago anticipado' : 'Renovación normal'}
                    options={
                      membresiaVigente(clienteRenovando.vencimiento, hoyMembresias)
                        ? ['Pago anticipado', 'Renovación normal']
                        : ['Renovación normal']
                    }
                    onChange={valor => setFormularioRenovacion(actual => ({
                      ...actual,
                      modalidad: valor === 'Pago anticipado' ? 'anticipado' : 'normal',
                      promocion: '',
                      fechaInicioManual: ''
                    }))}
                  />
                </label>

                {formularioRenovacion.modalidad === 'anticipado' &&
                  membresiaVigente(clienteRenovando.vencimiento, hoyMembresias) && (
                    <p className="renewal-note">
                      <Check size={15} />
                      Se conservarán los días que todavía tiene disponibles.
                    </p>
                  )}

                </>}
                {renovacionNavidena && <p className="renewal-note">
                  <Check size={15} />
                  {fechaInicioRenovacion === clienteRenovando.vencimiento
                    ? `Se conserva la fecha habitual de renovación: ${formatearFecha(fechaInicioRenovacion)}.`
                    : 'La cobertura comienza en la fecha del pago porque la membresía anterior ya venció.'}
                </p>}

                <label>
                  Tipo de membresía
                  <SelectorOpcion
                    value={formularioRenovacion.tipo}
                    options={['Mensual', 'Quincenal']}
                    onChange={tipo => setFormularioRenovacion(actual => ({
                      ...actual,
                      tipo,
                      promocion: ''
                    }))}
                  />
                </label>

                {promocionesDisponiblesRenovacion.length > 0 && (
                  <label>
                    Promoción
                    <SelectorOpcion
                      value={promocionRenovacion?.nombre || 'Sin promoción'}
                      options={['Sin promoción', ...promocionesDisponiblesRenovacion.map(promo => promo.nombre)]}
                      onChange={valor => setFormularioRenovacion(actual => ({
                        ...actual,
                        promocion: valor === 'Sin promoción' ? '' : valor,
                        fechaInicioManual: promocionesDisponiblesRenovacion.find(promo => promo.nombre === valor)?.aplicaA === tipoPaqueteNavidad
                          ? '' : actual.fechaInicioManual
                      }))}
                    />
                  </label>
                )}

                <label>
                  Método de pago
                  <SelectorOpcion
                    value={formularioRenovacion.metodoPago}
                    options={['Efectivo', 'Transferencia']}
                    onChange={metodoPago => setFormularioRenovacion(actual => ({
                      ...actual,
                      metodoPago
                    }))}
                  />
                </label>

                <label>
                  Fecha de pago
                  <SelectorFecha
                    value={formularioRenovacion.fechaPago}
                    fechaMaxima={hoyMembresias}
                    onChange={fecha => setFormularioRenovacion(actual => ({
                      ...actual,
                      fechaPago: fecha,
                      fechaInicioManual: actual.fechaInicioManual > fecha ? '' : actual.fechaInicioManual,
                      promocion: renovacionNavidena ? actual.promocion : ''
                    }))}
                  />
                </label>


                {!renovacionNavidena && formularioRenovacion.modalidad !== 'anticipado' &&
                  (!clienteRenovando.vencimiento || clienteRenovando.vencimiento <= fechaPagoRenovacion) && (
                    <div>
                      {formularioRenovacion.fechaInicioManual && <label>
                        Inicio de la membresía
                        <SelectorFecha value={formularioRenovacion.fechaInicioManual}
                          fechaMinima={clienteRenovando.vencimiento} fechaMaxima={fechaPagoRenovacion}
                          etiqueta="Inicio de la membresía" enFlujo
                          onChange={fechaInicioManual => setFormularioRenovacion(actual => ({ ...actual, fechaInicioManual }))} />
                      </label>}
                      <button type="button" className="cancel-button" onClick={() => setFormularioRenovacion(actual => ({
                        ...actual,
                        fechaInicioManual: actual.fechaInicioManual ? '' : clienteRenovando.vencimiento || fechaPagoRenovacion,
                        promocion: ''
                      }))}>
                        {formularioRenovacion.fechaInicioManual ? 'Usar la fecha de pago como inicio' : 'Editar inicio de la membresía'}
                      </button>
                    </div>
                  )}

                <label>
                  Precio a pagar
                  <input type="text" value={`Q${Number(precioRenovacion).toFixed(2)}`} readOnly />
                </label>
                {calculoRenovacion.origen === 'especial' && (
                  <p className="renewal-note renewal-note-precio">
                    <Tag size={15} />
                    Precio especial del cliente · Q{calculoRenovacion.importe.toFixed(2)} en lugar de Q{PRECIO_MENSUAL}
                  </p>
                )}
                {calculoRenovacion.origen === 'promocion' && precioEspecialRenovando !== null && formularioRenovacion.tipo === 'Mensual' && (
                  <p className="renewal-note renewal-note-precio">
                    <Tag size={15} />
                    Se cobra el precio de {promocionRenovacion?.nombre}. No se combina con su precio especial de Q{precioEspecialRenovando.toFixed(2)}.
                  </p>
                )}
                {precioEspecialRenovando !== null && formularioRenovacion.tipo === 'Quincenal' && !promocionRenovacion && (
                  <p className="renewal-note renewal-note-precio">
                    <Tag size={15} />
                    El precio especial aplica a la mensualidad. La quincena mantiene su tarifa.
                  </p>
                )}
              </div>

              <div className="renewal-preview">
                <h4>Resumen de la nueva membresía</h4>
                <div>
                  <span>Fecha de pago</span>
                  <strong>{formatearFecha(formularioRenovacion.fechaPago || hoyMembresias)}</strong>
                </div>
                <div>
                  <span>Inicio de la membresía</span>
                  <strong>{formatearFecha(fechaInicioRenovacion)}</strong>
                </div>
                <div>
                  <span>Fecha de vencimiento</span>
                  <strong>{formatearFecha(fechaFinRenovacion)}</strong>
                </div>
              </div>

              <div className="modal-actions">
                <button type="button" className="modal-cancel-button" onClick={cerrarRenovacion}>
                  Cancelar
                </button>
                <button type="submit" className="modal-primary-button">
                  Confirmar pago
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODALES DE AVISO */}
      {aviso && (
        <div className="modal-overlay">
          <div
            className="confirmation-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="modal-title"
          >
            <button type="button" className="modal-close" disabled={guardandoVigencia || eliminandoCliente || eliminandoFamilia} onClick={cerrarAviso} aria-label="Cerrar aviso">
              <X size={19} />
            </button>

            <div className={`modal-icon ${
              aviso.tipo === 'eliminar' || aviso.tipo === 'eliminarPromocion' || aviso.tipo === 'eliminarFamilia'
                ? 'modal-icon-danger'
                : 'modal-icon-warning'
            }`}>
              {aviso.tipo === 'confirmarRecordatorio' || aviso.tipo === 'reciboGenerado'
                ? <MessageCircle size={26} />
                : aviso.tipo === 'renovacionExitosa'
                  ? <Check size={27} />
                  : <AlertTriangle size={27} />}
            </div>

            {aviso.tipo === 'sinSegundoApellido' && (
              <>
                <h2 id="modal-title">¿Estás seguro de que quieres dejar así el nombre del cliente?</h2>
                <p className="modal-description">Revisa si falta un segundo apellido en <strong>{aviso.nombre}</strong>.</p>
                <div className="modal-actions">
                  <button type="button" className="modal-cancel-button" onClick={() => {
                    cerrarAviso()
                    document.getElementById('cliente-nombre-completo')?.focus()
                  }} autoFocus>
                    Volver y editar
                  </button>
                  <button type="button" className="modal-primary-button" disabled={guardandoAltaFamiliar} onClick={() => guardarCliente(true)}>
                    Sí, guardar así
                  </button>
                </div>
              </>
            )}

            {aviso.tipo === 'duplicado' && (
              <>
                <h2 id="modal-title">Cliente ya registrado</h2>
                <p className="modal-description">
                  No se puede registrar este número porque ya pertenece a un cliente.
                </p>
                <div className="modal-client-info">
                  <span>Cliente registrado</span>
                  <strong>{aviso.cliente.nombre}</strong>
                  <small>{aviso.cliente.telefono}</small>
                </div>
                <button className="modal-primary-button" onClick={cerrarAviso}>Entendido</button>
              </>
            )}

            {aviso.tipo === 'fecha' && (
              <>
                <h2 id="modal-title">{aviso.titulo}</h2>
                <p className="modal-description">{aviso.mensaje}</p>
                <button className="modal-primary-button" onClick={cerrarAviso}>Entendido</button>
              </>
            )}

            {aviso.tipo === 'renovacionExitosa' && (
              <>
                <h2 id="modal-title">{aviso.esConsultaRecibo ? 'Recibo de membresía' : aviso.esNuevoCliente ? 'Cliente registrado' : 'Renovación registrada'}</h2>
                <p className="modal-description">
                  {aviso.esConsultaRecibo ? obtenerConceptoRecibo(aviso.registro) : aviso.esNuevoCliente
                    ? `${aviso.cliente.nombre} se registró correctamente.`
                    : `La renovación de ${aviso.cliente.nombre} se registró correctamente.`}
                </p>
                <div className="modal-client-info">
                  <span>RECIBO No. {formatearNumeroRecibo(aviso.registro.numeroRecibo)}</span>
                  <strong>{aviso.cliente.nombre}</strong>
                  <small>
                    Q{Number(aviso.registro.precio || 0).toFixed(2)} · Vigencia: {formatearFecha(aviso.registro.fechaInicio)} al {formatearFecha(aviso.registro.fechaFin)}
                  </small>
                </div>
                {familiaDe(aviso.cliente.id ?? aviso.registro.clienteId) && (
                  <p className="modal-description">
                    WhatsApp familiar · {familiaDe(aviso.cliente.id ?? aviso.registro.clienteId).responsable}
                    {' · '}{familiaDe(aviso.cliente.id ?? aviso.registro.clienteId).telefono}
                  </p>
                )}
                {errorRecibo && <p className="modal-description">{errorRecibo}</p>}
                {aviso.vigenciaGuardada && <p role="status">Vigencia actualizada. El recibo usará estas fechas.</p>}
                {aviso.inicioEdicion != null ? (
                  <form onSubmit={guardarVigenciaRecibo}>
                    <div className="renewal-form" style={{ display: 'block' }}>
                      <span>Nuevo inicio de la membresía</span>
                      <SelectorFecha value={aviso.inicioEdicion} disabled={guardandoVigencia}
                        fechaMaxima={aviso.registro.fechaInicio > aviso.registro.fechaPago
                          ? aviso.registro.fechaInicio : aviso.registro.fechaPago}
                        etiqueta="Nuevo inicio de la membresía" enFlujo
                        onChange={inicioEdicion => setAviso(actual => ({ ...actual, inicioEdicion }))} />
                    </div>
                    <p className="modal-description">El vencimiento se recalcula según el plan. Para corregir el vencimiento de una mensualidad, puedes guardar con la misma fecha de inicio.</p>
                    <div className="modal-actions">
                      <button type="button" className="modal-cancel-button" disabled={guardandoVigencia}
                        onClick={() => {
                          setErrorRecibo('')
                          setAviso(actual => ({ ...actual, inicioEdicion: null }))
                        }}>Cancelar edición</button>
                      <button type="submit" className="modal-primary-button" disabled={guardandoVigencia}>
                        {guardandoVigencia ? 'Guardando…' : 'Guardar vigencia'}
                      </button>
                    </div>
                  </form>
                ) : <div className="modal-actions">
                  <button className="modal-cancel-button" onClick={cerrarAviso}>
                    Cerrar
                  </button>
                  {aviso.reciboPendiente && !aviso.cliente.archivado && (['Renovación en recepción', 'Reactivación en recepción'].includes(aviso.registro.modalidad) ||
                      (aviso.registro.modalidad === 'Inscripción inicial' && aviso.registro.tipo === 'Mensual')) &&
                    <button type="button" className="modal-cancel-button" disabled={generandoRecibo}
                      onClick={() => {
                        setErrorRecibo('')
                        setAviso(actual => ({ ...actual, inicioEdicion: actual.registro.fechaInicio, vigenciaGuardada: false }))
                      }}>Editar membresía</button>}
                  <button
                    className="modal-primary-button"
                    onClick={generarReciboYEnviarWhatsApp}
                    disabled={generandoRecibo}
                  >
                    <MessageCircle size={16} />
                    {generandoRecibo ? 'Generando recibo...' : 'Generar recibo y enviar por WhatsApp'}
                  </button>
                </div>}
              </>
            )}

            {aviso.tipo === 'reciboGenerado' && (
              <>
                <h2 id="modal-title">Recibo listo para enviar</h2>
                <p className="modal-description">
                  {aviso.compartido
                    ? `El recibo se envió al menú de compartir de tu teléfono. Confirma en WhatsApp que el mensaje llegó al chat de ${aviso.cliente.nombre}.`
                    : aviso.copiado
                    ? `Se abrió WhatsApp con el chat de ${aviso.cliente.nombre}. El recibo ya está copiado: presiona Ctrl + V dentro del chat para pegarlo y luego presiona Enviar.`
                    : `Se abrió WhatsApp con el chat de ${aviso.cliente.nombre}. No fue posible copiar el recibo, así que se descargó el archivo ${aviso.nombreArchivo}. Adjúntalo en el chat con el clip y presiona Enviar.`}
                </p>
                <div className="modal-client-info">
                  <span>RECIBO No. {formatearNumeroRecibo(aviso.registro.numeroRecibo)}</span>
                  <strong>{aviso.cliente.nombre}</strong>
                  <small>Q{Number(aviso.registro.precio || 0).toFixed(2)}</small>
                </div>
                {aviso.registro.ventaId && aviso.whatsappUrl && <a className="cancel-button"
                  href={aviso.whatsappUrl} target="_blank" rel="noopener noreferrer">Abrir chat del cliente</a>}
                {aviso.registro.ventaId && <button type="button" className="modal-primary-button"
                  disabled={confirmandoEnvio} onClick={confirmarEnvioRecepcion}>Sí, ya lo envié</button>}
                {errorRecibo && <p role="alert">{errorRecibo}</p>}
                <button className="modal-primary-button" onClick={cerrarAviso}>Entendido</button>
              </>
            )}

            {aviso.tipo === 'confirmarRecordatorio' && (
              <>
                <h2 id="modal-title">¿Enviaste el recordatorio?</h2>
                <p className="modal-description">
                  Se abrió WhatsApp con el mensaje preparado para {aviso.cliente.nombre}.
                  Cuando hayas enviado el mensaje desde WhatsApp, confirma aquí para registrar el aviso.
                </p>
                <div className="modal-client-info">
                  <span>Recordatorio</span>
                  <strong>{aviso.cliente.nombre}</strong>
                  <small>{obtenerTituloAviso(aviso.diasAntes)}</small>
                  {aviso.familia && <small>WhatsApp familiar · {aviso.familia.responsable} · {aviso.familia.telefono}</small>}
                </div>
                <div className="modal-actions">
                  <button className="modal-cancel-button" onClick={cerrarAviso}>
                    Todavía no
                  </button>
                  <button className="modal-primary-button" onClick={confirmarRecordatorioEnviado}>
                    <Check size={16} /> Sí, mensaje enviado
                  </button>
                </div>
              </>
            )}

            {aviso.tipo === 'eliminar' && (
              <>
                <h2 id="modal-title">¿Eliminar este cliente?</h2>
                <p className="modal-description">
                  Se eliminará su ficha y podrás volver a inscribirlo con el mismo teléfono.
                  Sus pagos y recibos quedarán en el historial.
                </p>
                <div className="modal-client-info">
                  <span>Cliente seleccionado</span>
                  <strong>{aviso.cliente.nombre}</strong>
                  <small>{aviso.cliente.telefono}</small>
                </div>
                {errorEliminarCliente && <p className="modal-description" role="alert">{errorEliminarCliente}</p>}
                <div className="modal-actions">
                  <button className="modal-cancel-button" disabled={eliminandoCliente} onClick={cerrarAviso}>Cancelar</button>
                  <button className="modal-delete-button" disabled={eliminandoCliente} onClick={confirmarEliminar}>
                    <Trash2 size={16} /> {eliminandoCliente ? 'Eliminando…' : 'Sí, eliminar'}
                  </button>
                </div>
              </>
            )}

            {aviso.tipo === 'eliminarFamilia' && (
              <>
                <h2 id="modal-title">¿Eliminar esta familia?</h2>
                <p className="modal-description">
                  Se quitará el grupo y su WhatsApp compartido. Cada integrante conservará su ficha, membresía y pagos.
                  Los integrantes sin número personal quedarán sin un teléfono de contacto.
                </p>
                <div className="modal-client-info">
                  <span>Familia seleccionada</span>
                  <strong>{aviso.familia.responsable}</strong>
                  <small>{aviso.familia.telefono}</small>
                </div>
                {errorEliminarFamilia && <p className="modal-description" role="alert">{errorEliminarFamilia}</p>}
                <div className="modal-actions">
                  <button type="button" className="modal-cancel-button" disabled={eliminandoFamilia} onClick={cerrarAviso} autoFocus>
                    Cancelar
                  </button>
                  <button type="button" className="modal-delete-button" disabled={eliminandoFamilia} onClick={confirmarEliminarFamilia}>
                    <Trash2 size={16} /> {eliminandoFamilia ? 'Eliminando…' : 'Sí, eliminar familia'}
                  </button>
                </div>
              </>
            )}

            {aviso.tipo === 'eliminarPromocion' && (
              <>
                <h2 id="modal-title">¿Eliminar esta promoción?</h2>
                <p className="modal-description">
                  Los nuevos registros ya no podrán utilizar esta promoción.
                </p>
                <div className="modal-client-info">
                  <span>Promoción seleccionada</span>
                  <strong>{aviso.promocion.nombre}</strong>
                  <small>Q{Number(aviso.promocion.precio).toFixed(2)}</small>
                </div>
                <div className="modal-actions">
                  <button className="modal-cancel-button" onClick={cerrarAviso}>Cancelar</button>
                  <button className="modal-delete-button" onClick={confirmarEliminar}>
                    <Trash2 size={16} /> Sí, eliminar
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
function PantallaLogin() {
  const [turnoTerminado] = useState(() => sessionStorage.getItem(CLAVE_CIERRE_TURNO) === '1')
  const [identificador, setIdentificador] = useState('')
  const [contrasena, setContrasena] = useState('')
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)
const [modoOscuroLogin, setModoOscuroLogin] = useState(() => {
  return localStorage.getItem('zona-fitness-tema') === 'oscuro'
})

useEffect(() => {
  localStorage.setItem(
    'zona-fitness-tema',
    modoOscuroLogin ? 'oscuro' : 'claro'
  )
}, [modoOscuroLogin])

  const iniciarSesion = async (e) => {
    e.preventDefault()
    if (cargando) return
    const email = identificadorACorreo(identificador)
    if (!email) {
      setError('Escribe tu usuario de instructor o tu correo de administrador.')
      return
    }
    setError('')
    setCargando(true)
    try {
      sessionStorage.removeItem(CLAVE_TURNO_SESION)
      sessionStorage.removeItem(CLAVE_CIERRE_TURNO)
      const { error: errorAcceso } = await supabase.auth.signInWithPassword({
        email,
        password: contrasena
      })
      if (errorAcceso) {
        setError(errorAcceso.code === 'invalid_credentials'
          ? 'Revisa tu usuario o correo y tu contraseña.'
          : 'No se pudo iniciar sesión. Inténtalo de nuevo en un momento.')
      }
    } catch {
      setError('No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.')
    } finally {
      setCargando(false)
    }
  }

  return (
<div className={`login-container ${modoOscuroLogin ? 'dark-mode' : ''}`}>      <form className="login-card" onSubmit={iniciarSesion}>
<button
  type="button"
  className="login-theme-toggle"
  onClick={() => setModoOscuroLogin(!modoOscuroLogin)}
  title={modoOscuroLogin ? 'Activar modo claro' : 'Activar modo oscuro'}
>
  {modoOscuroLogin ? <Sun size={20} /> : <Moon size={20} />}
</button>
        <h1>Zona Fitness Club</h1>
        <p>{turnoTerminado ? 'El turno terminó. Inicia sesión para el relevo.' : 'Inicia sesión para continuar'}</p>

        <label htmlFor="identificador-acceso">Usuario de instructor o correo de administrador</label>
        <input
          type="text"
          id="identificador-acceso"
          value={identificador}
          onChange={(e) => setIdentificador(e.target.value)}
          placeholder="Tu usuario o correo"
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="username"
          required
        />

        <label htmlFor="contrasena-acceso">Contraseña</label>
        <input
          id="contrasena-acceso"
          type="password"
          autoComplete="current-password"
          value={contrasena}
          onChange={(e) => setContrasena(e.target.value)}
          placeholder="Tu contraseña"
          required
        />

        {error && <p className="login-error">{error}</p>}

        <button type="submit" disabled={cargando}>
          {cargando ? 'Iniciando sesión...' : 'Iniciar sesión'}
        </button>
      </form>
    </div>
  )
}
function App() {
  const [sesion, setSesion] = useState(null)
  const [verificando, setVerificando] = useState(true)
  const [acceso, setAcceso] = useState(null)
  const [intentoAcceso, setIntentoAcceso] = useState(0)

  useEffect(() => {
    let activo = true

    async function comprobarSesion() {
      const { data, error } = await supabase.auth.getSession()

      if (!activo) return

      if (error) {
        console.error('Error verificando sesión:', error)
      }

      setSesion(data?.session || null)
      setVerificando(false)
    }

    comprobarSesion()

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_evento, nuevaSesion) => {
      setSesion(nuevaSesion)
      setVerificando(false)
    })

    return () => {
      activo = false
      subscription.unsubscribe()
    }
  }, [])

  // Consulta el rol de la cuenta (administrador o empleado) en la tabla perfiles
  const idUsuario = sesion?.user?.id

  useEffect(() => {
    if (!idUsuario) {
      setAcceso(null)
      return
    }

    let activo = true
    setAcceso(null)

    async function cargarPerfil() {
      const { data, error } = await supabase
        .from('perfiles')
        .select('id, nombre_completo, rol, activo')
        .eq('id', idUsuario)
        .maybeSingle()

      if (!activo) return

      if (error) {
        console.error('Error verificando el perfil:', error)
        setAcceso({ idUsuario, estado: 'error', perfil: null })
        return
      }

      setAcceso({ idUsuario, estado: 'listo', perfil: data || null })
    }

    cargarPerfil()

    return () => {
      activo = false
    }
  }, [idUsuario, intentoAcceso])

  if (verificando) {
    return (
      <div className="auth-loading">
        Verificando acceso...
      </div>
    )
  }

  if (!sesion) return <PantallaLogin />

  if (!acceso || acceso.idUsuario !== sesion.user.id) {
    return (
      <div className="auth-loading">
        Verificando acceso...
      </div>
    )
  }

  if (acceso.estado === 'error') {
    return (
      <PantallaAcceso
        titulo="No se pudo verificar tu acceso"
        mensaje="Revisa tu conexión a internet e inténtalo de nuevo."
        onReintentar={() => setIntentoAcceso(numero => numero + 1)}
      />
    )
  }

  const perfil = acceso.perfil

  if (!perfil || !perfil.activo) {
    return (
      <PantallaAcceso
        titulo="Cuenta sin acceso"
        mensaje="Tu cuenta no tiene acceso al sistema. Comunícate con el administrador."
      />
    )
  }

  if (perfil.rol === 'admin') {
    return <Aplicacion key={sesion.user.id} user={sesion.user} />
  }

  if (perfil.rol === 'empleado') {
    return <PanelInstructores user={sesion.user} perfil={perfil} SelectorOpcion={SelectorOpcion} SelectorFecha={SelectorFecha} />
  }

  return (
    <PantallaAcceso
      titulo="Cuenta sin acceso"
      mensaje="Tu cuenta no tiene un rol válido. Comunícate con el administrador."
    />
  )
}

export default App
