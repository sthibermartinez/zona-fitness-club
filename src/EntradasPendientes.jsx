import { useEffect, useState } from 'react'
import { Bell, Receipt, UserPlus, ChevronRight } from 'lucide-react'
import './TareasInicio.css'
import { supabase } from './supabase'

export function EntradaSinFicha({ turno }) {
  const [abierto, abrir] = useState(false)
  const [nombre, cambiar] = useState('')
  const [mensaje, avisar] = useState('')
  const [ocupado, guardar] = useState(false)
  async function registrar(e) {
    e.preventDefault()
    if (ocupado) return
    guardar(true)
    try {
      const { error } = await supabase.rpc('anotar_entrada_sin_ficha', { p_turno: turno, p_nombre: nombre.trim() })
      if (error) throw error
      avisar('Asistencia registrada y pendiente de revisión en Administración.')
      cambiar('')
      abrir(false)
    } catch (error) { avisar(error.message || 'No se pudo registrar la asistencia.') }
    finally { guardar(false) }
  }
  return <div className="pi-entrada-pendiente">
    {!abierto ? <button type="button" className="pi-boton pi-boton-primario"
      onClick={() => { abrir(true); avisar('') }}>Registrar cliente sin ficha</button> :
      <form onSubmit={registrar}>
        <input className="pi-buscador" aria-label="Nombre y apellido" placeholder="Nombre y apellido"
          autoFocus required maxLength={120} value={nombre}
          onChange={e => cambiar(e.target.value.replace(/(^|\s)(\p{L})/gu, s => s.toLocaleUpperCase('es')))} />
        <p>Para clientes que ya entrenan aquí. Para cobrar Q15, usa <strong>Agregar visita</strong>.</p>
        <div className="pi-entrada-acciones">
          <button type="submit" className="pi-boton pi-boton-primario" disabled={ocupado || !/\S\s+\S/.test(nombre)}>Registrar asistencia</button>
          <button type="button" className="pi-boton pi-boton-secundario" disabled={ocupado}
            onClick={() => { abrir(false); avisar('') }}>Cancelar</button>
        </div>
      </form>}
    <span role="status">{mensaje}</span>
  </div>
}

export function TareasInicio({ puedeEditarPendiente, avisos, recibos, alCompletar, SelectorFecha, SelectorOpcion }) {
  const [filas, listar] = useState(null)
  const [mensaje, avisar] = useState('')
  const [version, recargar] = useState(0)
  useEffect(() => {
    let vigente = true
    async function cargar() {
      const { data, error } = await supabase.from('entradas_sin_ficha').select('*').is('revisada', null).order('creada')
      if (!vigente) return
      if (error) avisar('No se pudieron consultar las asistencias pendientes.')
      else { listar(data); avisar('') }
    }
    cargar()
    const timer = setInterval(cargar, 30000)
    return () => { vigente = false; clearInterval(timer) }
  }, [version])
  const [edicion, editar] = useState(null)
  const [guardando, guardar] = useState(false)
  const cambiar = (campo, valor) => editar(prev => ({ ...prev, [campo]: valor }))
  const [errorNombre, setErrorNombre] = useState('')
  const [confirmarBaja, pedirBaja] = useState(false)
  async function eliminarPendiente() {
    if (guardando) return
    guardar(true)
    setErrorNombre('')
    try {
      const { error } = await supabase.rpc('eliminar_asistencia_pendiente', { p_id: edicion.id, p_nombre: edicion.anterior })
      if (error) throw error
      listar(actual => actual.filter(f => f.asistencia_id !== edicion.id))
      editar(null)
      recargar(n => n + 1)
    } catch (error) { setErrorNombre(error.message || 'No se pudo eliminar la asistencia.') }
    finally { guardar(false) }
  }
  async function guardarNombre(evento) {
    evento.preventDefault()
    if (guardando) return
    guardar(true)
    setErrorNombre('')
    try {
      const { error } = await supabase.rpc('editar_nombre_asistencia_pendiente', {
        p_id: edicion.id, p_anterior: edicion.anterior, p_nombre: edicion.nombre
      })
      if (error) throw error
      editar(null)
      recargar(n => n + 1)
    } catch (error) { setErrorNombre(error.message || 'No se pudo guardar el nombre.') }
    finally { guardar(false) }
  }
  const [opciones, setOpciones] = useState([])
  async function abrirFicha(f) {
    guardar(true)
    try {
      const { data, error } = await supabase.rpc('opciones_ficha_recepcion')
      if (error) throw error
      setOpciones(data || [])
      editar({id:f.asistencia_id,nombre:f.nombre,telefono:'',tipo:'Mensual',fechaInicio:'',vencimiento:'',existente:''})
    } catch (error) { avisar(error.message || 'No se pudo consultar el directorio de recepción.') }
    finally { guardar(false) }
  }
  async function completar(evento) {
    evento.preventDefault()
    if (guardando) return
    guardar(true)
    try {
      const { data, error } = await supabase.rpc('completar_entrada', {
        p_entrada: edicion.id, p_existente: edicion.existente || null, p_datos: edicion
      })
      if (error) throw error
      const { _directorio_propio, ...cliente } = data
      if (_directorio_propio) alCompletar(cliente)
      editar(null)
      recargar(n => n + 1)
    } catch (error) { avisar(error.message || 'No se pudo guardar la ficha.') }
    finally { guardar(false) }
  }
  return <>
    <section className="content-card" aria-labelledby="tareas-titulo">
    <h3 id="tareas-titulo">Tareas del día</h3>
    <nav className="tareas-enlaces" aria-label="Tareas del día">
      {[[avisos,'Recordatorios','avisos-del-dia',Bell],[recibos,'Recibos por enviar','titulo-recibos-recepcion',Receipt],[filas?.length,'Asistencias sin ficha','sin-ficha',UserPlus]].map(([cantidad,texto,id,Icono]) =>
        <a key={id} href={`#${id}`}>
          <Icono className="tarea-icono" size={18} aria-hidden="true" />
          <span>{texto}</span><strong>{cantidad ?? '…'}</strong>
          <ChevronRight size={16} aria-hidden="true" />
        </a>)}
    </nav>
    </section>
    <section className="content-card recepcion-recibos" aria-labelledby="sin-ficha">
    <h3 id="sin-ficha">Asistencias sin ficha</h3>
    {mensaje && <p role="alert">{mensaje}</p>}
    {filas?.length === 0 && <p>Al día. Todas las asistencias están revisadas.</p>}
    <ul className="recepcion-recibos-lista">{filas?.map(f => <li className="recepcion-recibo entrada-pendiente" key={f.asistencia_id}>
      <div className="recepcion-recibo-cliente"><strong>{f.nombre}</strong><time dateTime={f.creada}>{new Date(f.creada).toLocaleString('es-GT',{timeZone:'America/Guatemala'})} · Turno {f.turno} · {f.instructor}</time></div>
      <div className="entrada-acciones">
        {puedeEditarPendiente && <button type="button" className="cancel-button" disabled={guardando}
          onClick={() => { setErrorNombre(''); pedirBaja(false); editar({id:f.asistencia_id,soloNombre:true,nombre:f.nombre,anterior:f.nombre}) }}>Editar</button>}
      <button className="primary-button" disabled={guardando} onClick={() => abrirFicha(f)}>Completar ficha</button>
      </div>
      {edicion?.id === f.asistencia_id && edicion.soloNombre && <form className="form-grid entrada-formulario" onSubmit={confirmarBaja ? e => e.preventDefault() : guardarNombre}>
        <label>Nombre y apellido<input autoFocus required maxLength={120} value={edicion.nombre}
          onChange={e => cambiar('nombre',e.target.value.replace(/(^|\s)(\p{L})/gu,s => s.toLocaleUpperCase('es')))} /></label>
        {errorNombre && <p role="alert">{errorNombre}</p>}
        {!confirmarBaja && <button className="primary-button" disabled={guardando}>Guardar nombre</button>}
        {confirmarBaja ? <div role="group" aria-label="Confirmar eliminación">
          <p>¿Eliminar la asistencia de {edicion.anterior}? Se quitará del turno y de los pendientes.</p>
          <button type="button" className="promo-delete-expanded" disabled={guardando} onClick={eliminarPendiente}>Sí, eliminar asistencia</button>
        </div> : <button type="button" className="promo-delete-expanded" disabled={guardando} onClick={() => pedirBaja(true)}>Eliminar asistencia</button>}
        <button className="cancel-button" type="button" disabled={guardando} onClick={() => editar(null)}>Cancelar</button>
      </form>}
      {edicion?.id === f.asistencia_id && !edicion.soloNombre && <form onSubmit={completar} className="form-grid entrada-formulario">
        <label>Ficha del directorio<SelectorOpcion value={edicion.existente} onChange={v => cambiar('existente', v)}
          options={[{value:'',label:'Crear ficha con la membresía actual'}, ...opciones.map(c => ({value:String(c.id),label:[c.nombre,c.telefono].filter(Boolean).join(' · ')}))]} /></label>
        {!edicion.existente && <>
          <label>Nombre y apellido<input required value={edicion.nombre} onChange={e => cambiar('nombre',e.target.value)} /></label>
          <label>Teléfono<input required inputMode="tel" pattern="[0-9]{8}" maxLength={8} value={edicion.telefono} onChange={e => cambiar('telefono',e.target.value)} /></label>
          <label>Plan<SelectorOpcion options={['Mensual','Quincenal']} value={edicion.tipo} onChange={v => cambiar('tipo',v)} /></label>
          <label>Inicio de la membresía<SelectorFecha value={edicion.fechaInicio} onChange={v => cambiar('fechaInicio',v)} /></label>
          <label>Vencimiento actual<SelectorFecha value={edicion.vencimiento} onChange={v => cambiar('vencimiento',v)} /></label>
        </>}
        <button className="primary-button" disabled={guardando || (!edicion.existente && (!edicion.fechaInicio || !edicion.vencimiento))}>Guardar ficha y vincular asistencia</button>
        <button type="button" className="cancel-button" disabled={guardando} onClick={() => editar(null)}>Cancelar</button>
      </form>}
    </li>)}</ul>
  </section>
  </>
}
