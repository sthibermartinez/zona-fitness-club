import { Check, Gift, Ruler, Ticket } from 'lucide-react'
import { CUOTA_INSCRIPCION } from './reglasPrecios'

const formatoLargo = new Intl.DateTimeFormat('es-GT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const fechaLarga = fecha => /^\d{4}-\d{2}-\d{2}$/.test(fecha || '') ? formatoLargo.format(new Date(`${fecha}T12:00:00Z`)) : ''

const claseEstado = {
  Activa: 'etiqueta-ok',
  'Próximamente': 'etiqueta-aviso',
  Finalizada: 'etiqueta-neutra',
  Vencida: 'etiqueta-neutra',
  Desactivada: 'etiqueta-neutra'
}

// Tarjeta de una promoción de inscripción (p. ej. Promoción de Enero).
export function TarjetaPromocion({ promocion, estado, detallada = false, compacta = false, metricas = [], acciones = null, aviso = '', detalle = null }) {
  const precio = Number(promocion.precio ?? 0)
  const medicion = promocion.beneficios?.medicionGratis === true
  const descripcion = promocion.descripcion
    || `Inscripción ${precio === 0 ? 'gratis' : `a Q${precio.toFixed(2)}`}${medicion ? ' y medición corporal gratis' : ''} para nuevos inscritos.`
  const vigencia = promocion.fechaInicio && promocion.fechaFin
    ? `Válida del ${fechaLarga(promocion.fechaInicio)} al ${fechaLarga(promocion.fechaFin)}.` : ''

  return <section className={`tarjeta-promocion ${compacta ? 'tarjeta-promocion-compacta' : ''}`} aria-label={promocion.nombre}>
    <div className="tarjeta-promocion-marca" aria-hidden="true"><Ticket size={20} strokeWidth={1.75} /></div>
    <div className="tarjeta-promocion-cuerpo">
      <div className="tarjeta-promocion-titulo">
        <h3>{promocion.nombre}</h3>
        {estado && <span className={`etiqueta-estado ${claseEstado[estado] || 'etiqueta-neutra'}`}>{estado}</span>}
      </div>
      <p className="tarjeta-promocion-texto">{descripcion}</p>
      {vigencia && <p className="tarjeta-promocion-vigencia">{vigencia}</p>}
      {detallada && <ul className="tarjeta-promocion-beneficios">
        <li><Gift size={16} strokeWidth={1.75} aria-hidden="true" />
          <p>Inscripción Q{precio.toFixed(2)} <span>en lugar de Q{CUOTA_INSCRIPCION.toFixed(2)}</span></p></li>
        {medicion && <li><Ruler size={16} strokeWidth={1.75} aria-hidden="true" />
          <p>Medición corporal gratis <span>· {promocion.diasMedicion ?? 60} días para usarla desde la inscripción</span></p></li>}
        <li><Check size={16} strokeWidth={1.75} aria-hidden="true" />
          <p>La mensualidad mantiene su tarifa <span>· no aplica a renovaciones</span></p></li>
      </ul>}
      {metricas.length > 0 && <dl className="tarjeta-promocion-metricas">
        {metricas.map(([etiqueta, valor]) => <div key={etiqueta}><dt>{etiqueta}</dt><dd>{valor}</dd></div>)}
      </dl>}
      {aviso && <p className="campo-error" role="status">{aviso}</p>}
      {detalle}
    </div>
    {acciones && <div className="tarjeta-promocion-acciones">{acciones}</div>}
  </section>
}

export function Notificaciones({ notificaciones }) {
  return <div className="notificaciones" role="status" aria-live="polite">
    {notificaciones.map(item => <div key={item.id} className={`notificacion notificacion-${item.tipo}`} data-estado={item.estado}>
      <span className="notificacion-icono" aria-hidden="true"><Check size={16} strokeWidth={2.25} /></span>
      <span>{item.texto}</span>
    </div>)}
  </div>
}
