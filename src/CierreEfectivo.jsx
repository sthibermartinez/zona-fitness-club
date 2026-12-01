import { useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

const moneda = monto => `Q${Number(monto).toFixed(2)}`
const fechaLocal = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

export default function CierreEfectivo({ SelectorFecha }) {
  const [fecha, setFecha] = useState(fechaLocal)
  const [turnos, setTurnos] = useState([])
  const [turno, setTurno] = useState('')
  const [detalle, setDetalle] = useState(null)
  const [sencillo, setSencillo] = useState('')
  const [otros, setOtros] = useState('0')
  const [contado, setContado] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const operacion = useRef(null)

  useEffect(() => {
    let activa = true
    supabase.from('turnos').select('id,numero').eq('estado','cerrado').eq('fecha',fecha).order('numero')
      .then(({data,error}) => {
        if (!activa) return
        setTurnos(data || [])
        if (error) setMensaje('No se pudieron consultar los turnos cerrados.')
      })
    return () => { activa = false }
  }, [fecha])

  useEffect(() => {
    if (!turno) return
    let activa = true
    Promise.all([
      supabase.rpc('efectivo_ventas_turno',{p_turno: turno}),
      supabase.from('cierres_efectivo').select('esperado,contado,diferencia').eq('turno_id',turno)
        .order('registrado_en',{ascending:false}).limit(1).maybeSingle()
    ]).then(([ventas, cierre]) => {
      if (!activa) return
      if (ventas.error || cierre.error) setMensaje('No se pudo cargar el efectivo del turno.')
      else setDetalle({ efectivo: Number(ventas.data), anterior: cierre.data })
    })
    return () => { activa = false }
  }, [turno])

  function elegir(valor) {
    setTurno(valor)
    setDetalle(null)
    setMensaje('')
    setSencillo('')
    setOtros('0')
    setContado('')
  }

  async function guardar(evento) {
    evento.preventDefault()
    if (ocupado || !detalle) return
    setOcupado(true)
    setMensaje('')
    const datos = { p_turno: turno, p_sencillo: Number(sencillo), p_otros: Number(otros), p_contado: Number(contado) }
    const firma = JSON.stringify(datos)
    if (operacion.current?.firma !== firma) operacion.current = { firma, id: crypto.randomUUID() }
    try {
      const { data, error } = await supabase.rpc('registrar_cierre_efectivo', { ...datos, p_operacion: operacion.current.id })
      if (error) throw error
      setDetalle({ efectivo: Number(data.efectivo_ventas), anterior: data })
      setMensaje('Cierre de efectivo guardado.')
    } catch (error) {
      setMensaje(error.code === 'P0001' ? error.message : 'No se pudo confirmar el cierre. Reintenta con los mismos montos.')
    } finally {
      setOcupado(false)
    }
  }

  const esperado = detalle ? Number(sencillo) + Number(otros) + detalle.efectivo : 0
  return <details className="content-card form-card">
    <summary><strong>Cierre de efectivo por turno</strong></summary>
    <p>Selecciona un turno que ya cerraste en Asistencia.</p>
    <div className="form-grid">
      <div><span>Fecha</span>
        <SelectorFecha value={fecha} disabled={ocupado} etiqueta="Fecha del cierre"
          onChange={nuevaFecha => {
            setFecha(nuevaFecha)
            setTurnos([])
            elegir('')
          }} />
      </div>
      <label>Turno cerrado<select value={turno} disabled={ocupado} onChange={e => elegir(e.target.value)}>
        <option value="">Selecciona un turno</option>
        {turnos.map(item => <option value={item.id} key={item.id}>Turno {item.numero}</option>)}
      </select></label>
    </div>
    {detalle && <form onSubmit={guardar}>
      <p>Efectivo de ventas registradas en Caja · <strong>{moneda(detalle.efectivo)}</strong></p>
      <p>Incluye las membresías cobradas en efectivo y los retiros que hiciste fuera de Caja en otros movimientos.</p>
      <div className="form-grid">
        <label>Sencillo inicial<input type="number" min="0" step=".01" required disabled={ocupado} value={sencillo} onChange={e => setSencillo(e.target.value)} /></label>
        <label>Otros movimientos netos<input type="number" step=".01" required disabled={ocupado} value={otros} onChange={e => setOtros(e.target.value)} /></label>
        <label>Efectivo contado<input type="number" min="0" step=".01" required disabled={ocupado} value={contado} onChange={e => setContado(e.target.value)} /></label>
      </div>
      <p>Esperado <strong>{moneda(esperado)}</strong> · Diferencia <strong>{contado === '' ? '—' : moneda(Number(contado) - esperado)}</strong></p>
      {detalle.anterior && <p>Último cierre guardado · Esperado {moneda(detalle.anterior.esperado)} · Contado {moneda(detalle.anterior.contado)} · Diferencia {moneda(detalle.anterior.diferencia)}</p>}
      <div className="form-buttons"><button className="primary-button" disabled={ocupado}>Guardar cierre de efectivo</button></div>
    </form>}
    {mensaje && <p role="status">{mensaje}</p>}
  </details>
}
