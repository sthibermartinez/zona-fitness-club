import { corregirApellidosConocidos } from './apellidosConocidos'
import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'
import { avisarVentaRegistrada, nombreVisitanteValido } from './CajaTurno'

const fecha = valor => valor.split('-').reverse().join('/')
const moneda = valor => `Q${Number(valor).toFixed(2)}`
const metodosInscripcion = ['Efectivo', 'Tarjeta', 'Transferencia']

export default function RenovarRecepcion({ cliente, turno, operador, onCobro, SelectorOpcion, nombreInicial = '', anticipado = false, bloqueado = false }) {
  const alta = !cliente
  const reactivar = cliente?.activo === false
  const clienteId = cliente?.id ?? null
  const [nombre, setNombre] = useState(nombreInicial)
  const [telefono, setTelefono] = useState('')
  const [usarFamilia, setUsarFamilia] = useState(false)
  const [telefonoFamiliar, setTelefonoFamiliar] = useState('')
  const [familia, setFamilia] = useState(null)
  const [estadoFamilia, setEstadoFamilia] = useState('')
  const familiaId = usarFamilia ? familia?.id : null
  const nombreLimpio = nombre.trim().replace(/\s+/g, ' ')
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState('Mensual')
  const [metodo, setMetodo] = useState('')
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
  const datosValidos = Boolean(metodo) && (!alta || (nombreVisitanteValido.test(nombreLimpio) && (usarFamilia ? Boolean(familiaId) : /^[0-9]{8}$/.test(telefono))))

  useEffect(() => {
    if (!abierto || !alta || !usarFamilia || pendiente || !/^[0-9]{8}$/.test(telefonoFamiliar)) return
    let vigente = true
    setEstadoFamilia('Buscando familia…')
    supabase.rpc('listar_familias_clientes', { p_telefono: telefonoFamiliar })
      .then(({ data, error }) => {
        if (!vigente) return
        setFamilia(error ? null : data?.[0] ?? null)
        setEstadoFamilia(error ? 'No se pudo consultar la familia.' : data?.length ? ''
          : 'No se encontró una familia con ese número. Pide a Administración que la vincule.')
      })
    return () => { vigente = false }
  }, [abierto, alta, usarFamilia, telefonoFamiliar, pendiente])

  useEffect(() => {
    if (!abierto || pendiente || bloqueado) return
    let activo = true
    setPrevia(null)
    setError('')
    if (!datosValidos) return
    const temporizador = setTimeout(() => {
      supabase.rpc('renovar_en_recepcion', {
        p_cliente: clienteId === null ? null : String(clienteId), p_tipo: tipo, p_promocion_id: promocion || null,
        ...(anticipado && { p_anticipado: true }),
        p_metodo: metodo,
        ...(alta && { p_nombre: corregirApellidosConocidos(nombreLimpio), p_telefono: telefono, ...(familiaId && { p_familia: familiaId }) })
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
  }, [abierto, alta, clienteId, datosValidos, nombreLimpio, telefono, tipo, promocion, metodo, familiaId, anticipado, bloqueado, pendiente])

  async function cobrar() {
    if (ocupado.current || (!pendiente && (!previa || !turno || !datosValidos || bloqueado))) return
    const datos = pendiente || { p_operacion: crypto.randomUUID(), p_cliente: clienteId === null ? null : String(clienteId), p_tipo: tipo,
      p_promocion_id: promocion || null, p_turno: turno, p_previa: previa,
      ...(anticipado && { p_anticipado: true }),
      p_metodo: metodo,
      ...(alta && { p_nombre: corregirApellidosConocidos(nombreLimpio), p_telefono: telefono, ...(familiaId && { p_familia: familiaId }) }) }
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

  if (bloqueado && !pendiente) return null

  const cotizacion = pendiente?.p_previa || previa
  return <div className="pi-verificacion pi-recepcion">
    {!abierto && !pendiente ? <button type="button" className="pi-boton pi-boton-primario"
      onClick={() => {
        setMetodo('')
        if (alta) {
          setNombre(nombreInicial)
          setUsarFamilia(false)
          setFamilia(null)
          setTelefonoFamiliar('')
          setEstadoFamilia('')
        }
        setAbierto(true)
      }}>{alta ? 'Inscribir cliente nuevo' : reactivar ? 'Reactivar membresía' : anticipado ? 'Renovar por anticipado' : 'Renovar membresía'}</button> : <div className="pi-modal-fondo pi-recepcion-modal-fondo" onClick={() => { if (!pendiente) setAbierto(false) }}>
      <div className="pi-modal pi-recepcion-modal" role="dialog" aria-modal="true" aria-labelledby="pi-recepcion-modal-titulo" onClick={evento => evento.stopPropagation()}>
      <h2 id="pi-recepcion-modal-titulo">{alta ? 'Inscribir cliente nuevo' : reactivar ? 'Reactivar membresía' : anticipado ? 'Renovar por anticipado' : 'Renovar membresía'}</h2>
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
          {usarFamilia ? <>
            <label>Teléfono familiar de 8 dígitos
              <input className="pi-buscador" value={telefonoFamiliar} inputMode="numeric" autoComplete="off" maxLength={8}
                onChange={e => {
                  setFamilia(null)
                  setPrevia(null)
                  setEstadoFamilia('')
                  setTelefonoFamiliar(e.target.value.replace(/[^0-9]/g, ''))
                }} />
            </label>
            {estadoFamilia && <p role="status">{estadoFamilia}</p>}
            {familia && <p role="status">Familia encontrada · <strong>{familia.responsable}</strong></p>}
          </> : <label>Teléfono de 8 dígitos
            <input className="pi-buscador" value={telefono} inputMode="numeric" autoComplete="off" maxLength={8}
              onChange={e => { setPrevia(null); setTelefono(e.target.value.replace(/[^0-9]/g, '')) }} />
          </label>}
          <button type="button" className="pi-boton pi-boton-secundario" onClick={() => {
            setFamilia(null)
            setPrevia(null)
            setEstadoFamilia('')
            setTelefonoFamiliar('')
            setUsarFamilia(!usarFamilia)
          }}>{usarFamilia ? 'Usar teléfono propio' : 'Vincular a una familia existente'}</button>
        </>}
        <div className="pi-recepcion-selector" role="group" aria-label="Plan">
          <span>Plan</span>
          <SelectorOpcion value={tipo} options={['Mensual', 'Quincenal']} onChange={opcion => {
            if (opcion === tipo) return
            setPrevia(null)
            setTipo(opcion)
            setPromocion('')
            setOpcionesPromocion([])
          }} />
        </div>
        <div className="pi-recepcion-selector" role="group" aria-label="Promoción">
          <span>Promoción</span>
          <SelectorOpcion value={promocion} disabled={!datosValidos || opcionesPromocion.length === 0}
            options={[
              { value: '', label: opcionesPromocion.length ? 'Sin promoción' : 'Sin promociones disponibles' },
              ...opcionesPromocion.map(opcion => ({ value: String(opcion.id), label: `${opcion.nombre} · ${moneda(opcion.precio)}` }))
            ]}
            onChange={opcion => {
              if (opcion === promocion) return
              setPrevia(null)
              setPromocion(opcion)
            }} />
        </div>
        <div className="pi-recepcion-selector" role="group" aria-label="Método de pago">
          <span>Método de pago</span>
          <SelectorOpcion value={metodo} options={[{ value: '', label: 'Seleccionar método de pago' }, ...metodosInscripcion]} onChange={opcion => {
            if (opcion === metodo) return
            setPrevia(null)
            setMetodo(opcion)
          }} />
        </div>
      </>}
      {cotizacion && <>
        {cotizacion.telefonoFamiliar && <p>WhatsApp familiar · <strong>{cotizacion.telefonoFamiliar}</strong></p>}
        {cotizacion.promocionInscripcion && <div className="pi-promocion" role="status">
          <strong>{cotizacion.promocionInscripcion.nombre}</strong>
          <span>Inscripción {moneda(cotizacion.cuotaInscripcion)} en lugar de {moneda(cotizacion.promocionInscripcion.cuotaNormal ?? 50)}
            {cotizacion.promocionInscripcion.medicionGratis ? ' · incluye medición corporal gratis' : ''}</span>
        </div>}
        {cotizacion.promocion && <p>Promoción · <strong>{cotizacion.promocion}</strong></p>}
        {cotizacion.precioEspecial !== undefined && <p>Precio especial del cliente · <strong>{moneda(cotizacion.precioEspecial)}</strong></p>}
        {cotizacion.precioEspecialOmitido !== undefined && <p>Se cobra la promoción; no se combina con su precio especial de {moneda(cotizacion.precioEspecialOmitido)}.</p>}
        {cotizacion.cuotaInscripcion > 0 && <p>{cotizacion.reactivacion ? 'Reinscripción' : 'Inscripción'} · {moneda(cotizacion.cuotaInscripcion)}</p>}
        <p>{cotizacion.metodoPago || 'Efectivo'} · <strong>{moneda(cotizacion.precio)}</strong></p>
        <p>Fecha del pago · {fecha(cotizacion.fechaPago)}</p>
        {cotizacion.vigenciaActualHasta && <p>Vigencia actual hasta el {fecha(cotizacion.vigenciaActualHasta)}</p>}
        <p>{cotizacion.pagoAnticipado ? 'Nueva vigencia' : 'Vigencia'} · {fecha(cotizacion.fechaInicio)} al {fecha(cotizacion.fechaFin)}</p>
      </>}
      <button type="button" className="pi-boton pi-boton-primario" disabled={confirmando || (!pendiente && (!previa || !turno || !datosValidos || !metodo))}
        onClick={cobrar}>{confirmando ? 'Confirmando…' : pendiente ? 'Reintentar cobro' : alta ? 'Inscribir y confirmar pago' : reactivar ? 'Reactivar y confirmar pago' : anticipado ? 'Confirmar pago anticipado' : 'Confirmar renovación y cobrar'}</button>
      {!pendiente && <button type="button" className="pi-boton pi-boton-secundario" onClick={() => setAbierto(false)}>Cancelar</button>}
      </div>
    </div>}
    {error && <p className="pi-error" role="alert">{error}</p>}
  </div>
}
