import { useCallback, useEffect, useRef, useState } from 'react'

// Notificaciones breves de confirmación ("Cambios guardados").
export function useNotificaciones() {
  const [notificaciones, setNotificaciones] = useState([])
  const temporizadores = useRef(new Set())

  useEffect(() => {
    const activos = temporizadores.current
    return () => { activos.forEach(clearTimeout); activos.clear() }
  }, [])

  const programar = useCallback((funcion, ms) => {
    const id = setTimeout(() => { temporizadores.current.delete(id); funcion() }, ms)
    temporizadores.current.add(id)
  }, [])

  const notificar = useCallback((texto, tipo = 'exito') => {
    if (!texto) return
    const id = crypto.randomUUID()
    setNotificaciones(actuales => [...actuales.slice(-2), { id, texto, tipo, estado: 'entrando' }])
    // Un cuadro después de montar pasa a "visible" para que la transición se ejecute.
    requestAnimationFrame(() => requestAnimationFrame(() =>
      setNotificaciones(actuales => actuales.map(item => item.id === id ? { ...item, estado: 'visible' } : item))))
    programar(() => setNotificaciones(actuales => actuales.map(item => item.id === id ? { ...item, estado: 'saliendo' } : item)), 3200)
    programar(() => setNotificaciones(actuales => actuales.filter(item => item.id !== id)), 3500)
  }, [programar])

  return { notificaciones, notificar }
}
