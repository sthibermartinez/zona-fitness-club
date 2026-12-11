import { useRef, useState } from 'react'
import { supabase } from './supabase'

export default function PagarVisitaCliente({ cliente, operador, turno, onCobro, esSegundaVisita = false }) {
  const clave = `zfc-visita-cliente:${operador}:${turno}:${cliente.id}`
  const [operacion, setOperacion] = useState(() => sessionStorage.getItem(clave))
  const [confirmando, setConfirmando] = useState(Boolean(operacion))
  const [cobrando, setCobrando] = useState(false)
  const [error, setError] = useState('')
  const ocupado = useRef(false)

  async function cobrar() {
    if (ocupado.current) return
    const referencia = operacion || crypto.randomUUID()
    ocupado.current = true
    setCobrando(true)
    setError('')
    try {
      sessionStorage.setItem(clave, referencia)
      setOperacion(referencia)
      const { error } = await supabase.rpc('cobrar_visita_cliente_vencido', {
        p_operacion: referencia, p_turno_id: turno, p_cliente_id: String(cliente.id)
      })
      if (error) {
        if (error.code === 'P0001' || error.code === '23505') {
          sessionStorage.removeItem(clave)
          setOperacion(null)
          setError(error.code === '23505' ? 'El cliente ya tiene una asistencia registrada en este turno.' : error.message)
        } else {
          setError('No se pudo confirmar el cobro. Reintenta esta misma operación.')
        }
        return
      }
      sessionStorage.removeItem(clave)
      onCobro()
    } catch {
      setError('No se pudo confirmar el cobro. Reintenta esta misma operación.')
    } finally {
      ocupado.current = false
      setCobrando(false)
    }
  }

  return <div className="pi-verificacion pi-recepcion">
    {confirmando ? <>
        <p>Confirma que recibiste Q15.00 en efectivo de <strong>{cliente.nombre}</strong>{esSegundaVisita ? ' por una entrada adicional.' : '.'}</p>
      <div className="caja-acciones-visita">
        <button type="button" className="pi-boton pi-boton-primario" disabled={cobrando} onClick={cobrar}>
          {cobrando ? 'Registrando…' : operacion ? 'Reintentar confirmación' : 'Confirmar pago y asistencia'}
        </button>
        {!operacion && <button type="button" className="pi-boton pi-boton-secundario" onClick={() => {
          setConfirmando(false)
          setError('')
        }}>Cancelar</button>}
      </div>
    </> : <button type="button" className="pi-boton pi-boton-primario" onClick={() => setConfirmando(true)}>
      Pagar visita · Q15
    </button>}
    {error && <p className="pi-error" role="alert">{error}</p>}
  </div>
}
