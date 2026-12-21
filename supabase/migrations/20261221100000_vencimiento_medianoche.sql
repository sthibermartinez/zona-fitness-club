BEGIN;

-- La fecha de vencimiento es el primer día sin cobertura. Conservar firmas,
-- permisos y reglas de caja de las funciones instaladas. Si su código difiere
-- del esperado, cancelar toda la migración para revisar la versión instalada.
DO $migracion$
DECLARE
  renovar regprocedure := 'public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid,boolean)'::regprocedure;
  cambio record;
  definicion text;
BEGIN
  FOR cambio IN SELECT * FROM (VALUES
    ('public.buscar_clientes(text)'::regprocedure,
      'v.activo AND v.fecha IS NOT NULL AND v.fecha >= hoy',
      'v.activo AND v.fecha IS NOT NULL AND v.fecha > hoy'),
    ('public.registrar_asistencia(text)'::regprocedure,
      'if v_venc is null or v_venc < v_hoy then',
      'if v_venc is null or v_venc <= v_hoy then'),
    ('public.cobrar_visita_cliente_vencido(uuid,bigint,text)'::regprocedure,
      'vencimiento >= hoy and not ya_asistio_con_membresia',
      'vencimiento > hoy and not ya_asistio_con_membresia'),
    (renovar,
      $antes$ELSIF vence IS NULL OR vence > hoy
      OR (vence = hoy AND (p_tipo IS DISTINCT FROM 'Mensual' OR ficha->>'tipo' IS DISTINCT FROM 'Mensual')) THEN$antes$,
      'ELSIF vence IS NULL OR vence > hoy THEN'),
    (renovar, 'AND vence >= hoy THEN vence + 1 ELSE hoy END',
      'AND vence > hoy THEN vence ELSE hoy END'),
    -- Con un límite exclusivo, una quincena abarca los días 0 a 14.
    (renovar, 'fin := inicio + 14;', 'fin := inicio + 15;'),
    ('public.editar_vigencia_recibo_recepcion(uuid,date,date,date)'::regprocedure,
      $antes$WHEN 'Quincenal' THEN p_inicio+14$antes$,
      $despues$WHEN 'Quincenal' THEN p_inicio+15$despues$)
  ) AS cambios(firma, anterior, nuevo)
  LOOP
    cambio.anterior := replace(cambio.anterior, E'\r\n', E'\n');
    definicion := replace(pg_get_functiondef(cambio.firma), E'\r\n', E'\n');
    IF strpos(definicion, cambio.anterior) = 0 THEN
      IF strpos(definicion, cambio.nuevo) > 0 THEN CONTINUE; END IF;
      RAISE EXCEPTION 'Revisar la versión instalada de % antes de migrar la vigencia.', cambio.firma;
    END IF;
    EXECUTE replace(definicion, cambio.anterior, cambio.nuevo);
  END LOOP;
END;
$migracion$;

COMMIT;
