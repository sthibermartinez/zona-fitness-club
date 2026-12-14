# Accesorios fitness: cómo publicarlo

Esta rama agrega al panel la venta de accesorios de Felynx. No cambia los cobros, la caja ni los reportes del gimnasio. **Nada de esto está aplicado en producción.**

## Qué incluye

- `src/PanelInstructores.jsx`: botón **Accesorios fitness**.
- `src/FelynxInstructor.jsx` y `src/Felynx.css`: catálogo, venta e historial del instructor.
- `src/CajaTurno.jsx`: sección **Ventas Felynx** para el administrador, sin sumarse a la caja.
- `supabase/migrations/*felynx*.sql`: tres archivos con tablas y funciones propias.

No incluye el envío de guías por WhatsApp.

## Orden para publicar

La base de datos va primero. Si el panel se publica antes, el apartado mostrará un error de catálogo.

1. Hacer un respaldo de la base de datos del gimnasio.
2. Ejecutar la revisión de abajo. Solo lee datos.
3. En Supabase → SQL Editor, ejecutar los tres archivos completos, uno por uno y en este orden:
   1. `20261212120000_felynx_tienda.sql`
   2. `20261213190000_felynx_pedidos_guias.sql`
   3. `20261213220000_felynx_guia_tipo_entrega.sql`

   Si uno da error, detenerse. Cada archivo se deshace solo cuando falla.
4. Unir la rama `accesorios-fitness` con `main` y subirla.
5. Comprobar el panel con una cuenta de instructor y la caja con la de administración.

## Revisión antes de empezar

```sql
SELECT
  (SELECT nombre_completo || ' · ' || rol || ' · activo: ' || activo
     FROM public.perfiles
    WHERE id = '957283e7-1a4b-46b9-a1dd-81b941b10a92') AS propietaria_de_felynx,
  (SELECT data_type FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'turnos' AND column_name = 'id') AS tipo_turno,
  EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AS tiene_pg_cron,
  to_regclass('public.felynx_productos') IS NULL AS felynx_sin_instalar;
```

Debe mostrar a la persona correcta como `admin` y `activo: true`, `bigint`, `true` y `true`. Si la propietaria sale vacía o es otra persona, no continuar: esa cuenta es la única que podrá administrar Felynx.

## Cuidados

- **Efectivo:** lo cobrado por accesorios no entra en el cierre de caja. Hay que guardarlo aparte o anotarlo en «Otros movimientos netos».
- **WhatsApp:** las guías guardadas con permiso del cliente quedan en espera aunque el envío no esté activo. Revisar esa lista antes de activarlo para no mandar mensajes atrasados.

## Si hay que quitarlo

Basta con volver a la versión anterior del panel. Las tablas de Felynx pueden quedarse: el gimnasio no las usa. No borrarlas si ya tienen ventas o pedidos.
