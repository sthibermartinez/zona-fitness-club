# Historial de cambios de Zona Fitness Club

## Diciembre de 2026 · Vencimiento a medianoche

La fecha de vencimiento es el **primer día sin cobertura**. Antes, la comparación incluía ese día y permitía una entrada adicional. La fecha de referencia es la del gimnasio en `America/Guatemala`, independientemente del dispositivo.

Una mensualidad del 20 de noviembre vence a las 00:00 del 20 de diciembre. Si se renueva para ese día, el nuevo período comienza el 20 de diciembre y vence el 20 de enero. Se usa la fecha de vencimiento de la ficha, que puede diferir del aniversario del pago si hubo una renovación anticipada o un ajuste de calendario.

### Implementación

- `src/vigenciaMembresia.js` compara fechas ISO con `vencimiento > hoy`. Recepción comprueba la fecha incluso si una búsqueda anterior devolvió `vigente: true`. Se conservan los estados inactivo y pendiente.
- `src/useFechaGuatemala.js` reutiliza `fechaGuatemala` de `src/reglasPrecios.js`. React actualiza la fecha a medianoche y al recuperar el foco o la visibilidad de la pestaña.
- `src/App.jsx` aplica la regla en listados, contadores, filtros, recordatorios y renovaciones. `src/PanelInstructores.jsx` actualiza la búsqueda y vuelve a validar antes de solicitar una asistencia.
- `supabase/migrations/20261221100000_vencimiento_medianoche.sql` ajusta las funciones PostgreSQL de búsqueda, visita, renovación y edición de vigencia. La función `registrar_asistencia(text)` comprueba directamente si el vencimiento es menor o igual a la fecha de Guatemala. Su definición completa está en el esquema base de producción. Se conserva la lógica de permisos y turnos.
- La renovación anticipada puede empezar el día del vencimiento anterior. Las quincenas nuevas o recalculadas vencen 15 días después del inicio para cubrir 15 días completos. Las quincenas existentes conservan su fecha guardada y dejan de cubrir ese día. La migración no reescribe fichas, pagos ni asistencias.

### Verificación local

- `node --test tests/vigenciaMembresia.test.js` pasó las cuatro pruebas de medianoche, estados de recepción, renovación y duración de planes.
- `npm run build` compiló con avisos sobre importaciones CSS y tamaño del paquete. `npm run lint` informó advertencias.
- Con Playwright y Chrome, un turno y una búsqueda simulados en anchos de 390 y 1366 píxeles, la ficha abierta pasó de vigente a vencida sin recargar. Se ocultó el botón de asistencia y se ofreció renovar.
- En PostgreSQL temporal con PGlite, datos ficticios y servicios de autenticación y caja simulados, se reprodujo la búsqueda incorrecta. Tras aplicar la migración se comprobó el bloqueo de entradas vencidas, la entrada vigente, la visita pagada y las cotizaciones de renovación normal y anticipada. Se probó también una segunda ejecución de la migración.

### Aplicación en producción

Se aplicó únicamente la migración de vencimiento con Supabase CLI y `db query --remote --file`. Se verificaron en modo de solo lectura las cinco funciones antes y después del cambio. La migración usa `pg_get_functiondef` para conservar firmas y permisos. Si una instalación tiene una versión distinta de la esperada, la transacción se cancela para permitir la revisión de las definiciones.

En las pruebas locales se simuló la función de asistencia del esquema base usando su comparación original. En producción no se registraron asistencias, renovaciones ni cobros de prueba.
