// Tablas legibles en celulares: cada celda recibe el nombre de su columna (data-etiqueta)
// para que, en pantallas angostas, cada fila se muestre como tarjeta sin ocultar columnas
// ni botones. Solo agrega atributos al DOM; no cambia datos, cálculos ni acciones.
const CONTENEDORES = '.table-container > table, .promo-table-container > table'
const SIN_ETIQUETA = /^(acciones|opciones)$/i

function textoCabecera(th) {
  return (th.innerText || th.textContent || '').trim().replace(/\s+/g, ' ')
}

function etiquetarTabla(tabla) {
  const fila = tabla.tHead?.rows[0]
  if (!fila) return
  const columnas = []
  for (const th of fila.cells) {
    const texto = textoCabecera(th)
    for (let i = 0; i < (th.colSpan || 1); i++) columnas.push(texto)
  }
  const firma = columnas.join('|')
  if (tabla.dataset.tarjetas !== firma) {
    tabla.dataset.tarjetas = firma
    for (const tr of tabla.tBodies[0]?.rows || []) delete tr.dataset.etiquetada
  }
  for (const cuerpo of tabla.tBodies) {
    for (const tr of cuerpo.rows) {
      if (tr.dataset.etiquetada === String(tr.cells.length)) continue
      let posicion = 0
      for (const td of tr.cells) {
        const ancho = td.colSpan || 1
        if (ancho > 1 || tr.cells.length === 1) {
          td.dataset.completa = ''
        } else {
          const etiqueta = columnas[posicion] || ''
          if (etiqueta && !SIN_ETIQUETA.test(etiqueta)) td.dataset.etiqueta = etiqueta
          else delete td.dataset.etiqueta
        }
        posicion += ancho
      }
      tr.dataset.etiquetada = String(tr.cells.length)
    }
  }
}

export function iniciarTablasMoviles(raiz = document.body) {
  let pendiente = 0
  const revisar = () => {
    pendiente = 0
    for (const tabla of raiz.querySelectorAll(CONTENEDORES)) etiquetarTabla(tabla)
  }
  const observador = new MutationObserver(() => {
    if (!pendiente) pendiente = requestAnimationFrame(revisar)
  })
  observador.observe(raiz, { childList: true, subtree: true })
  revisar()
  return () => { observador.disconnect(); if (pendiente) cancelAnimationFrame(pendiente) }
}
