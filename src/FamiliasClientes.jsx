import { useState } from 'react'
import { ChevronDown, HelpCircle, Plus, Search, Trash2, Users } from 'lucide-react'
import { supabase } from './supabase'
import './FamiliasClientes.css'

const nuevaFamilia = { responsable: '', telefono: '', integrantes: [] }
const normalizarBusqueda = texto => texto.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()

export default function FamiliasClientes({ clientes, familias, error: errorCarga, alGuardar, alSolicitarEliminar }) {
  const [original, setOriginal] = useState(null)
  const [formulario, setFormulario] = useState(null)
  const [busqueda, setBusqueda] = useState('')
  const [error, setError] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [guardando, setGuardando] = useState(false)

  const clientePorId = new Map(clientes.map(cliente => [String(cliente.id), cliente]))
  const otrosIntegrantes = new Set(familias.filter(familia => familia.id !== original?.id).flatMap(familia => familia.integrantes))
  const consulta = normalizarBusqueda(busqueda)
  const candidatos = formulario ? clientes.filter(cliente => !otrosIntegrantes.has(String(cliente.id))
    && normalizarBusqueda(`${cliente.nombre} ${cliente.telefono || ''}`).includes(consulta)) : []

  function abrir(familia) {
    setOriginal(familia)
    setFormulario(familia ? { ...familia, integrantes: familia.integrantes.filter(id => clientePorId.has(id)) } : nuevaFamilia)
    setBusqueda('')
    setError('')
    setMensaje('')
  }

  function seleccionar(id) {
    setFormulario(actual => ({
      ...actual,
      integrantes: actual.integrantes.includes(id)
        ? actual.integrantes.filter(integrante => integrante !== id) : [...actual.integrantes, id]
    }))
  }

  async function guardar(evento) {
    evento.preventDefault()
    if (guardando) return
    setError('')
    setGuardando(true)

    const { data, error } = await supabase.rpc('guardar_familia_cliente', {
      p_id: original?.id ?? null,
      p_responsable: formulario.responsable,
      p_telefono: formulario.telefono,
      p_integrantes: formulario.integrantes,
      p_integrantes_anteriores: original?.integrantes ?? null,
      p_responsable_anterior: original?.responsable ?? null,
      p_telefono_anterior: original?.telefono ?? null
    })
    setGuardando(false)
    if (error) {
      setError(error.message || 'No se pudo guardar la familia.')
      return
    }
    alGuardar(data)
    setFormulario(null)
    setMensaje('Familia guardada.')
  }

  return (
    <section className="content-card familias-clientes" aria-labelledby="familias-clientes-titulo">
      <div className="section-actions">
        <h3 id="familias-clientes-titulo"><Users size={19} aria-hidden="true" /> Familias</h3>
        <button type="button" className="primary-button" disabled={Boolean(formulario) || Boolean(errorCarga)}
          onClick={() => abrir(null)}><Plus size={16} aria-hidden="true" /> Vincular familia</button>
      </div>

      <details className="familias-tutorial">
        <summary>
          <HelpCircle size={17} aria-hidden="true" /> <span>Cómo usar Familias</span>
          <ChevronDown size={16} className="familias-tutorial-flecha" aria-hidden="true" />
        </summary>
        <ol>
          <li>Pulsa <strong>Vincular familia</strong> y escribe el nombre del adulto responsable y su número de WhatsApp.</li>
          <li>Busca y marca las fichas de los familiares, una por una. Pulsa <strong>Guardar familia</strong>. Cada persona conserva sus pagos, promoción, vencimiento y asistencias.</li>
          <li>En recepción, escribe el teléfono familiar en <strong>Registrar asistencia</strong> y elige a la persona por su nombre.</li>
          <li>Para añadir a alguien que ya tiene ficha o cambiar el WhatsApp, pulsa <strong>Editar familia</strong>. Para un cliente nuevo, elige <strong>Vincular a una familia existente</strong> en <strong>Agregar cliente</strong> o durante la inscripción en recepción.</li>
          <li>Para quitar el grupo, pulsa <strong>Eliminar familia</strong>. Cada integrante conserva su ficha y vuelve a usar su número personal, si tiene uno.</li>
          <li>Al abrir un recibo o recordatorio de un integrante, revisa el contacto familiar antes de enviarlo por WhatsApp.</li>
        </ol>
      </details>

      {errorCarga && <p role="alert">{errorCarga}</p>}
      {mensaje && <p role="status">{mensaje}</p>}

      {formulario && <form className="familias-form" onSubmit={guardar}>
        <fieldset disabled={guardando}>
          <legend>{original ? 'Editar familia' : 'Vincular familia'}</legend>
          <div className="familias-campos">
            <div className="form-grid familias-datos">
              <label>Nombre del responsable
                <input required minLength={2} maxLength={120} value={formulario.responsable} onChange={e => {
                  setFormulario(actual => ({ ...actual, responsable: e.target.value }))
                }} />
              </label>
              <label>Teléfono familiar
                <input type="tel" required pattern="[0-9]{8}" inputMode="numeric" maxLength={8} value={formulario.telefono} onChange={e => {
                  setFormulario(actual => ({ ...actual, telefono: e.target.value.replace(/\D/g, '') }))
                }} />
              </label>
            </div>

            <div className="form-grid familias-busqueda">
              <label>Buscar fichas para vincular
                <span>
                  <Search size={16} aria-hidden="true" />
                  <input type="search" placeholder="Nombre o teléfono" value={busqueda} onChange={e => setBusqueda(e.target.value)} />
                </span>
              </label>
            </div>
            <p aria-live="polite">{formulario.integrantes.length} {formulario.integrantes.length === 1 ? 'ficha seleccionada' : 'fichas seleccionadas'}</p>
            <div className="familias-integrantes" role="group" aria-label="Fichas de clientes">
              {candidatos.map(cliente => {
                const id = String(cliente.id)
                return <label key={id}>
                  <input type="checkbox" checked={formulario.integrantes.includes(id)} onChange={() => seleccionar(id)} />
                  <span>{cliente.nombre}{cliente.telefono && <small> {cliente.telefono}</small>}</span>
                </label>
              })}
              {!candidatos.length && <p>No hay fichas disponibles para esta búsqueda.</p>}
            </div>
            {error && <p role="alert">{error}</p>}
            <div className="familias-acciones">
              <button type="button" className="cancel-button" onClick={() => setFormulario(null)}>Cancelar</button>
              <button className="primary-button" disabled={!original && !formulario.integrantes.length}>
                {guardando ? 'Guardando…' : 'Guardar familia'}
              </button>
            </div>
          </div>
        </fieldset>
      </form>}

      {!formulario && !errorCarga && (familias.length ? (
        <ul className="familias-lista">
          {familias.map(familia => <li key={familia.id}>
            <div>
              <strong>{familia.responsable}</strong>
              <span>{familia.telefono}</span>
              <small>{familia.integrantes.map(id => clientePorId.get(id)?.nombre).filter(Boolean).join(', ') || 'Sin integrantes'}</small>
            </div>
            <div className="familias-lista-acciones">
              <button type="button" className="cancel-button"
                aria-label={`Editar familia de ${familia.responsable}`} onClick={() => abrir(familia)}>Editar familia</button>
              <button type="button" className="promo-delete-expanded"
                aria-label={`Eliminar familia de ${familia.responsable}`} onClick={() => alSolicitarEliminar(familia)}>
                <Trash2 size={16} aria-hidden="true" /> Eliminar familia
              </button>
            </div>
          </li>)}
        </ul>
      ) : <p>Todavía no hay familias vinculadas.</p>)}
    </section>
  )
}
