// Diccionario limitado a apellidos de uso común. Las palabras no listadas se conservan.
const apellidos = new Map(Object.entries({
  alvarez: 'Álvarez', benitez: 'Benítez', caceres: 'Cáceres', cardenas: 'Cárdenas',
  davila: 'Dávila', diaz: 'Díaz', dominguez: 'Domínguez', fernandez: 'Fernández',
  garcia: 'García', gomez: 'Gómez', gonzalez: 'González', hernandez: 'Hernández',
  jimenez: 'Jiménez', lopez: 'López', marin: 'Marín', martinez: 'Martínez',
  mendez: 'Méndez', mendez: 'Méndez', munoz: 'Muñoz', nunez: 'Núñez',
  perez: 'Pérez', ramirez: 'Ramírez', rodriguez: 'Rodríguez', sanchez: 'Sánchez',
  vasquez: 'Vásquez', velasquez: 'Velásquez'
}))
export function corregirApellidosConocidos(nombre = '') {
  return nombre.replace(/[^\s'-]+/gu, palabra => {
    const clave = palabra.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-GT')
    const canonico = apellidos.get(clave)
    return canonico ? canonico[0] + canonico.slice(1).toLocaleLowerCase('es-GT') : palabra
  })
}
export function compararNombresSinTildes(nombre = '') {
  return corregirApellidosConocidos(nombre).normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es-GT')
}
