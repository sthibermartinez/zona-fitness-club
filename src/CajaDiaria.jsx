import { useCallback, useEffect, useRef, useState } from 'react'
import './CierreEfectivo.css'
import './CajaDiaria.css'
import {
  centavos, montoTexto, moneda, fechaCorta, momento, horaLocal,
  TIPOS_MOVIMIENTO, DENOMINACIONES, llamar,
} from './montosCierre'
import { ResultadoGrande, EtiquetaResultado, ListaConteos } from './DetalleCierre'

// Un uuid por operación: se conserva entre reintentos y solo se renueva cuando el servidor la guardó.
function useOperacion() {
  const ref = useRef(null)
  if (!ref.current) ref.current = crypto.randomUUID()
  const renovar = useCallback(() => { ref.current = crypto.randomUUID() }, [])
  return [ref, renovar]
}

const hoyGuatemala = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Guatemala' }).format(new Date())
const restarDias = (fecha, dias) => {
  const d = new Date(`${fecha}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - dias)
  return d.toISOString().slice(0, 10)
}
const conSigno = monto => `${Number(monto) > 0 ? '+ ' : ''}${moneda(monto)}`

const Fila = ({ nombre, valor, nota, clase }) => (
  <div className={clase}><dt>{nombre}{nota && <small>{nota}</small>}</dt><dd>{valor}</dd></div>
)

function AvisoError({ texto, alReintentar }) {
  return (
    <p className="ce-error" role="alert">{texto}
      {alReintentar && <button type="button" className="ce-enlace" onClick={alReintentar}>Reintentar</button>}
    </p>
  )
}

/* ---------- Formularios ---------- */

function FormularioDinero({
  indicacion, etiquetaTotal = 'Total', soloBilletes = false, pedirMotivo = false, motivoObligatorio = false,
  etiquetaMotivo = 'Motivo', textoBoton, alEnviar, children,
}) {
  const [porBilletes, setPorBilletes] = useState(soloBilletes)
  const [cantidades, setCantidades] = useState({})
  const [total, setTotal] = useState('')
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const escritas = DENOMINACIONES.filter(([valor]) => (cantidades[valor] ?? '').trim() !== '')
  const validas = escritas.every(([valor]) => /^\d{1,5}$/.test(cantidades[valor].trim()))
  const suma = validas ? escritas.reduce((a, [valor, unidad]) => a + Number(cantidades[valor]) * unidad, 0) : null

  async function enviar(evento) {
    evento.preventDefault()
    if (ocupado) return
    let monto
    let denominaciones = null
    if (porBilletes) {
      if (!escritas.length) return setError('Escribe cuántos billetes y monedas hay. Si no hay dinero, escribe 0.')
      if (!validas) return setError('Las cantidades de billetes y monedas deben ser números enteros, sin decimales.')
      monto = suma
      denominaciones = Object.fromEntries(escritas.map(([valor]) => [valor, Number(cantidades[valor])]))
    } else {
      if (!total.trim()) return setError(`Escribe el ${etiquetaTotal.toLowerCase()}. Si no hay dinero, escribe 0.`)
      monto = centavos(total)
      if (monto == null) return setError('El monto debe ser de cero o más, con un máximo de dos decimales.')
    }
    const texto = motivo.trim()
    if (pedirMotivo && (motivoObligatorio || texto) && (texto.length < 3 || texto.length > 300)) {
      return setError(`Escribe el motivo, de 3 a 300 caracteres.`)
    }
    setError('')
    setOcupado(true)
    try {
      await alEnviar({ monto, denominaciones, motivo: texto })
      setCantidades({}); setTotal(''); setMotivo('')
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="ce-bloque" onSubmit={enviar} noValidate>
      {indicacion && <p className="ce-indicacion">{indicacion}</p>}
      {!soloBilletes && (
        <div className="ce-modo" role="group" aria-label="Cómo quieres escribir el monto">
          <button type="button" aria-pressed={!porBilletes} onClick={() => { setPorBilletes(false); setError('') }}>Total</button>
          <button type="button" aria-pressed={porBilletes} onClick={() => { setPorBilletes(true); setError('') }}>Billetes y monedas</button>
        </div>
      )}
      {porBilletes ? (
        <>
          <div className="ce-denominaciones">
            {DENOMINACIONES.map(([valor]) => (
              <label key={valor}>
                <span>Q {valor}</span>
                <input inputMode="numeric" autoComplete="off" maxLength={5} placeholder="0" aria-label={`Cantidad de Q ${valor}`}
                  value={cantidades[valor] ?? ''} onChange={e => setCantidades(c => ({ ...c, [valor]: e.target.value }))} />
              </label>
            ))}
          </div>
          <p className="ce-suma" aria-live="polite">
            <span>{etiquetaTotal}</span>
            <strong>{suma == null || !escritas.length ? '—' : moneda(suma / 100)}</strong>
          </p>
        </>
      ) : (
        <label className="ce-campo ce-campo-grande">{etiquetaTotal}
          <input inputMode="decimal" autoComplete="off" maxLength={14} placeholder="0.00" value={total} onChange={e => setTotal(e.target.value)} />
        </label>
      )}
      {pedirMotivo && (
        <label className="ce-campo">{etiquetaMotivo}{!motivoObligatorio && <small>Opcional</small>}
          <input maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} />
        </label>
      )}
      {error && <p className="ce-error" role="alert">{error}</p>}
      <div className="form-buttons">
        {children}
        <button type="submit" className="primary-button" disabled={ocupado}>{ocupado ? 'Guardando…' : textoBoton}</button>
      </div>
    </form>
  )
}

function FormularioMovimiento({ fecha = null, alGuardar }) {
  const [operacion, renovar] = useOperacion()
  const [tipo, setTipo] = useState('gasto')
  const [monto, setMonto] = useState('')
  const [descripcion, setDescripcion] = useState('')
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function enviar(evento) {
    evento.preventDefault()
    if (ocupado) return
    const valor = centavos(monto)
    const texto = descripcion.trim()
    if (valor == null || valor < 1) return setError('Escribe un monto mayor que cero, con un máximo de dos decimales.')
    if (texto.length < 3 || texto.length > 200) return setError('Describe el movimiento, de 3 a 200 caracteres.')
    setError(''); setAviso(''); setOcupado(true)
    try {
      const respuesta = await llamar('caja_registrar_movimiento', {
        p_fecha: fecha, p_tipo: tipo, p_monto: montoTexto(valor), p_descripcion: texto, p_operacion: operacion.current,
      })
      renovar()
      setMonto(''); setDescripcion('')
      setAviso(respuesta?.ya ? 'Ese movimiento ya estaba guardado.' : `${TIPOS_MOVIMIENTO[tipo]} guardado.`)
      alGuardar?.(respuesta)
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <form className="ce-bloque" onSubmit={enviar} noValidate>
      <div className="ce-modo" role="group" aria-label="Tipo de movimiento">
        <button type="button" aria-pressed={tipo === 'gasto'} onClick={() => setTipo('gasto')}>Gasto</button>
        <button type="button" aria-pressed={tipo === 'deposito'} onClick={() => setTipo('deposito')}>Depósito</button>
      </div>
      <p className="ce-nota">{tipo === 'gasto' ? 'Dinero que salió de la caja para pagar algo.' : 'Efectivo que se llevó al banco.'}</p>
      <div className="caja-campos">
        <label className="ce-campo">Monto
          <input inputMode="decimal" autoComplete="off" maxLength={14} placeholder="0.00" value={monto} onChange={e => setMonto(e.target.value)} />
        </label>
        <label className="ce-campo">Descripción
          <input maxLength={200} value={descripcion} onChange={e => setDescripcion(e.target.value)}
            placeholder={tipo === 'gasto' ? 'Ej. agua para la recepción' : 'Ej. depósito en Banrural'} />
        </label>
      </div>
      {error && <p className="ce-error" role="alert">{error}</p>}
      {aviso && <p className="ce-listo" role="status">{aviso}</p>}
      <div className="form-buttons">
        <button type="submit" className="primary-button" disabled={ocupado}>{ocupado ? 'Guardando…' : `Guardar ${tipo === 'gasto' ? 'gasto' : 'depósito'}`}</button>
      </div>
    </form>
  )
}

/* ---------- Piezas compartidas ---------- */

function Marcas({ m }) {
  return (
    <>
      {m.anulado && <span className="etiqueta-estado etiqueta-error">Anulado</span>}
      {m.corrige_a && <span className="etiqueta-estado etiqueta-neutra">Corrección</span>}
      {m.posterior_al_cierre && <span className="etiqueta-estado etiqueta-aviso">Después del cierre</span>}
    </>
  )
}

function TablaMovimientos({ movimientos, etiqueta, alAnular, alCorregir }) {
  const acciones = Boolean(alAnular || alCorregir)
  if (!movimientos.length) return <p className="ce-nota">Todavía no hay gastos ni depósitos.</p>
  return (
    <div className="table-container ce-tabla" role="region" aria-label={etiqueta} tabIndex={0}>
      <table>
        <thead>
          <tr><th>Hora</th><th>Tipo</th><th>Descripción</th><th>Monto</th><th>Registró</th>{acciones && <th>Acciones</th>}</tr>
        </thead>
        <tbody>
          {movimientos.map(m => (
            <tr key={m.id} className={m.anulado ? 'caja-anulado' : undefined}>
              <td data-etiqueta="Hora">{horaLocal(m.creado_en)}</td>
              <td data-etiqueta="Tipo"><span className="caja-marcas">{TIPOS_MOVIMIENTO[m.tipo] || m.tipo}<Marcas m={m} /></span></td>
              <td data-etiqueta="Descripción">
                {m.descripcion}
                {m.anulado && <small className="caja-detalle">Anulado por {m.anulado_por || 'Sin nombre'}: {m.motivo_anulacion}</small>}
              </td>
              <td data-etiqueta="Monto" className="caja-monto">{moneda(m.monto)}</td>
              <td data-etiqueta="Registró">{m.creado_por || 'Sin nombre'}</td>
              {acciones && (
                <td data-etiqueta="Acciones">
                  {!m.anulado && (
                    <span className="caja-acciones">
                      <button type="button" className="ce-enlace" onClick={() => alCorregir(m)}>Corregir</button>
                      <button type="button" className="ce-enlace" onClick={() => alAnular(m)}>Anular</button>
                    </span>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const ventas = n => `${n} ${Number(n) === 1 ? 'venta' : 'ventas'}`

function Desglose({ valores, calculo = {} }) {
  const felynx = calculo.felynx
  const cajeros = calculo.por_cajero || []
  return (
    <div className="ce-desglose">
      <section>
        <h5>Cómo se calculó</h5>
        <dl className="ce-cuenta">
          <Fila nombre="Ventas en efectivo" valor={moneda(valores.ventas_efectivo)}
            nota={calculo.cantidad_ventas != null ? ventas(calculo.cantidad_ventas) : null} />
          <Fila nombre="Membresías cobradas en efectivo" valor={moneda(valores.membresias_efectivo)} />
          <Fila nombre="Gastos pagados de caja" valor={`− ${moneda(valores.gastos)}`}
            nota={Number(calculo.gastos_finanzas) > 0 ? `Incluye ${moneda(calculo.gastos_finanzas)} anotados en Finanzas` : null} />
          <Fila nombre="Depósitos al banco" valor={`− ${moneda(valores.depositos)}`} />
          <Fila clase="ce-total" nombre="Efectivo esperado" valor={moneda(valores.esperado)} />
          <Fila nombre="Efectivo contado" valor={moneda(valores.contado)} />
          <Fila clase="ce-total" nombre="Diferencia" valor={conSigno(valores.diferencia)} />
        </dl>
      </section>
      <section>
        <h5>Aparte, no se suma al efectivo</h5>
        <dl className="ce-cuenta">
          <Fila nombre="Sencillo inicial" valor={valores.sencillo == null ? 'No se registró' : moneda(valores.sencillo)} nota="Se queda en la caja" />
          {felynx && (
            <Fila nombre="Felynx" nota={`Solo informativo · ${felynx.cantidad} ${Number(felynx.cantidad) === 1 ? 'cobro' : 'cobros'}, ${moneda(felynx.efectivo)} en efectivo`} valor={moneda(felynx.total)} />
          )}
          {calculo.tarjeta != null && <Fila nombre="Tarjeta" valor={moneda(calculo.tarjeta)} />}
          {calculo.transferencia != null && <Fila nombre="Transferencia" valor={moneda(calculo.transferencia)} />}
          {calculo.deposito != null && <Fila nombre="Pagos por depósito" valor={moneda(calculo.deposito)} />}
          {Number(calculo.anuladas_cantidad) > 0 && (
            <Fila nombre="Ventas anuladas" nota={ventas(calculo.anuladas_cantidad)} valor={moneda(calculo.anuladas_total)} />
          )}
        </dl>
      </section>
      {cajeros.length > 0 && (
        <section>
          <h5>Efectivo por cajero</h5>
          <dl className="ce-cuenta">
            {cajeros.map(c => (
              <Fila key={c.cajero || 'sin'} nombre={c.cajero || 'Sin nombre'} nota={`${ventas(c.cantidad)} · total ${moneda(c.total)}`} valor={moneda(c.efectivo)} />
            ))}
          </dl>
        </section>
      )}
    </div>
  )
}

const conAutor = conteos => (conteos || []).map(c => ({ ...c, autor: c.contado_por }))

function DetalleDia({ datos }) {
  const { cierre, posteriores } = datos
  const movimientos = datos.movimientos || []
  return (
    <div className="ce-ficha caja-detalle-dia">
      <ResultadoGrande diferencia={cierre.diferencia} contado={cierre.contado} esperado={cierre.esperado} enfocar />
      <p className="ce-autoria">
        <span>Confirmó {cierre.confirmado_por || 'Sin nombre'}</span>
        <span>{momento(cierre.confirmado_en)}</span>
      </p>
      {cierre.explicacion && (
        <div className="ce-explicacion"><h5>Explicación de la diferencia</h5><p>{cierre.explicacion}</p></div>
      )}
      <Desglose calculo={datos.calculo} valores={{ ...cierre, sencillo: cierre.sencillo_inicial }} />
      <section className="ce-bloque">
        <h5>Gastos y depósitos</h5>
        <TablaMovimientos movimientos={movimientos} etiqueta={`Gastos y depósitos del ${fechaCorta(datos.fecha)}`} />
      </section>
      <ListaConteos conteos={conAutor(datos.conteos)} />
      {posteriores?.hay && <Posteriores datos={posteriores} />}
    </div>
  )
}

function Posteriores({ datos }) {
  const grupos = [
    ['Ventas cobradas después', datos.ventas_nuevas, v => [`${momento(v.cobrada_en)} · ${v.metodo}${v.cajero ? ` · ${v.cajero}` : ''}${v.anulada ? ' · anulada' : ''}`, moneda(v.total)]],
    ['Ventas anuladas después', datos.ventas_anuladas, v => [`${momento(v.anulado_en)} · ${v.metodo}${v.motivo_anulacion ? ` · ${v.motivo_anulacion}` : ''}`, moneda(v.total)]],
    ['Gastos y depósitos después', datos.movimientos, m => [`${momento(m.creado_en)} · ${TIPOS_MOVIMIENTO[m.tipo] || m.tipo} · ${m.descripcion}${m.anulado ? ' · anulado' : ''}`, moneda(m.monto)]],
    ['Gastos nuevos en Finanzas', datos.finanzas_nuevas, f => [`${momento(f.creado_en)} · ${f.concepto}`, moneda(f.monto)]],
    ['Gastos de Finanzas cambiados', datos.finanzas_cambiadas, f => [
      `${f.concepto} · antes ${moneda(f.monto_en_cierre)}${f.anulado_en ? ` · anulado: ${f.anulado_motivo || 'sin motivo'}` : ''}`,
      f.anulado_en ? 'Anulado' : moneda(f.monto_actual)]],
  ].filter(([, lista]) => lista?.length)
  return (
    <section className="ce-bloque caja-posteriores">
      <h5>Después del cierre</h5>
      <p className="ce-aviso-cambio">Hubo cambios después de confirmar. No modifican el cierre guardado; quedan aquí para revisarlos.</p>
      <div className="ce-desglose">
        {grupos.map(([titulo, lista, describir]) => (
          <section key={titulo}>
            <h5>{titulo}</h5>
            <dl className="ce-cuenta">
              {lista.map((item, i) => { const [nombre, valor] = describir(item); return <Fila key={item.id ?? i} nombre={nombre} valor={valor} /> })}
            </dl>
          </section>
        ))}
      </div>
    </section>
  )
}

/* ---------- Recepción ---------- */

export function CajaRecepcion() {
  const [hoy, setHoy] = useState(null)
  const [error, setError] = useState('')
  const [operacion, renovar] = useOperacion()

  const cargar = useCallback(() => llamar('caja_hoy')
    .then(datos => { setHoy(datos); setError('') })
    .catch(fallo => setError(fallo.message)), [])
  useEffect(() => { cargar() }, [cargar])

  async function abrir({ monto, denominaciones }) {
    await llamar('caja_abrir', { p_fecha: null, p_sencillo: montoTexto(monto), p_denominaciones: denominaciones, p_operacion: operacion.current })
    renovar()
    await cargar()
  }

  const apertura = hoy?.apertura
  const propios = (hoy?.movimientos || []).filter(m => m.propio)

  return (
    <section className="content-card caja-diaria" aria-labelledby="caja-recepcion-titulo">
      <div className="caja-encabezado">
        <h3 id="caja-recepcion-titulo">Caja del día</h3>
        {hoy && <p className="ce-nota">{fechaCorta(hoy.fecha)}</p>}
      </div>
      {error && <AvisoError texto={error} alReintentar={cargar} />}
      {!hoy && !error && <p role="status">Cargando caja…</p>}
      {hoy && (
        <>
          {hoy.cerrada && (
            <p className="ce-aviso-cambio" role="status">El cierre de hoy ya se confirmó. Lo que registres ahora quedará marcado como posterior al cierre.</p>
          )}
          <section className="ce-bloque">
            <h4>Sencillo inicial</h4>
            {apertura ? (
              <>
                <p className="caja-cifra">{moneda(apertura.sencillo)}</p>
                <p className="ce-autoria">
                  <span>Registró {apertura.registrada_por}</span>
                  <span>{momento(apertura.registrada_en)}</span>
                  {apertura.corregida && <span>Corregido por {apertura.corregida_por || 'administración'}</span>}
                </p>
              </>
            ) : hoy.cerrada ? (
              <p className="ce-nota">No se registró sencillo hoy.</p>
            ) : (
              <FormularioDinero etiquetaTotal="Sencillo inicial" textoBoton="Abrir el día" alEnviar={abrir}
                indicacion="Cuenta el sencillo con que empieza la caja. Va aparte: no se suma a las ventas." />
            )}
          </section>
          <section className="ce-bloque">
            <h4>Gastos y depósitos</h4>
            <FormularioMovimiento alGuardar={cargar} />
            <h5>Lo que registraste hoy</h5>
            <TablaMovimientos movimientos={propios} etiqueta="Gastos y depósitos que registraste hoy" />
          </section>
        </>
      )}
    </section>
  )
}

/* ---------- Administración ---------- */

export function CajaAdmin() {
  const [pestana, setPestana] = useState('cierre')
  const [fecha, setFecha] = useState(null)
  const pestanas = [['cierre', 'Cierre'], ['consulta', 'Consulta']]
  return (
    <>
      <div className="section-actions">
        <div><h2>Cierre de caja</h2><p>Un cierre por día: sencillo, gastos, depósitos y conteo a ciegas del efectivo.</p></div>
      </div>
      <div className="content-card caja-diaria">
        <div className="ce-pestanas" role="tablist" aria-label="Secciones del cierre de caja">
          {pestanas.map(([clave, nombre]) => (
            <button key={clave} type="button" role="tab" id={`caja-tab-${clave}`} aria-controls={`caja-panel-${clave}`}
              aria-selected={pestana === clave} className={pestana === clave ? 'activa' : ''} onClick={() => setPestana(clave)}>
              {nombre}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`caja-panel-${pestana}`} aria-labelledby={`caja-tab-${pestana}`}>
          {pestana === 'cierre'
            ? <PestanaCierre fecha={fecha} setFecha={setFecha} />
            : <PestanaConsulta alCerrar={f => { setFecha(f); setPestana('cierre') }} />}
        </div>
      </div>
    </>
  )
}

export function AperturaCaja() {
  const [fecha] = useState(hoyGuatemala)
  const [estado, setEstado] = useState(null)
  const [error, setError] = useState('')

  const cargar = useCallback(() => llamar('caja_estado', { p_fecha: fecha })
    .then(datos => { setEstado(datos); setError('') })
    .catch(fallo => setError(fallo.message)), [fecha])
  useEffect(() => { cargar() }, [cargar])

  return (
    <>
      <div className="section-actions">
        <div><h2>Apertura</h2><p>Sencillo con el que arranca la caja de hoy, {fechaCorta(fecha)}. Va aparte del efectivo del día.</p></div>
      </div>
      <div className="content-card caja-diaria">
        {error && <AvisoError texto={error} alReintentar={cargar} />}
        {!estado && !error && <p role="status">Cargando la apertura…</p>}
        {estado && (estado.cerrada ? (
          <section className="ce-bloque">
            <h4>Sencillo inicial</h4>
            <p className="caja-cifra">{estado.apertura ? moneda(estado.apertura.sencillo) : 'Sin registrar'}</p>
            <p className="ce-nota">La caja de hoy ya está cerrada; la apertura no se puede modificar.</p>
          </section>
        ) : (
          <AperturaAdmin fecha={fecha} apertura={estado.apertura} alCambiar={cargar}
            indicacion="Registra el sencillo con el que se abre la caja hoy. Puedes contarlo por billetes y monedas." />
        ))}
      </div>
    </>
  )
}

function PestanaCierre({ fecha, setFecha }) {
  const [pendientes, setPendientes] = useState(null)
  const [error, setError] = useState('')
  const [vuelta, setVuelta] = useState(0)

  useEffect(() => {
    let activa = true
    llamar('caja_pendientes')
      .then(datos => {
        if (!activa) return
        setPendientes(datos); setError('')
        const dias = datos?.dias || []
        if (!fecha) {
          setFecha((dias.find(d => !d.en_curso) || dias[0])?.fecha || datos.hoy)
        }
      })
      .catch(fallo => { if (activa) setError(fallo.message) })
    return () => { activa = false }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vuelta])

  const dias = pendientes?.dias || []
  const enLista = dias.some(d => d.fecha === fecha)

  return (
    <div className="ce-bloque">
      {error && <AvisoError texto={error} alReintentar={() => setVuelta(v => v + 1)} />}
      {!pendientes && !error && <p role="status">Cargando días…</p>}
      {pendientes && (
        <label className="ce-campo caja-selector">Día por cerrar
          <select value={fecha || ''} onChange={e => setFecha(e.target.value)}>
            {!enLista && fecha && <option value={fecha}>{fechaCorta(fecha)} · cerrado</option>}
            {dias.map(d => (
              <option key={d.fecha} value={d.fecha}>
                {fechaCorta(d.fecha)}{d.en_curso ? ' · hoy, en curso' : ''} · {d.ventas} {d.ventas === 1 ? 'venta' : 'ventas'}{d.conteos ? ' · contado' : ''}
              </option>
            ))}
          </select>
          {!dias.length && <small>No hay días pendientes de cierre.</small>}
        </label>
      )}
      {fecha && <DiaCierre key={fecha} fecha={fecha} alCambiar={() => setVuelta(v => v + 1)} />}
    </div>
  )
}

function DiaCierre({ fecha, alCambiar }) {
  const [estado, setEstado] = useState(null)
  const [error, setError] = useState('')
  const [aviso, setAviso] = useState('')
  const [recien, setRecien] = useState(false)

  const cargar = useCallback(() => llamar('caja_estado', { p_fecha: fecha })
    .then(datos => { setEstado(datos); setError('') })
    .catch(fallo => setError(fallo.message)), [fecha])
  useEffect(() => { cargar() }, [cargar])

  if (error) return <AvisoError texto={error} alReintentar={cargar} />
  if (!estado) return <p role="status">Cargando el día…</p>

  if (estado.cerrada) {
    return (
      <>
        {aviso ? <p className="ce-listo" role="status">{aviso}</p> : <p className="ce-nota">Este día ya está cerrado. El cierre no se puede modificar.</p>}
        <DetalleDia datos={estado} />
      </>
    )
  }

  const refrescar = () => { cargar(); alCambiar() }

  return (
    <div className="ce-bloque">
      {estado.en_curso && (
        <p className="ce-aviso-cambio" role="status">Este día sigue en curso: lo que se cobre o registre después de contar cambiará el esperado.</p>
      )}
      <AperturaAdmin fecha={fecha} apertura={estado.apertura} alCambiar={refrescar} />
      <MovimientosAdmin fecha={fecha} movimientos={estado.movimientos || []} alCambiar={refrescar} />
      {estado.a_ciegas
        ? <ConteoCiegas fecha={fecha} alContar={datos => { setEstado(datos); setRecien(true); alCambiar() }} />
        : <Resultado fecha={fecha} estado={estado} recien={recien} aviso={aviso}
            alCambiar={(datos, texto = '') => { setEstado(datos); setAviso(texto); setRecien(false); alCambiar() }} />}
    </div>
  )
}

function AperturaAdmin({ fecha, apertura, alCambiar, indicacion = 'Nadie registró el sencillo de este día. Anótalo si lo conoces; va aparte y no se suma.' }) {
  const [editar, setEditar] = useState(false)
  const [nota, setNota] = useState('')
  const [operacion, renovar] = useOperacion()

  async function registrar({ monto, denominaciones }) {
    await llamar('caja_abrir', { p_fecha: fecha, p_sencillo: montoTexto(monto), p_denominaciones: denominaciones, p_operacion: operacion.current })
    renovar()
    alCambiar()
  }
  async function corregir({ monto, denominaciones, motivo }) {
    const respuesta = await llamar('caja_corregir_apertura', {
      p_apertura_id: apertura.id, p_sencillo: montoTexto(monto), p_denominaciones: denominaciones, p_motivo: motivo,
    })
    setEditar(false)
    setNota(respuesta?.sin_cambio ? 'El sencillo ya tenía ese monto; no se cambió.' : 'Sencillo corregido.')
    alCambiar()
  }

  return (
    <section className="ce-bloque">
      <h4>Sencillo inicial</h4>
      {apertura ? (
        <>
          <p className="caja-cifra">{moneda(apertura.sencillo)}</p>
          <p className="ce-autoria">
            <span>Registró {apertura.registrada_por}</span>
            <span>{momento(apertura.registrada_en)}</span>
            {apertura.corregida && <span>Corrigió {apertura.corregida_por} · {momento(apertura.corregida_en)}{apertura.motivo_correccion ? ` · ${apertura.motivo_correccion}` : ''}</span>}
          </p>
          {nota && <p className="ce-listo" role="status">{nota}</p>}
          {editar ? (
            <FormularioDinero etiquetaTotal="Sencillo correcto" textoBoton="Guardar corrección" pedirMotivo motivoObligatorio
              etiquetaMotivo="Motivo de la corrección" alEnviar={corregir}>
              <button type="button" className="cancel-button" onClick={() => setEditar(false)}>Cancelar</button>
            </FormularioDinero>
          ) : (
            <p><button type="button" className="ce-enlace" onClick={() => { setEditar(true); setNota('') }}>Corregir sencillo</button></p>
          )}
        </>
      ) : (
        <FormularioDinero etiquetaTotal="Sencillo inicial" textoBoton="Registrar sencillo" alEnviar={registrar}
          indicacion={indicacion} />
      )}
    </section>
  )
}

function MovimientosAdmin({ fecha, movimientos, alCambiar }) {
  const [editando, setEditando] = useState(null)
  const [aviso, setAviso] = useState('')
  const formulario = useRef(null)

  useEffect(() => { if (editando) formulario.current?.querySelector('input')?.focus() }, [editando])

  return (
    <section className="ce-bloque">
      <h4>Gastos y depósitos</h4>
      <TablaMovimientos movimientos={movimientos} etiqueta={`Gastos y depósitos del ${fechaCorta(fecha)}`}
        alAnular={m => { setEditando({ m, modo: 'anular' }); setAviso('') }}
        alCorregir={m => { setEditando({ m, modo: 'corregir' }); setAviso('') }} />
      {aviso && <p className="ce-listo" role="status">{aviso}</p>}
      {editando && (
        <div ref={formulario}>
          <EditarMovimiento key={`${editando.modo}-${editando.m.id}`} {...editando} alCancelar={() => setEditando(null)}
            alGuardar={texto => { setEditando(null); setAviso(texto); alCambiar() }} />
        </div>
      )}
      <details>
        <summary>Registrar gasto o depósito</summary>
        <FormularioMovimiento fecha={fecha} alGuardar={alCambiar} />
      </details>
    </section>
  )
}

function EditarMovimiento({ m, modo, alCancelar, alGuardar }) {
  const [operacion] = useOperacion()
  const [monto, setMonto] = useState(montoTexto(Math.round(Number(m.monto) * 100)))
  const [descripcion, setDescripcion] = useState(m.descripcion)
  const [motivo, setMotivo] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const corregir = modo === 'corregir'

  async function enviar(evento) {
    evento.preventDefault()
    if (ocupado) return
    const razon = motivo.trim()
    const valor = centavos(monto)
    const texto = descripcion.trim()
    if (corregir && (valor == null || valor < 1)) return setError('Escribe un monto mayor que cero, con un máximo de dos decimales.')
    if (corregir && (texto.length < 3 || texto.length > 200)) return setError('Describe el movimiento, de 3 a 200 caracteres.')
    if (razon.length < 3 || razon.length > 300) return setError('Escribe el motivo, de 3 a 300 caracteres.')
    setError(''); setOcupado(true)
    try {
      if (corregir) {
        const r = await llamar('caja_corregir_movimiento', {
          p_id: m.id, p_monto: montoTexto(valor), p_descripcion: texto, p_motivo: razon, p_operacion: operacion.current,
        })
        alGuardar(r?.ya ? 'Esa corrección ya estaba guardada.' : 'Movimiento corregido.')
      } else {
        const r = await llamar('caja_anular_movimiento', { p_id: m.id, p_motivo: razon })
        alGuardar(r?.ya ? 'Ese movimiento ya estaba anulado.' : 'Movimiento anulado.')
      }
    } catch (fallo) {
      setError(fallo.message)
      setOcupado(false)
    }
  }

  return (
    <form className="ce-bloque caja-edicion" onSubmit={enviar} noValidate>
      <h5>{corregir ? 'Corregir' : 'Anular'} {(TIPOS_MOVIMIENTO[m.tipo] || m.tipo).toLowerCase()} de {moneda(m.monto)}</h5>
      {corregir && (
        <div className="caja-campos">
          <label className="ce-campo">Monto correcto
            <input inputMode="decimal" autoComplete="off" maxLength={14} value={monto} onChange={e => setMonto(e.target.value)} />
          </label>
          <label className="ce-campo">Descripción
            <input maxLength={200} value={descripcion} onChange={e => setDescripcion(e.target.value)} />
          </label>
        </div>
      )}
      <label className="ce-campo">Motivo
        <input maxLength={300} value={motivo} onChange={e => setMotivo(e.target.value)} />
      </label>
      {error && <p className="ce-error" role="alert">{error}</p>}
      <div className="form-buttons">
        <button type="button" className="cancel-button" onClick={alCancelar}>Cancelar</button>
        <button type="submit" className="primary-button" disabled={ocupado}>{ocupado ? 'Guardando…' : corregir ? 'Guardar corrección' : 'Anular movimiento'}</button>
      </div>
    </form>
  )
}

function ConteoCiegas({ fecha, alContar }) {
  const [operacion, renovar] = useOperacion()
  async function contar({ monto, denominaciones }) {
    const respuesta = await llamar('caja_contar', {
      p_fecha: fecha, p_contado: montoTexto(monto), p_denominaciones: denominaciones, p_motivo: null, p_operacion: operacion.current,
    })
    renovar()
    alContar(respuesta)
  }
  return (
    <section className="ce-bloque">
      <h4>Conteo del efectivo</h4>
      <FormularioDinero soloBilletes etiquetaTotal="Total contado" textoBoton="Guardar conteo" alEnviar={contar}
        indicacion="Cuenta el efectivo de la caja sin el sencillo inicial. Verás lo esperado después de guardar." />
    </section>
  )
}

function Resultado({ fecha, estado, recien, aviso, alCambiar }) {
  const [recontar, setRecontar] = useState(false)
  const [explicacion, setExplicacion] = useState('')
  const [error, setError] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [opConteo, renovarConteo] = useOperacion()
  const [opConfirmar, renovarConfirmar] = useOperacion()
  const conDiferencia = Number(estado.diferencia) !== 0

  async function volverAContar({ monto, denominaciones, motivo }) {
    const respuesta = await llamar('caja_contar', {
      p_fecha: fecha, p_contado: montoTexto(monto), p_denominaciones: denominaciones, p_motivo: motivo, p_operacion: opConteo.current,
    })
    renovarConteo()
    setRecontar(false)
    alCambiar(respuesta)
  }

  async function confirmar() {
    if (ocupado) return
    const texto = explicacion.trim()
    if ((conDiferencia || texto) && (texto.length < 3 || texto.length > 300)) {
      return setError('Explica la diferencia, de 3 a 300 caracteres.')
    }
    setError(''); setOcupado(true)
    try {
      const respuesta = await llamar('caja_confirmar', {
        p_fecha: fecha, p_conteo_id: estado.conteo.id, p_huella: estado.huella, p_explicacion: texto || null, p_operacion: opConfirmar.current,
      })
      if (respuesta?.cambio) {
        // Se conserva el mismo uuid: la confirmación no se guardó.
        alCambiar(respuesta, 'Los datos del día cambiaron mientras revisabas. Revisa el resultado nuevo y confirma otra vez.')
      } else {
        renovarConfirmar()
        alCambiar(respuesta, respuesta?.ya ? 'Este cierre ya estaba confirmado.' : 'Cierre confirmado.')
      }
    } catch (fallo) {
      setError(fallo.message)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <section className="ce-bloque">
      <h4>Resultado del conteo</h4>
      {aviso && <p className="ce-aviso-cambio" role="alert">{aviso}</p>}
      <ResultadoGrande diferencia={estado.diferencia} contado={estado.contado} esperado={estado.esperado} enfocar={recien} />
      <Desglose calculo={estado.calculo} valores={{ ...(estado.calculo || {}), esperado: estado.esperado, contado: estado.contado, diferencia: estado.diferencia, sencillo: estado.sencillo_inicial }} />
      <ListaConteos conteos={conAutor(estado.conteos)} />
      {recontar ? (
        <FormularioDinero soloBilletes etiquetaTotal="Total contado" textoBoton="Guardar nuevo conteo" pedirMotivo motivoObligatorio
          etiquetaMotivo="Por qué vuelves a contar" alEnviar={volverAContar}
          indicacion="Cuenta otra vez el efectivo, sin el sencillo inicial.">
          <button type="button" className="cancel-button" onClick={() => setRecontar(false)}>Cancelar</button>
        </FormularioDinero>
      ) : (
        <p><button type="button" className="ce-enlace" onClick={() => setRecontar(true)}>Volver a contar</button></p>
      )}
      {!recontar && (
        <div className="ce-bloque caja-confirmar">
          <label className="ce-campo">Explicación de la diferencia
            <small>{conDiferencia ? 'Obligatoria: el contado no coincide con lo esperado.' : 'Opcional: no hay diferencia.'}</small>
            <textarea rows={3} maxLength={300} value={explicacion} onChange={e => setExplicacion(e.target.value)} />
          </label>
          {error && <p className="ce-error" role="alert">{error}</p>}
          <p className="ce-nota">Al confirmar, el cierre queda guardado y ya no se puede cambiar.</p>
          <div className="form-buttons">
            <button type="button" className="primary-button" disabled={ocupado} onClick={confirmar}>{ocupado ? 'Confirmando…' : 'Confirmar cierre'}</button>
          </div>
        </div>
      )}
    </section>
  )
}

/* ---------- Consulta ---------- */

function PestanaConsulta({ alCerrar }) {
  const [detalle, setDetalle] = useState(null)
  if (detalle) return <ConsultaDetalle fecha={detalle} alVolver={() => setDetalle(null)} />
  return (
    <div className="ce-bloque">
      <ConsultaPendientes alCerrar={alCerrar} />
      <ConsultaHistorial alVer={setDetalle} />
    </div>
  )
}

function ConsultaPendientes({ alCerrar }) {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => llamar('caja_pendientes')
    .then(d => { setDatos(d); setError('') })
    .catch(fallo => setError(fallo.message)), [])
  useEffect(() => { cargar() }, [cargar])
  const dias = datos?.dias || []

  return (
    <section className="ce-bloque">
      <h4>Días pendientes</h4>
      {error && <AvisoError texto={error} alReintentar={cargar} />}
      {!datos && !error && <p role="status">Cargando días pendientes…</p>}
      {datos && !dias.length && <p className="ce-nota">No hay días pendientes de cierre.</p>}
      {dias.length > 0 && (
        <div className="table-container ce-tabla" role="region" aria-label="Días pendientes de cierre" tabIndex={0}>
          <table>
            <thead><tr><th>Día</th><th>Ventas</th><th>Sencillo</th><th>Conteos</th><th>Movimientos</th><th>Acción</th></tr></thead>
            <tbody>
              {dias.map(d => (
                <tr key={d.fecha}>
                  <td data-etiqueta="Día">{fechaCorta(d.fecha)}{d.en_curso && <> <span className="etiqueta-estado etiqueta-neutra">En curso</span></>}</td>
                  <td data-etiqueta="Ventas">{d.ventas}</td>
                  <td data-etiqueta="Sencillo">{d.con_apertura ? 'Registrado' : 'Falta'}</td>
                  <td data-etiqueta="Conteos">{d.conteos}</td>
                  <td data-etiqueta="Movimientos">{d.movimientos}</td>
                  <td data-etiqueta="Acción"><button type="button" className="ce-enlace" onClick={() => alCerrar(d.fecha)}>Ir a cerrar</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function ConsultaHistorial({ alVer }) {
  const [hasta, setHasta] = useState(hoyGuatemala)
  const [desde, setDesde] = useState(() => restarDias(hoyGuatemala(), 30))
  const [rango, setRango] = useState(null)
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const [cargando, setCargando] = useState(false)

  const buscar = useCallback((d, h) => {
    setCargando(true)
    return llamar('caja_historial', { p_desde: d || null, p_hasta: h || null })
      .then(r => { setDatos(r); setError(''); setRango([d, h]) })
      .catch(fallo => setError(fallo.message))
      .finally(() => setCargando(false))
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { buscar(desde, hasta) }, [buscar])

  function enviar(evento) {
    evento.preventDefault()
    if (desde && hasta && desde > hasta) return setError('La fecha inicial debe ser anterior a la final.')
    buscar(desde, hasta)
  }

  const cierres = datos?.cierres || []
  return (
    <section className="ce-bloque">
      <h4>Historial de cierres</h4>
      <form className="caja-rango" onSubmit={enviar} noValidate>
        <label className="ce-campo">Desde<input type="date" value={desde} onChange={e => setDesde(e.target.value)} /></label>
        <label className="ce-campo">Hasta<input type="date" value={hasta} onChange={e => setHasta(e.target.value)} /></label>
        <button type="submit" className="primary-button" disabled={cargando}>{cargando ? 'Buscando…' : 'Ver'}</button>
      </form>
      <p className="ce-nota">Hasta 62 días por consulta.</p>
      {error && <AvisoError texto={error} alReintentar={rango ? () => buscar(...rango) : null} />}
      {!datos && !error && <p role="status">Cargando historial…</p>}
      {datos && !cierres.length && <p className="ce-nota">No hay cierres confirmados en estas fechas.</p>}
      {cierres.length > 0 && (
        <div className="table-container ce-tabla" role="region" aria-label="Historial de cierres de caja" aria-busy={cargando} tabIndex={0}>
          <table>
            <thead><tr><th>Día</th><th>Esperado</th><th>Contado</th><th>Resultado</th><th>Sencillo</th><th>Confirmó</th><th>Acción</th></tr></thead>
            <tbody>
              {cierres.map(c => (
                <tr key={c.id}>
                  <td data-etiqueta="Día">
                    {fechaCorta(c.fecha)}
                    {c.con_posteriores && <> <span className="etiqueta-estado etiqueta-aviso">Cambios después</span></>}
                  </td>
                  <td data-etiqueta="Esperado" className="caja-monto">{moneda(c.esperado)}</td>
                  <td data-etiqueta="Contado" className="caja-monto">{moneda(c.contado)}</td>
                  <td data-etiqueta="Resultado"><span className="ce-celda-resultado"><EtiquetaResultado diferencia={c.diferencia} /></span></td>
                  <td data-etiqueta="Sencillo" className="caja-monto">{c.sencillo_inicial == null ? '—' : moneda(c.sencillo_inicial)}</td>
                  <td data-etiqueta="Confirmó">{c.confirmado_por || 'Sin nombre'}<small className="caja-detalle">{momento(c.confirmado_en)}</small></td>
                  <td data-etiqueta="Acción"><button type="button" className="ce-enlace" onClick={() => alVer(c.fecha)}>Ver detalle</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function ConsultaDetalle({ fecha, alVolver }) {
  const [datos, setDatos] = useState(null)
  const [error, setError] = useState('')
  const cargar = useCallback(() => llamar('caja_detalle', { p_fecha: fecha })
    .then(d => { setDatos(d); setError('') })
    .catch(fallo => setError(fallo.message)), [fecha])
  useEffect(() => { cargar() }, [cargar])

  return (
    <div className="ce-bloque">
      <p><button type="button" className="ce-enlace" onClick={alVolver}>← Volver a la consulta</button></p>
      <h4>Cierre del {fechaCorta(fecha)}</h4>
      {error && <AvisoError texto={error} alReintentar={cargar} />}
      {!datos && !error && <p role="status">Cargando detalle…</p>}
      {datos?.cierre && <DetalleDia datos={datos} />}
      {datos && !datos.cierre && <p className="ce-nota">Este día todavía no tiene cierre confirmado.</p>}
    </div>
  )
}
