import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Plus, ShoppingBag } from 'lucide-react'
import { metodosDePago } from './CajaTurno'
import { supabase } from './supabase'
import './Felynx.css'

const dineroFelynx = valor => `Q${Number(valor || 0).toFixed(2)}`

export default function FelynxInstructor({ turnoId, SelectorOpcion }) {
  const [productos, setProductos] = useState([])
  const [ventas, setVentas] = useState([])
  const [selecciones, setSelecciones] = useState({})
  const [metodo, setMetodo] = useState('')
  const [cargando, setCargando] = useState(true)
  const [procesando, setProcesando] = useState(false)
  const [mensaje, setMensaje] = useState('')
  const [error, setError] = useState('')
  const referencia = useRef(null)

  const cargar = useCallback(async (silencioso = false) => {
    if(!silencioso)setCargando(true)
    const [catalogo, historial] = await Promise.all([
      supabase.rpc('felynx_catalogo_instructor'),
      supabase.rpc('felynx_ventas_instructor')
    ])
    if (catalogo.error) setError('No se pudo cargar el catálogo de accesorios.')
    else { setProductos(catalogo.data || []); setError('') }
    if (!historial.error) setVentas(historial.data || [])
    setCargando(false)
  }, [])
  useEffect(() => {
    cargar()
    const timer=window.setInterval(()=>cargar(true),60000)
    return ()=>window.clearInterval(timer)
  }, [cargar])

  const varianteElegida = producto => producto.variantes.find(v => v.id === selecciones[`v:${producto.id}`])
    || producto.variantes.find(v => v.disponible) || producto.variantes[0]
  const variantesSeleccionadas = Object.entries(selecciones).map(([variante_id, cantidad]) => ({ variante_id, cantidad: Number(cantidad) })).filter(x => x.cantidad > 0)
  const total = variantesSeleccionadas.reduce((suma, linea) => {
    const variante = productos.flatMap(p => p.variantes || []).find(v => v.id === linea.variante_id)
    return suma + Number(variante?.precio || 0) * linea.cantidad
  }, 0)

  async function registrar(evento) {
    evento.preventDefault()
    if (procesando) return
    if (!turnoId) { setError('Abre un turno antes de registrar una venta de accesorios.'); return }
    if (!metodo || !variantesSeleccionadas.length) { setError('Selecciona productos y método de pago.'); return }
    const operacion = referencia.current || (referencia.current = crypto.randomUUID())
    setProcesando(true); setError(''); setMensaje('')
    const { data, error: rpcError } = await supabase.rpc('felynx_registrar_venta', {
      p_operacion: operacion, p_turno: turnoId, p_metodo: metodo, p_items: variantesSeleccionadas
    })
    if (rpcError) setError(rpcError.message || 'No se pudo registrar la venta.')
    else {
      setMensaje(`Venta de accesorios registrada · ${dineroFelynx(data?.total || total)}. No se sumó a la caja del gimnasio.`)
      referencia.current = null; setSelecciones({}); setMetodo(''); await cargar()
    }
    setProcesando(false)
  }

  return <section className="pi-tarjeta fx-instructor">
    <div className="fx-instructor-heading"><div><p className="pi-etiqueta">CATÁLOGO COMERCIAL</p><h2>Accesorios fitness</h2><p>Las ventas de accesorios se registran aparte de los ingresos de Zona Fitness Club.</p></div><button type="button" className="pi-boton pi-boton-secundario" onClick={cargar}>Actualizar</button></div>
    {error && <p className="pi-error" role="alert">{error}</p>}{mensaje && <p className="fx-instructor-success" role="status"><Check size={16}/>{mensaje}</p>}
    {cargando ? <p>Cargando catálogo…</p> : productos.length===0 ? <p>No hay accesorios disponibles por el momento.</p> : <form onSubmit={registrar}>
      <div className="fx-instructor-grid">{productos.map(producto=><article className="fx-instructor-product" key={producto.id}><div className="fx-instructor-img">{producto.imagenes?.[0]?<img src={producto.imagenes[0]} alt={producto.nombre}/>:<ShoppingBag size={25}/>}</div><div className="fx-instructor-product-text"><strong>{producto.nombre}</strong><small>{producto.descripcion}</small>{producto.variantes.length>1&&<div className="fx-instructor-variante"><span>Variante</span><SelectorOpcion
          value={varianteElegida(producto)?.id||''}
          onChange={id=>setSelecciones(actual=>{const nuevas={...actual};producto.variantes.forEach(v=>delete nuevas[v.id]);nuevas[`v:${producto.id}`]=id;return nuevas})}
          options={producto.variantes.map(v=>({value:v.id,label:`${[v.talla&&`Talla ${v.talla}`,v.color].filter(Boolean).join(' · ')||'Opción única'} · ${v.disponible?`${v.disponible} disponibles`:'Agotada'}`}))} /></div>}
        {[varianteElegida(producto)].filter(Boolean).map(v=><div className="fx-instructor-option" key={v.id}><span>{v.disponible} disponibles · <b>{dineroFelynx(v.precio)}</b></span><label>Cantidad<input type="number" min="0" max={v.disponible} step="1" value={selecciones[v.id]||0} disabled={!v.disponible} onChange={e=>setSelecciones({...selecciones,[v.id]:Math.min(Number(e.target.value),v.disponible)})}/></label></div>)}</div></article>)}</div>
      <div className="fx-instructor-checkout"><div className="caja-metodo-campo caja-selector pi-recepcion-selector fx-instructor-metodo"><span>Método de pago</span><SelectorOpcion
        value={metodo} onChange={setMetodo}
        options={[{ value: '', label: 'Seleccionar método de pago' }, ...metodosDePago]} /></div><div><span>Total de accesorios</span><b>{dineroFelynx(total)}</b></div><button className="pi-boton pi-boton-primario" disabled={procesando||!turnoId}>{procesando?'Registrando venta…':<><Plus size={16}/> Confirmar venta</>}</button>{!turnoId&&<small>Necesitas un turno abierto para registrar la venta.</small>}</div>
    </form>}
    <div className="fx-instructor-history"><h3>Mis ventas recientes</h3>{ventas.length===0?<p>No hay ventas recientes.</p>:ventas.map(v=><article key={v.id}><div><strong>{new Date(v.fecha).toLocaleString('es-GT',{timeZone:'America/Guatemala'})}</strong><small>{v.productos?.map(p=>`${p.cantidad} × ${p.nombre}${p.talla?` · ${p.talla}`:''}${p.color?` · ${p.color}`:''}`).join(' · ')}</small></div><span>{v.metodo_pago}</span><b>{dineroFelynx(v.total)}</b></article>)}</div>
    <small className="fx-instructor-privacy">Los costos, proveedores y ganancias solo están disponibles para la propietaria.</small>
  </section>
}
