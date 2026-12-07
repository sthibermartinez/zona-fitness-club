export function normalizarBusqueda(texto = '') {
  return texto.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-GT').trim()
}
