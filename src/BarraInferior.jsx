// Navegación inferior para celulares y tabletas (menos de 992 px, el punto "lg" de Bootstrap).
// En computadoras sigue la barra lateral. Se usa en el panel administrativo y en el de instructores.
import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'
import './BarraInferior.css'

export function BarraInferior({ etiqueta, items }) {
  return (
    <nav className="barra-inferior d-flex d-lg-none" aria-label={etiqueta}>
      {items.map(({ clave, etiqueta: texto, titulo, Icono, activo, alPulsar, abreHoja, hojaAbierta }) => (
        <button
          key={clave}
          type="button"
          className={`barra-inferior-boton flex-fill${activo ? ' activo' : ''}`}
          aria-current={activo && !abreHoja ? 'page' : undefined}
          aria-haspopup={abreHoja ? 'dialog' : undefined}
          aria-expanded={abreHoja ? Boolean(hojaAbierta) : undefined}
          aria-label={titulo && titulo !== texto ? titulo : undefined}
          onClick={alPulsar}
        >
          <span className="barra-inferior-icono" aria-hidden="true"><Icono size={21} strokeWidth={activo ? 2.3 : 2} /></span>
          <span className="barra-inferior-texto">{texto}</span>
        </button>
      ))}
    </nav>
  )
}

// Hoja que sube desde abajo con el resto de las secciones ("Más").
export function HojaOpciones({ abierta, titulo, descripcion, opciones, alElegir, alCerrar }) {
  const idTitulo = useId()
  const panel = useRef(null)
  const origen = useRef(null)

  useEffect(() => {
    if (!abierta) return
    origen.current = document.activeElement
    panel.current?.querySelector('[data-activa="true"], button')?.focus({ preventScroll: true })
    const alTeclear = evento => {
      if (evento.key === 'Escape') alCerrar()
      if (evento.key !== 'Tab' || !panel.current) return
      const enfocables = [...panel.current.querySelectorAll('button')]
      const primero = enfocables[0], ultimo = enfocables[enfocables.length - 1]
      if (evento.shiftKey && document.activeElement === primero) { evento.preventDefault(); ultimo.focus() }
      else if (!evento.shiftKey && document.activeElement === ultimo) { evento.preventDefault(); primero.focus() }
    }
    document.addEventListener('keydown', alTeclear)
    const desplazamiento = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', alTeclear)
      document.body.style.overflow = desplazamiento
      origen.current?.focus?.({ preventScroll: true })
    }
  }, [abierta, alCerrar])

  if (!abierta) return null
  return (
    <div className="hoja-opciones-fondo d-lg-none" onClick={alCerrar}>
      <div ref={panel} className="hoja-opciones" role="dialog" aria-modal="true" aria-labelledby={idTitulo} onClick={evento => evento.stopPropagation()}>
        <span className="hoja-opciones-asa" aria-hidden="true" />
        <div className="d-flex align-items-start justify-content-between gap-3 mb-3">
          <div>
            <h2 id={idTitulo} className="hoja-opciones-titulo">{titulo}</h2>
            {descripcion && <p className="hoja-opciones-descripcion">{descripcion}</p>}
          </div>
          <button type="button" className="hoja-opciones-cerrar" onClick={alCerrar} aria-label="Cerrar"><X size={20} /></button>
        </div>
        <div className="row row-cols-3 row-cols-sm-4 g-2">
          {opciones.map(({ clave, etiqueta, Icono, activo }) => (
            <div key={clave} className="col">
              <button type="button" data-activa={activo ? 'true' : undefined}
                className={`hoja-opciones-boton w-100${activo ? ' activo' : ''}`}
                aria-current={activo ? 'page' : undefined}
                onClick={() => alElegir(clave)}>
                <Icono size={22} strokeWidth={2} aria-hidden="true" />
                <span>{etiqueta}</span>
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
