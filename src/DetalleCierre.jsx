import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, CircleCheck, CircleMinus, CirclePlus } from 'lucide-react'
import { DENOMINACIONES, TIPOS_MOVIMIENTO, claveCorte, llamar, moneda, momento, nombreCorte, periodoTexto, resultado } from './montosCierre'

const ICONOS = { ok: CircleCheck, aviso: CirclePlus, error: CircleMinus }
const SITUACIONES = {
  corregido: 'Corregido después',
  antes_reapertura: 'Antes de la reapertura',
  anterior: 'Cierre anterior del mismo corte',
}

export function ResultadoGrande({ diferencia, contado, esperado, enfocar }) {
  const { tono, texto } = resultado(diferencia)
  const Icono = ICONOS[tono]
  const caja = useRef(null)
  useEffect(() => { if (enfocar) caja.current?.focus() }, [enfocar])
  return (
    <div ref={caja} className={`ce-resultado ce-${tono}`} tabIndex={-1} role="group" aria-label="Resultado del conteo">
      <Icono size={34} aria-hidden="true" />
      <div>
        <strong>{texto}</strong>
        <p><span className="ce-junto">Contado {moneda(contado)}</span> <span className="ce-junto">Esperado {moneda(esperado)}</span></p>
      </div>
    </div>
  )
}

export const EtiquetaResultado = ({ diferencia }) => {
  const { tono, pasado } = resultado(diferencia)
  return <span className={`ce-etiqueta ce-${tono}`}>{pasado}</span>
}

export const EtiquetaSituacion = ({ situacion }) => SITUACIONES[situacion]
  ? <span className="etiqueta-estado etiqueta-neutra">{SITUACIONES[situacion]}</span> : null

const Fila = ({ nombre, nota, valor, clase }) => (
  <div className={clase}><dt>{nombre}{nota && <small>{nota}</small>}</dt><dd>{valor}</dd></div>
)

export function Desglose({ datos, contado, sencillo, diferencia }) {
  const lista = datos.movimientos || []
  return (
    <div className="ce-desglose">
      <section>
        <h5>Cómo se calculó</h5>
        <dl className="ce-cuenta">
          <Fila nombre="Ventas en efectivo" valor={moneda(datos.ventas_efectivo)} />
          <Fila nombre="Membresías cobradas en recepción" valor={moneda(datos.membresias_efectivo)} />
          {lista.map(m => (
            <Fila key={m.id} nombre={TIPOS_MOVIMIENTO[m.tipo]} nota={m.motivo}
              valor={`${m.direccion === 'entrada' ? '+' : '−'} ${moneda(m.monto)}`} />
          ))}
          {!lista.length && <Fila nombre="Otras entradas y salidas" valor="Ninguna" />}
          <Fila clase="ce-total" nombre="Efectivo esperado" valor={moneda(datos.esperado)} />
          <Fila nombre="Efectivo contado" valor={moneda(contado)} />
          <Fila clase="ce-total" nombre="Diferencia" valor={`${Number(diferencia) > 0 ? '+ ' : ''}${moneda(diferencia)}`} />
        </dl>
      </section>
      <section>
        <h5>Aparte, no cuenta como efectivo del corte</h5>
        <dl className="ce-cuenta">
          <Fila nombre="Sencillo inicial" valor={sencillo == null ? 'No se anotó' : moneda(sencillo)} />
          {Object.entries(datos.otros_metodos || {}).map(([metodo, monto]) => (
            <Fila key={metodo} nombre={metodo === 'Depósito' ? 'Ventas pagadas con depósito' : `Ventas con ${metodo.toLowerCase()}`} valor={moneda(monto)} />
          ))}
          {Number(datos.anuladas) > 0 && (
            <Fila nombre={`Ventas anuladas (${datos.anuladas})`} nota="No suman" valor={moneda(datos.total_anulado)} />
          )}
        </dl>
      </section>
    </div>
  )
}

export function ListaConteos({ conteos, titulo = 'Conteos guardados' }) {
  if (!conteos?.length) return null
  return (
    <section className="ce-conteos">
      <h5>{titulo}</h5>
      <ol>
        {conteos.map((c, i) => (
          <li key={`${c.numero}-${c.contado_en}-${i}`}>
            <div><strong>{c.numero === 1 ? 'Primer conteo' : `Conteo ${c.numero}`}</strong><b>{moneda(c.contado)}</b></div>
            <small>{c.autor || 'Sin nombre'} · {momento(c.contado_en)}</small>
            {c.motivo && <p>Motivo: {c.motivo}</p>}
            {c.denominaciones && (
              <small>{DENOMINACIONES.filter(([valor]) => c.denominaciones[valor] > 0)
                .map(([valor]) => `${c.denominaciones[valor]} × Q ${valor}`).join(', ') || 'Sin billetes ni monedas'}</small>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}

export function FichaCierre({ cierre, enfocar, alAbrir }) {
  const anterior = cierre.formula === 1
  const cuadra = Number(cierre.diferencia) === 0
  return (
    <div className="ce-ficha">
      <ResultadoGrande diferencia={cierre.diferencia} contado={cierre.contado} esperado={cierre.esperado} enfocar={enfocar} />
      <p className="ce-autoria">
        <span>Cerrado por <strong>{cierre.cerrado_por || 'Sin nombre'}</strong></span> <span className="ce-junto">{momento(cierre.registrado_en)}</span> <EtiquetaSituacion situacion={cierre.situacion} />
      </p>
      {!cuadra && (
        <div className="ce-explicacion">
          <h5>Explicación de la diferencia</h5>
          <p>{cierre.explicacion || 'Sin explicación registrada'}</p>
        </div>
      )}
      {cierre.motivo_correccion && (
        <div className="ce-explicacion"><h5>Motivo de la corrección</h5><p>{cierre.motivo_correccion}</p></div>
      )}
      {anterior ? (
        <div className="ce-desglose">
          <section>
            <h5>Cómo se calculó</h5>
            <dl className="ce-cuenta">
              <Fila nombre="Ventas en efectivo" valor={moneda(cierre.efectivo_ventas)} />
              <Fila nombre="Sencillo inicial" valor={moneda(cierre.sencillo)} />
              <Fila nombre="Otros movimientos netos" valor={moneda(cierre.otros_movimientos)} />
              <Fila clase="ce-total" nombre="Efectivo esperado" valor={moneda(cierre.esperado)} />
              <Fila nombre="Efectivo contado" valor={moneda(cierre.contado)} />
            </dl>
            <p className="ce-nota">Este cierre se hizo con la fórmula anterior, que sumaba el sencillo. Sus cifras no cambiaron.</p>
          </section>
        </div>
      ) : (
        <Desglose datos={cierre.desglose} contado={cierre.contado} sencillo={cierre.sencillo_inicial} diferencia={cierre.diferencia} />
      )}
      <ListaConteos conteos={cierre.lista_conteos} />
      <ListaConteos conteos={cierre.conteos_descartados} titulo="Conteos sin confirmar, antes de reabrir" />
      {cierre.otros_cierres?.length > 0 && (
        <section className="ce-conteos">
          <h5>Otros cierres de este corte</h5>
          <ul>
            {cierre.otros_cierres.map(o => (
              <li key={o.id}>
                <div><EtiquetaResultado diferencia={o.diferencia} />
                  {alAbrir && <button type="button" className="ce-enlace" onClick={() => alAbrir(o.id)}>Ver cierre</button>}</div>
                <small>{o.cerrado_por || 'Sin nombre'} · {momento(o.registrado_en)} <EtiquetaSituacion situacion={o.situacion} /></small>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

export default function DetalleCierre({ id, alVolver, alAbrir, alCorregir, extra }) {
  const [cierre, setCierre] = useState(null)
  const [error, setError] = useState('')
  const [vuelta, setVuelta] = useState(0)
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const operacion = useRef(null)
  const enCurso = useRef(false)
  const titulo = useRef(null)

  useEffect(() => {
    let activa = true
    llamar('cierre_efectivo_detalle', { p_cierre: id })
      .then(datos => { if (activa) { setCierre(datos); setError(''); titulo.current?.focus() } })
      .catch(fallo => { if (activa) setError(fallo.message) })
    return () => { activa = false }
  }, [id, vuelta])

  async function corregir(evento) {
    evento.preventDefault()
    if (enCurso.current) return
    const texto = motivo.trim()
    if (texto.length < 3) { setError('Escribe el motivo de la corrección, de 3 a 300 caracteres.'); return }
    enCurso.current = true
    setOcupado(true)
    setError('')
    if (operacion.current?.texto !== texto) operacion.current = { texto, id: crypto.randomUUID() }
    try {
      await llamar('cierre_efectivo_corregir', { p_operacion: operacion.current.id, p_cierre: id, p_motivo: texto })
      alCorregir(claveCorte({ fecha: cierre.corte_fecha, tipo: cierre.corte_tipo }))
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      enCurso.current = false
      setOcupado(false)
    }
  }

  return (
    <div>
      <button type="button" className="ce-enlace ce-volver" onClick={alVolver}><ArrowLeft size={16} aria-hidden="true" /> Volver al historial</button>
      {!cierre && !error && <p role="status">Cargando cierre…</p>}
      {cierre && (
        <>
          <h4 ref={titulo} tabIndex={-1}>{nombreCorte({ ...cierre, fecha: cierre.corte_fecha || cierre.fecha })}</h4>
          {cierre.periodo_desde && <p className="ce-nota">{periodoTexto(cierre.periodo_desde, cierre.periodo_hasta)}</p>}
          <FichaCierre cierre={cierre} alAbrir={alAbrir} />
          {extra?.(cierre)}
          {cierre.situacion === 'vigente' && cierre.corte_tipo && !corrigiendo && (
            <div className="form-buttons">
              <button type="button" className="cancel-button" onClick={() => setCorrigiendo(true)}>Corregir este cierre</button>
            </div>
          )}
          {corrigiendo && (
            <form className="ce-bloque" onSubmit={corregir}>
              <h5>Corregir este cierre</h5>
              <p className="ce-nota">Este cierre queda guardado como está. Se contará de nuevo y se creará otro registro enlazado a este.</p>
              <label className="ce-campo">Motivo de la corrección
                <textarea rows={2} maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} />
              </label>
              <div className="form-buttons">
                <button type="button" className="cancel-button" disabled={ocupado} onClick={() => { setCorrigiendo(false); setError('') }}>Cancelar</button>
                <button type="submit" className="primary-button" disabled={ocupado}>{ocupado ? 'Abriendo…' : 'Contar de nuevo'}</button>
              </div>
            </form>
          )}
        </>
      )}
      {error && <p className="ce-error" role="alert">{error}{!cierre && <button type="button" className="ce-enlace" onClick={() => { setError(''); setVuelta(v => v + 1) }}>Reintentar</button>}</p>}
    </div>
  )
}
