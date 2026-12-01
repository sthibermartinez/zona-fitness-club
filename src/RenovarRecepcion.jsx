import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { avisarVentaRegistrada, nombreVisitanteValido } from './CajaTurno'

const fecha = valor => valor.split('-').reverse().join('/')
const moneda = valor => `Q${Number(valor).toFixed(2)}`
const metodosInscripcion = ['Efectivo', 'Tarjeta', 'Transferencia']

export default function RenovarRecepcion({ cliente, turno, operador, onCobro, SelectorOpcion, nombreInicial = '' }) {
  const alta = !cliente
  const reactivar = cliente?.activo === false
  const clienteId = cliente?.id ?? null
  const [nombre, setNombre] = useState(nombreInicial)
  const [telefono, setTelefono] = useState('')
  const nombreLimpio = nombre.trim().replace(/\s+/g, ' ')
  const datosValidos = !alta || (nombreVisitanteValido.test(nombreLimpio) && /^[0-9]{8}$/.test(telefono))
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState('Mensual')
  const [metodo, setMetodo] = useState('Efectivo')
  const [promocion, setPromocion] = useState('')
  const [opcionesPromocion, setOpcionesPromocion] = useState([])
  const [previa, setPrevia] = useState(null)
  const [error, setError] = useState('')
  const [confirmando, setConfirmando] = useState(false)
  const clave = `zfc-renovacion:${operador}:${clienteId ?? 'alta'}`
  const [pendiente, setPendiente] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(clave)) } catch { return null }
  })
  const ocupado = useRef(false)

  useEffect(() => {
    if (!abierto || pendiente) return
    let activo = true
    setPrevia(null)
    setError('')
    if (!datosValidos) return
    const temporizador = setTimeout(() => {
      supabase.rpc('renovar_en_recepcion', {
        p_cliente: clienteId === null ? null : String(clienteId), p_tipo: tipo, p_promocion_id: promocion || null,
        ...(alta && { p_nombre: nombreLimpio, p_telefono: telefono, p_metodo: metodo })
      }).then(({ data, error }) => {
        if (!activo) return
        if (error) {
          setError(error.code === 'PGRST202' ? 'Hace falta aplicar la actualización de recepción en Supabase.' : error.message)
        } else {
          setPrevia(data)
          setOpcionesPromocion(data.promocionesDisponibles || [])
        }
      })
    }, alta ? 300 : 0)
    return () => { activo = false; clearTimeout(temporizador) }
  }, [abierto, alta, clienteId, datosValidos, nombreLimpio, telefono, tipo, promocion, metodo, pendiente])

  async function cobrar() {
    if (ocupado.current || (!pendiente && (!previa || !turno || !datosValidos))) return
    const datos = pendiente || { p_operacion: crypto.randomUUID(), p_cliente: clienteId === null ? null : String(clienteId), p_tipo: tipo,
      p_promocion_id: promocion || null, p_turno: turno, p_previa: previa,
      ...(alta && { p_nombre: nombreLimpio, p_telefono: telefono, p_metodo: metodo }) }
    try { sessionStorage.setItem(clave, JSON.stringify(datos)) } catch {
      setError('Habilita el almacenamiento de esta pestaña para poder confirmar el cobro.')
      return
    }
    ocupado.current = true
    setConfirmando(true)
    setPendiente(datos)
    setError('')
    try {
      const { data, error } = await supabase.rpc('renovar_en_recepcion', datos)
      if (error) {
        if (error.code === 'P0001' || error.code === 'PGRST202') {
          sessionStorage.removeItem(clave)
          setPendiente(null)
          setPrevia(null)
          setAbierto(false)
          setError(error.code === 'PGRST202' ? 'Hace falta aplicar la actualización de recepción en Supabase.' : error.message)
          return
        }
        throw error
      }
      sessionStorage.removeItem(clave)
      setPendiente(null)
      setAbierto(false)
      onCobro(data)
      avisarVentaRegistrada(true)
    } catch {
      setError('No se pudo confirmar el cobro. Reintenta esta misma operación.')
    } finally {
      ocupado.current = false
      setConfirmando(false)
    }
  }

  const cotizacion = pendiente?.p_previa || previa
  return <div className="pi-verificacion pi-recepcion">
    {!abierto && !pendiente ? <button type="button" className="pi-boton pi-boton-primario"
      onClick={() => {
        if (alta) {
          setNombre(nombreInicial)
          setMetodo('Efectivo')
        }
        setAbierto(true)
      }}>{alta ? 'Inscribir cliente nuevo' : reactivar ? 'Reactivar membresía' : 'Renovar membresía'}</button> : <>
      {!pendiente && <>
        {alta && <>
          <label>Nombre y dos apellidos
            <input className="pi-buscador" value={nombre} maxLength={120} autoComplete="off"
              onChange={e => {
                setPrevia(null)
                setNombre(e.target.value.replace(/(^|[^\p{L}\p{M}\p{N}])(\p{L})/gu,
                  (_, separador, inicial) => separador + inicial.toLocaleUpperCase('es-GT')))
              }} />
          </label>
          <label>Teléfono de 8 dígitos
            <input className="pi-buscador" value={telefono} inputMode="numeric" autoComplete="off" maxLength={8}
              onChange={e => { setPrevia(null); setTelefono(e.target.value.replace(/[^0-9]/g, '')) }} />
          </label>
        </>}
        <label>Plan <select value={tipo} onChange={e => { setPrevia(null); setTipo(e.target.value); setPromocion(''); setOpcionesPromocion([]) }}>
          <option>Mensual</option><option>Quincenal</option>
        </select></label>
        <label>Promoción
          <select value={promocion} disabled={!datosValidos || opcionesPromocion.length === 0}
            onChange={e => { setPrevia(null); setPromocion(e.target.value) }}>
            <option value="">{opcionesPromocion.length ? 'Sin promoción' : 'Sin promociones disponibles'}</option>
            {opcionesPromocion.map(opcion => (
              <option key={opcion.id} value={opcion.id}>{opcion.nombre} · {moneda(opcion.precio)}</option>
            ))}
          </select>
        </label>
        {alta && <div className="pi-recepcion-metodo" role="group" aria-label="Método de pago">
          <span>Método de pago</span>
          <SelectorOpcion value={metodo} options={metodosInscripcion} onChange={opcion => {
            if (opcion === metodo) return
            setPrevia(null)
            setMetodo(opcion)
          }} />
        </div>}
      </>}
      {cotizacion && <>
        {cotizacion.promocion && <p>Promoción · <strong>{cotizacion.promocion}</strong></p>}
        {cotizacion.cuotaInscripcion > 0 && <p>{cotizacion.reactivacion ? 'Reinscripción' : 'Inscripción'} · {moneda(cotizacion.cuotaInscripcion)}</p>}
        <p>{cotizacion.metodoPago || 'Efectivo'} · <strong>{moneda(cotizacion.precio)}</strong></p>
        <p>Fecha del pago · {fecha(cotizacion.fechaPago)}</p>
        <p>Vigencia · {fecha(cotizacion.fechaInicio)} al {fecha(cotizacion.fechaFin)}</p>
      </>}
      <button type="button" className="pi-boton pi-boton-primario" disabled={confirmando || (!pendiente && (!previa || !turno || !datosValidos))}
        onClick={cobrar}>{confirmando ? 'Confirmando…' : pendiente ? 'Reintentar cobro' : alta ? 'Inscribir y confirmar pago' : reactivar ? 'Reactivar y confirmar pago' : 'Confirmar pago en efectivo'}</button>
      {!pendiente && <button type="button" className="pi-boton pi-boton-secundario" onClick={() => setAbierto(false)}>Cancelar</button>}
    </>}
    {error && <p className="pi-error" role="alert">{error}</p>}
  </div>
}
