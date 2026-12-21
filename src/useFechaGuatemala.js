import { useEffect, useState } from 'react'
import { fechaGuatemala } from './reglasPrecios'

export function useFechaGuatemala() {
  const [hoy, setHoy] = useState(fechaGuatemala)

  useEffect(() => {
    let temporizador
    function sincronizar() {
      clearTimeout(temporizador)
      const ahora = new Date()
      const dia = fechaGuatemala(ahora)
      setHoy(dia)
      // Guatemala usa UTC-6 todo el año.
      const medianoche = Date.parse(dia + 'T00:00:00-06:00') + 86400000
      temporizador = setTimeout(sincronizar, medianoche - ahora.getTime())
    }
    sincronizar()
    document.addEventListener('visibilitychange', sincronizar)
    window.addEventListener('focus', sincronizar)
    return () => {
      clearTimeout(temporizador)
      document.removeEventListener('visibilitychange', sincronizar)
      window.removeEventListener('focus', sincronizar)
    }
  }, [])
  return hoy
}
