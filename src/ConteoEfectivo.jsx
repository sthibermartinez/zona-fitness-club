import { useEffect, useRef, useState } from 'react'
import { DENOMINACIONES, TIPOS_MOVIMIENTO, centavos, claveCorte, corteDeClave, faltaParaLas15, llamar, moneda, momento, montoTexto, nombreCorte, pendientesDesdeCorte, periodoTexto } from './montosCierre'
import { Desglose, FichaCierre, ListaConteos, ResultadoGrande } from './DetalleCierre'

const CAMBIO = 'Los movimientos del corte cambiaron mientras revisabas. Revisa el resumen actualizado y confírmalo de nuevo.'

function FormularioConteo({ conMotivo, alRegistrar, ocupado, textoBoton, children }) {
  const [porBilletes, setPorBilletes] = useState(false)
  const [total, setTotal] = useState('')
  const [cantidades, setCantidades] = useState({})
  const [sencillo, setSencillo] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')

  const escritas = DENOMINACIONES.filter(([valor]) => (cantidades[valor] ?? '').trim() !== '')
  const validas = escritas.every(([valor]) => /^\d{1,5}$/.test(cantidades[valor].trim()))
  const suma = validas ? escritas.reduce((acumulado, [valor, unidad]) => acumulado + Number(cantidades[valor]) * unidad, 0) : null

  function registrar(evento) {
    evento.preventDefault()
    const datos = { p_contado: null, p_denominaciones: null, p_sencillo: null, p_motivo: null }
    if (porBilletes) {
      if (!escritas.length) return setError('Escribe cuántos billetes y monedas hay. Si no hay dinero, escribe 0.')
      if (!validas) return setError('Las cantidades de billetes y monedas deben ser números enteros, sin decimales.')
      datos.p_denominaciones = Object.fromEntries(escritas.map(([valor]) => [valor, Number(cantidades[valor])]))
    } else {
      if (!total.trim()) return setError('Escribe el efectivo contado. Si no hay dinero, escribe 0.')
      const monto = centavos(total)
      if (monto == null) return setError('El efectivo contado debe ser un monto de cero o más, con un máximo de dos decimales.')
      datos.p_contado = montoTexto(monto)
    }
    if (sencillo.trim()) {
      const monto = centavos(sencillo)
      if (monto == null) return setError('El sencillo debe ser un monto de cero o más, con un máximo de dos decimales.')
      datos.p_sencillo = montoTexto(monto)
    }
    if (conMotivo) {
      datos.p_motivo = motivo.trim()
      if (datos.p_motivo.length < 3) return setError('Escribe por qué vuelves a contar, de 3 a 300 caracteres.')
    }
    setError('')
    alRegistrar(datos)
  }

  return (
    <form className="ce-bloque" onSubmit={registrar} noValidate>
      <p className="ce-indicacion">Cuenta el efectivo sin incluir el sencillo.</p>
      <div className="ce-modo" role="group" aria-label="Cómo quieres escribir el conteo">
        <button type="button" aria-pressed={!porBilletes} onClick={() => setPorBilletes(false)}>Total</button>
        <button type="button" aria-pressed={porBilletes} onClick={() => setPorBilletes(true)}>Billetes y monedas</button>
      </div>
      {porBilletes ? (
        <>
          <div className="ce-denominaciones">
            {DENOMINACIONES.map(([valor]) => (
              <label key={valor}><span>Q {valor}</span>
                <input inputMode="numeric" autoComplete="off" maxLength={5} placeholder="0" value={cantidades[valor] ?? ''}
                  aria-label={`Cantidad de Q ${valor}`} onChange={e => setCantidades({ ...cantidades, [valor]: e.target.value })} />
              </label>
            ))}
          </div>
          <p className="ce-suma" aria-live="polite"><span>Total contado</span><strong>{suma == null || !escritas.length ? '—' : moneda(suma / 100)}</strong></p>
        </>
      ) : (
        <label className="ce-campo ce-campo-grande">Efectivo contado (Q)
          <input inputMode="decimal" autoComplete="off" maxLength={14} placeholder="0.00" value={total} onChange={e => setTotal(e.target.value)} />
        </label>
      )}
      <label className="ce-campo">Sencillo inicial, aparte (Q, opcional)
        <input inputMode="decimal" autoComplete="off" maxLength={14} placeholder="0.00" value={sencillo} onChange={e => setSencillo(e.target.value)} />
        <small>Solo se guarda como referencia. No entra en el cálculo.</small>
      </label>
      {conMotivo && (
        <label className="ce-campo">Motivo para volver a contar
          <input maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} />
        </label>
      )}
      {error && <p className="ce-error" role="alert">{error}</p>}
      <div className="form-buttons">
        {children}
        <button className="primary-button" disabled={ocupado}>{ocupado ? 'Guardando…' : textoBoton}</button>
      </div>
    </form>
  )
}

function Movimientos({ datos, gastos, alAnotar, alQuitar, ocupado, puedeAnotar }) {
  const [abierto, setAbierto] = useState(false)
  const [tipo, setTipo] = useState('retiro')
  const [gasto, setGasto] = useState('')
  const [monto, setMonto] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const elegido = tipo === 'gasto' && gasto

  async function anotar(evento) {
    evento.preventDefault()
    const cantidad = centavos(monto)
    if (!elegido) {
      if (!cantidad) return setError('Escribe un monto mayor que cero, con un máximo de dos decimales.')
      if (motivo.trim().length < 3) return setError('Escribe el motivo, de 3 a 200 caracteres.')
    }
    setError('')
    const listo = await alAnotar({
      p_tipo_movimiento: tipo, p_monto: elegido ? null : montoTexto(cantidad),
      p_motivo: elegido ? null : motivo.trim(), p_gasto: elegido || null,
    })
    if (listo) { setAbierto(false); setMonto(''); setMotivo(''); setGasto('') }
  }

  return (
    <section className="ce-bloque ce-conteos">
      <h5>1. Entradas y salidas de caja</h5>
      <p className="ce-nota">Las ventas y las membresías cobradas en recepción ya se toman solas. Anota aquí solo lo demás que entró o salió de la caja en este corte.</p>
      {datos.length > 0 && (
        <ul>
          {datos.map(m => (
            <li key={m.id}>
              <div><strong>{TIPOS_MOVIMIENTO[m.tipo]}</strong><b>{m.direccion === 'entrada' ? '+' : '−'} {moneda(m.monto)}</b></div>
              <p>{m.motivo}</p>
              <div><small>{m.autor || 'Sin nombre'} · {momento(m.creado_en)}</small>
                {puedeAnotar && <button type="button" className="ce-enlace" disabled={ocupado} onClick={() => alQuitar(m.id)}
                  aria-label={`Quitar ${TIPOS_MOVIMIENTO[m.tipo]} de ${moneda(m.monto)}`}>Quitar</button>}</div>
            </li>
          ))}
        </ul>
      )}
      {puedeAnotar && !abierto && <button type="button" className="cancel-button ce-anotar" onClick={() => setAbierto(true)}>Anotar un movimiento</button>}
      {puedeAnotar && abierto && (
        <form className="ce-formulario" onSubmit={anotar} noValidate>
          <label className="ce-campo">Tipo
            <select value={tipo} onChange={e => { setTipo(e.target.value); setError('') }}>
              <optgroup label="Entró a la caja">
                <option value="membresia">{TIPOS_MOVIMIENTO.membresia}</option>
                <option value="otro_ingreso">{TIPOS_MOVIMIENTO.otro_ingreso}</option>
              </optgroup>
              <optgroup label="Salió de la caja">
                {['gasto', 'retiro', 'deposito', 'otra_salida'].map(t => <option key={t} value={t}>{TIPOS_MOVIMIENTO[t]}</option>)}
              </optgroup>
            </select>
          </label>
          {tipo === 'gasto' && gastos.length > 0 && (
            <label className="ce-campo">Gasto de Finanzas
              <select value={gasto} onChange={e => setGasto(e.target.value)}>
                <option value="">No está en Finanzas, lo escribo</option>
                {gastos.map(g => <option key={g.id} value={g.id}>{g.concepto} · {moneda(g.monto)}</option>)}
              </select>
            </label>
          )}
          {!elegido && (
            <>
              <label className="ce-campo">Monto (Q)
                <input inputMode="decimal" autoComplete="off" maxLength={14} placeholder="0.00" value={monto} onChange={e => setMonto(e.target.value)} />
              </label>
              <label className="ce-campo">Motivo
                <input maxLength={200} value={motivo} onChange={e => setMotivo(e.target.value)} />
              </label>
            </>
          )}
          {error && <p className="ce-error" role="alert">{error}</p>}
          <div className="form-buttons">
            <button type="button" className="cancel-button" onClick={() => { setAbierto(false); setError('') }}>Cancelar</button>
            <button className="primary-button" disabled={ocupado}>Anotar</button>
          </div>
        </form>
      )}
    </section>
  )
}

function Revision({ situacion, alContar, alConfirmar, ocupado }) {
  const [recontando, setRecontando] = useState(false)
  const [explicacion, setExplicacion] = useState('')
  const [error, setError] = useState('')
  const { resultado, conteos } = situacion
  const cuadra = Number(resultado.diferencia) === 0

  function confirmar(evento) {
    evento.preventDefault()
    const texto = explicacion.trim()
    if (!cuadra && texto.length < 3) return setError('Explica la diferencia, de 3 a 300 caracteres.')
    setError('')
    alConfirmar({ p_huella: resultado.huella, p_explicacion: cuadra ? null : texto })
  }

  return (
    <>
      <ResultadoGrande diferencia={resultado.diferencia} contado={resultado.contado} esperado={resultado.esperado} enfocar />
      <Desglose datos={resultado} contado={resultado.contado} sencillo={resultado.sencillo} diferencia={resultado.diferencia} />
      <ListaConteos conteos={conteos} />
      {recontando ? (
        <FormularioConteo key={conteos.length} conMotivo ocupado={ocupado} textoBoton="Guardar nuevo conteo"
          alRegistrar={async datos => { if (await alContar(datos)) setRecontando(false) }}>
          <button type="button" className="cancel-button" onClick={() => setRecontando(false)}>Cancelar</button>
        </FormularioConteo>
      ) : (
        <form className="ce-bloque" onSubmit={confirmar} noValidate>
          {!cuadra && (
            <label className="ce-campo">Explicación de la diferencia
              <textarea rows={3} maxLength={300} value={explicacion} onChange={e => setExplicacion(e.target.value)} aria-describedby="ce-ayuda-explicacion" />
              <small id="ce-ayuda-explicacion">Queda guardada con el cierre. Los movimientos no se cambian para que cuadre.</small>
            </label>
          )}
          {error && <p className="ce-error" role="alert">{error}</p>}
          <div className="form-buttons">
            <button type="button" className="cancel-button" disabled={ocupado} onClick={() => setRecontando(true)}>Volver a contar</button>
            <button className="primary-button" disabled={ocupado}>{ocupado ? 'Guardando…' : 'Confirmar cierre'}</button>
          </div>
        </form>
      )}
    </>
  )
}

export default function ConteoEfectivo({ corteInicial = null, enConteo = [], alFase, alPendientes, alEmpezar, alSoltar, alErrorCarga, alCambiar, alVerCierre, revision }) {
  const [pendientes, setPendientes] = useState(null)
  // El corte elegido se guarda como clave «AAAA-MM-DD|tipo».
  const [clave, setClave] = useState(() => (corteDeClave(corteInicial) ? corteInicial : null))
  const [situacion, setSituacion] = useState(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const enCurso = useRef(false)
  const operaciones = useRef({})
  // Cortes que el servidor no dejó abrir: no se vuelven a elegir solos (evita un ciclo de recargas).
  const descartados = useRef(new Set())
  const fase = situacion?.fase ?? null
  const corte = corteDeClave(clave)
  const datosCorte = corte ? { p_fecha: corte.fecha, p_tipo: corte.tipo } : null

  // Se avisa con el corte de la propia situación: elegir otro corte no cambia lo que se sabe del anterior.
  const claveSituacion = situacion?.corte ? claveCorte(situacion.corte) : null
  useEffect(() => { alFase(fase, claveSituacion) }, [fase, claveSituacion, alFase])
  // Un conteo empezado aquí en un corte que ahora no se puede contar (bloqueado o antes de las 15:00) no tendría
  // botón para cancelarlo y dejaría las ventas ocultas: se suelta. Un conteo ya registrado en el servidor no.
  const sinPoderContar = Boolean(situacion?.corte) && fase !== 'contado'
    && (!situacion.puede_contar || faltaParaLas15(situacion.corte))
  useEffect(() => {
    if (sinPoderContar && enConteo.includes(claveSituacion)) alSoltar(claveSituacion)
  }, [sinPoderContar, claveSituacion, enConteo, alSoltar])

  useEffect(() => {
    let activa = true
    llamar('cierre_efectivo_pendientes', {})
      .then(todos => {
        if (!activa) return
        const lista = pendientesDesdeCorte(todos)
        setPendientes(lista)
        alPendientes(lista)
        const primero = lista.map(claveCorte).find(c => !descartados.current.has(c))
        setClave(actual => actual ?? primero ?? null)
      })
      .catch(fallo => {
        if (!activa) return
        setPendientes(null)
        setError(fallo.message)
        alErrorCarga()
      })
    return () => { activa = false }
  }, [revision, vuelta, alPendientes, alErrorCarga])

  useEffect(() => {
    if (!clave) return undefined
    const { fecha, tipo } = corteDeClave(clave)
    let activa = true
    llamar('cierre_efectivo_estado', { p_fecha: fecha, p_tipo: tipo })
      .then(datos => { if (activa) setSituacion(datos) })
      .catch(fallo => {
        if (!activa) return
        if (fallo.deRegla) {
          // El corte guardado ya no se puede abrir: se olvida y se vuelve a la lista de pendientes (el primero).
          descartados.current.add(clave)
          alSoltar(clave)
          setClave(null)
          setAviso(`${fallo.message} Se muestra la lista de pendientes.`)
          setVuelta(v => v + 1)
          return
        }
        setError(fallo.message)
        alErrorCarga()
      })
    return () => { activa = false }
  }, [clave, vuelta, alSoltar, alErrorCarga])

  function elegir(nueva) {
    setClave(nueva)
    setSituacion(null)
    setError('')
    setAviso('')
  }

  // La misma acción con los mismos datos repite su número de operación: así un reintento no se duplica.
  async function ejecutar(nombre, datos, conOperacion = true) {
    if (enCurso.current || !datosCorte) return null
    enCurso.current = true
    setOcupado(true)
    setError('')
    setAviso('')
    const completos = { ...datosCorte, ...datos }
    const llave = JSON.stringify([nombre, completos])
    if (conOperacion) operaciones.current[llave] ??= crypto.randomUUID()
    try {
      const respuesta = await llamar(nombre, conOperacion ? { p_operacion: operaciones.current[llave], ...completos } : completos)
      delete operaciones.current[llave]
      setSituacion(anterior => ({ ...anterior, ...respuesta }))
      if (respuesta.cambio) setAviso(CAMBIO)
      return respuesta
    } catch (fallo) {
      setError(fallo.message)
      if (fallo.deRegla) {
        delete operaciones.current[llave]
        llamar('cierre_efectivo_estado', datosCorte).then(setSituacion).catch(() => {})
      }
      return null
    } finally {
      enCurso.current = false
      setOcupado(false)
    }
  }

  async function confirmar(datos) {
    const respuesta = await ejecutar('cierre_efectivo_confirmar', datos)
    if (respuesta?.fase === 'cerrado') alCambiar()
  }
  async function cancelarCorreccion() {
    if (await ejecutar('cierre_efectivo_cancelar_correccion', {}, false)) {
      alSoltar(clave)
      alCambiar()
    }
  }

  const contar = datos => ejecutar('cierre_efectivo_contar', datos)
  const reintentar = () => { setError(''); setVuelta(v => v + 1) }
  const lista = pendientes || []
  const opciones = situacion?.corte && !lista.some(p => claveCorte(p) === clave) ? [situacion.corte, ...lista] : lista
  const siguiente = lista.find(p => claveCorte(p) !== clave)
  const contando = enConteo.includes(clave)
  const periodo = situacion?.corte && fase !== 'cerrado' ? periodoTexto(situacion.corte.desde, situacion.corte.hasta) : ''

  return (
    <div className="ce-flujo">
      {pendientes && !opciones.length && !clave && <p>No hay cortes pendientes de cierre de efectivo.</p>}
      {opciones.length > 0 && (
        <label className="ce-campo ce-turno">Corte
          <select value={clave ?? ''} disabled={ocupado || (contando && fase === 'por_contar')} onChange={e => elegir(e.target.value)}>
            {opciones.map(p => {
              const id = claveCorte(p)
              return <option key={id} value={id}>{nombreCorte(p)}{id === clave && fase === 'cerrado' ? ' · cierre guardado' : p.correccion ? ' · en corrección' : p.contado ? ' · ya contado' : ''}</option>
            })}
          </select>
          {periodo && <small>{periodo}</small>}
          {fase !== 'cerrado' && lista.length > 1 && <small>{lista.length} cortes pendientes. Primero aparece el más antiguo.</small>}
        </label>
      )}
      {error && <p className="ce-error" role="alert">{error}{(!situacion || !pendientes) && <button type="button" className="ce-enlace" onClick={reintentar}>Reintentar</button>}</p>}
      {aviso && <p className="ce-aviso-cambio" role="alert">{aviso}</p>}
      {!situacion && !error && (clave || !pendientes) && <p role="status">Cargando corte…</p>}

      {situacion?.correccion && fase !== 'cerrado' && (
        <p className="ce-nota">Estás corrigiendo un cierre ya confirmado. El original se conserva. Motivo: {situacion.correccion.motivo}</p>
      )}
      {fase === 'omitido' && <p className="ce-nota">{situacion.bloqueo || 'Este corte se saltó: su dinero se contó en el corte siguiente.'}</p>}
      {fase === 'por_contar' && !situacion.puede_anotar && situacion.bloqueo && <p className="ce-nota">{situacion.bloqueo}</p>}

      {fase === 'por_contar' && (
        <>
          <Movimientos datos={situacion.movimientos} gastos={situacion.gastos || []} ocupado={ocupado} key={`m-${clave}`} puedeAnotar={situacion.puede_anotar}
            alAnotar={datos => ejecutar('cierre_efectivo_anotar', datos)}
            alQuitar={id => ejecutar('cierre_efectivo_quitar', { p_movimiento: id }, false)} />
          <section>
            <h5>2. Contar el efectivo</h5>
            {!situacion.puede_contar ? (
              situacion.puede_anotar && situacion.bloqueo && <p className="ce-nota">{situacion.bloqueo}</p>
            ) : faltaParaLas15(situacion.corte) ? (
              <p className="ce-nota">El Corte 15:00 se cuenta a partir de las 15:00. Mientras tanto puedes anotar las entradas y salidas.</p>
            ) : contando ? (
              <>
                <FormularioConteo key={`c-${clave}`} ocupado={ocupado} alRegistrar={contar} textoBoton="Registrar conteo">
                  <button type="button" className="cancel-button" disabled={ocupado} onClick={() => alSoltar(clave)}>Cancelar el conteo</button>
                </FormularioConteo>
                <p className="ce-nota">Al registrar el conteo verás si cuadra. Después ya no se pueden cambiar las entradas y salidas de arriba.</p>
              </>
            ) : (
              <>
                <p className="ce-nota">Al empezar, las ventas se ocultan en esta pantalla hasta que confirmes el cierre.</p>
                <div className="form-buttons">
                  {situacion.correccion && <button type="button" className="cancel-button" disabled={ocupado} onClick={cancelarCorreccion}>Cancelar corrección</button>}
                  <button type="button" className="primary-button" disabled={ocupado} onClick={() => alEmpezar(clave)}>Empezar el conteo</button>
                </div>
              </>
            )}
          </section>
        </>
      )}
      {fase === 'contado' && <Revision key={clave} situacion={situacion} ocupado={ocupado} alContar={contar} alConfirmar={confirmar} />}
      {fase === 'cerrado' && (
        <>
          <p className="ce-listo" role="status">Cierre de efectivo guardado.</p>
          <FichaCierre cierre={situacion.cierre} enfocar alAbrir={alVerCierre} />
          {siguiente && (
            <div className="form-buttons">
              <button type="button" className="primary-button" onClick={() => elegir(claveCorte(siguiente))}>Cerrar el siguiente corte</button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
