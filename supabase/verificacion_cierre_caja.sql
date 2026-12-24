-- Verificación de la migración 20261224100000 (cierre de caja diario).
-- Se ejecuta en Supabase > SQL Editor, una parte a la vez. No deja cambios:
-- las partes 2 y 3 terminan con un error a propósito que revierte todo lo que hicieron.
-- Este archivo no es una migración: no lo muevas a supabase/migrations.


-- =====================================================================
-- PARTE 1. Permisos. Copia desde aquí hasta el punto y coma y ejecuta.
-- Deben salir 41 filas y todas con ok = true (las que fallan salen arriba).
-- =====================================================================
SELECT tipo, nombre, ok
FROM (
  SELECT 'funcion ' || grupo AS tipo, firma AS nombre,
         CASE WHEN to_regprocedure(firma) IS NULL THEN false
              ELSE NOT has_function_privilege('anon', to_regprocedure(firma), 'EXECUTE')
                   AND has_function_privilege('authenticated', to_regprocedure(firma), 'EXECUTE') = (grupo = 'publica')
         END AS ok
  FROM (VALUES
    ('publica', 'public.caja_abrir(date,numeric,jsonb,uuid)'),
    ('publica', 'public.caja_corregir_apertura(uuid,numeric,jsonb,text)'),
    ('publica', 'public.caja_registrar_movimiento(date,text,numeric,text,uuid)'),
    ('publica', 'public.caja_anular_movimiento(uuid,text)'),
    ('publica', 'public.caja_corregir_movimiento(uuid,numeric,text,text,uuid)'),
    ('publica', 'public.caja_hoy()'),
    ('publica', 'public.caja_mis_movimientos(date,date)'),
    ('publica', 'public.caja_estado(date)'),
    ('publica', 'public.caja_contar(date,numeric,jsonb,text,uuid)'),
    ('publica', 'public.caja_confirmar(date,uuid,text,text,uuid)'),
    ('publica', 'public.caja_pendientes()'),
    ('publica', 'public.caja_historial(date,date)'),
    ('publica', 'public.caja_detalle(date)'),
    ('auxiliar', 'public.caja_bloquear_cambios()'),
    ('auxiliar', 'public.caja_dia_abierto()'),
    ('auxiliar', 'public.caja_aperturas_proteger()'),
    ('auxiliar', 'public.caja_movimientos_proteger()'),
    ('auxiliar', 'public.caja_fecha_hoy()'),
    ('auxiliar', 'public.caja_fecha_inicio()'),
    ('auxiliar', 'public.caja_inicio(date)'),
    ('auxiliar', 'public.caja_monto_valido(numeric,numeric)'),
    ('auxiliar', 'public.caja_denominaciones_total(jsonb)'),
    ('auxiliar', 'public.caja_usuario_activo()'),
    ('auxiliar', 'public.caja_es_admin()'),
    ('auxiliar', 'public.caja_exigir_usuario()'),
    ('auxiliar', 'public.caja_exigir_admin()'),
    ('auxiliar', 'public.caja_validar_fecha(date,boolean)'),
    ('auxiliar', 'public.caja_bloquear(date)'),
    ('auxiliar', 'public.caja_apertura_json(date)'),
    ('auxiliar', 'public.caja_movimientos_lista(date,date,uuid,boolean)'),
    ('auxiliar', 'public.caja_conteos_lista(date)'),
    ('auxiliar', 'public.caja_calculo(date)'),
    ('auxiliar', 'public.caja_huella(jsonb,uuid,jsonb)'),
    ('auxiliar', 'public.caja_situacion(date)'),
    ('auxiliar', 'public.caja_detalle_interno(date)')
  ) AS f(grupo, firma)
  UNION ALL
  SELECT 'tabla', t,
         CASE WHEN to_regclass(t) IS NULL THEN false
              ELSE NOT has_table_privilege('anon', to_regclass(t), 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
                   AND NOT has_table_privilege('authenticated', to_regclass(t), 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
                   AND (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = to_regclass(t))
         END
  FROM (VALUES ('public.caja_configuracion'), ('public.caja_aperturas'), ('public.caja_aperturas_cambios'),
               ('public.caja_movimientos'), ('public.caja_conteos'), ('public.caja_cierres')) AS x(t)
) AS r
ORDER BY ok, tipo, nombre;


-- =====================================================================
-- PARTE 2. Recepción. 1) Copia en Authentication > Users el UUID de una
-- cuenta de Recepción y pégalo en v_recep. 2) Copia desde DO hasta $$; y
-- ejecuta. 3) Sale como «ERROR: RESULTADO…»: es a propósito y revierte
-- todo. Busca las líneas FALLA. Las líneas AVISO no son errores.
-- =====================================================================
DO $$
DECLARE
  v_recep uuid := '00000000-0000-0000-0000-000000000000';  -- ← pega aquí el UUID de una cuenta de Recepción
  v_r text := '';
  v_hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  v_j jsonb;
  v_op1 uuid := gen_random_uuid();
  v_op2 uuid := gen_random_uuid();
  v_sql text;
  v_bien int := 0;
  v_admin_sql text[];
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_recep::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_recep, 'role', 'authenticated')::text, true);
  BEGIN
    IF to_regprocedure('public.caja_hoy()') IS NULL THEN
      RAISE EXCEPTION 'La migración del cierre de caja todavía no está aplicada: aplícala primero.';
    END IF;
    IF v_recep = '00000000-0000-0000-0000-000000000000' THEN
      RAISE EXCEPTION 'Falta pegar el UUID de la cuenta de Recepción.';
    END IF;
    IF NOT public.caja_usuario_activo() THEN
      RAISE EXCEPTION 'Ese UUID no es de un usuario activo del gimnasio.';
    END IF;
    IF public.caja_es_admin() THEN
      RAISE EXCEPTION 'Ese UUID es de Administración; usa uno de Recepción.';
    END IF;

    -- 1. Ver la caja de hoy
    v_j := public.caja_hoy();
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'es_admin')::boolean = false THEN 'OK    ' ELSE 'FALLA ' END
               || '1. caja_hoy reconoce a Recepción (es_admin = ' || coalesce(v_j->>'es_admin', '?') || ')';
    IF (v_j->>'cerrada')::boolean THEN
      v_r := v_r || E'\nAVISO 1b. Hoy ya está cerrado; algunos pasos darán AVISO.';
    END IF;

    -- 2. Abrir la caja de hoy y repetir la misma operación
    BEGIN
      v_j := public.caja_abrir(v_hoy, 100, NULL, v_op1);
      v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false AND (v_j->>'sencillo')::numeric = 100 THEN 'OK    ' ELSE 'FALLA ' END
                 || '2. Recepción abre la caja con 100 de sencillo';
      v_j := public.caja_abrir(v_hoy, 100, NULL, v_op1);
      v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean THEN 'OK    ' ELSE 'FALLA ' END
                 || '2b. Repetir la apertura no la duplica (ya = ' || coalesce(v_j->>'ya', '?') || ')';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM IN ('Ese día ya tiene apertura.', 'Ese día ya está cerrado.') THEN 'AVISO ' ELSE 'FALLA ' END
                 || '2. Apertura de hoy: ' || SQLERRM;
    END;

    -- 3. Registrar un gasto y repetir la misma operación
    BEGIN
      v_j := public.caja_registrar_movimiento(v_hoy, 'gasto', 10, 'Prueba de recepción', v_op2);
      v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false AND v_j->'movimiento'->>'origen' = 'recepcion' THEN 'OK    ' ELSE 'FALLA ' END
                 || '3. Gasto de Recepción con origen ' || coalesce(v_j->'movimiento'->>'origen', '?');
      v_j := public.caja_registrar_movimiento(v_hoy, 'gasto', 10, 'Prueba de recepción', v_op2);
      v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean THEN 'OK    ' ELSE 'FALLA ' END
                 || '3b. Repetir el gasto no lo duplica';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\nFALLA 3. Gasto de Recepción: ' || SQLERRM;
    END;

    -- 4. Recepción no registra en otro día
    BEGIN
      PERFORM public.caja_registrar_movimiento(v_hoy - 1, 'gasto', 10, 'Prueba de ayer', gen_random_uuid());
      v_r := v_r || E'\nFALLA 4. Recepción pudo registrar en el día de ayer';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Recepción solo puede registrar la caja de hoy.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '4. Ayer no se puede: ' || SQLERRM;
    END;

    -- 5. Recepción no puede usar nada de Administración
    v_admin_sql := ARRAY[
      format('SELECT public.caja_corregir_apertura(%L, 100, NULL, %L)', gen_random_uuid(), 'Motivo de prueba'),
      format('SELECT public.caja_anular_movimiento(%L, %L)', v_op2, 'Motivo de prueba'),
      format('SELECT public.caja_corregir_movimiento(%L, 5, %L, %L, %L)', v_op2, 'Prueba', 'Motivo de prueba', gen_random_uuid()),
      format('SELECT public.caja_estado(%L)', v_hoy),
      format('SELECT public.caja_contar(%L, 100, NULL, %L, %L)', v_hoy, 'Motivo de prueba', gen_random_uuid()),
      format('SELECT public.caja_confirmar(%L, %L, %L, %L, %L)', v_hoy, gen_random_uuid(), 'x', 'Prueba', gen_random_uuid()),
      'SELECT public.caja_pendientes()',
      'SELECT public.caja_historial(NULL, NULL)',
      format('SELECT public.caja_detalle(%L)', v_hoy)
    ];
    FOREACH v_sql IN ARRAY v_admin_sql LOOP
      BEGIN
        EXECUTE v_sql;
        v_r := v_r || E'\nFALLA 5. Recepción pudo ejecutar: ' || v_sql;
      EXCEPTION WHEN OTHERS THEN
        IF SQLERRM LIKE 'Solo Administración%' THEN
          v_bien := v_bien + 1;
        ELSE
          v_r := v_r || E'\nFALLA 5. Error distinto en ' || v_sql || ': ' || SQLERRM;
        END IF;
      END;
    END LOOP;
    v_r := v_r || E'\n' || CASE WHEN v_bien = 9 THEN 'OK    ' ELSE 'FALLA ' END
               || '5. Funciones de Administración bloqueadas para Recepción: ' || v_bien || ' de 9';

    -- 6. Recepción solo ve sus propios movimientos
    v_j := public.caja_hoy();
    v_r := v_r || E'\n' || CASE WHEN jsonb_array_length(v_j->'movimientos') > 0
                                 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'movimientos') e
                                                 WHERE (e->>'propio')::boolean IS NOT TRUE)
                               THEN 'OK    ' ELSE 'FALLA ' END
               || '6. caja_hoy muestra solo lo de Recepción (' || jsonb_array_length(v_j->'movimientos') || ' movimientos)';
    v_j := public.caja_mis_movimientos(NULL, NULL);
    v_r := v_r || E'\n' || CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'movimientos') e
                                                 WHERE (e->>'propio')::boolean IS NOT TRUE)
                               THEN 'OK    ' ELSE 'FALLA ' END
               || '6b. caja_mis_movimientos muestra solo lo propio';
  EXCEPTION WHEN OTHERS THEN
    v_r := v_r || E'\nERROR durante la prueba: ' || SQLERRM;
  END;
  RAISE EXCEPTION 'RESULTADO (todo se revirtió, nada quedó guardado):%', v_r;
END;
$$;


-- =====================================================================
-- PARTE 3. Administración. 1) Pega tu UUID de Administración en v_admin.
-- 2) Copia desde DO hasta $$; y ejecuta. 3) Sale como «ERROR: RESULTADO…»:
-- es a propósito y revierte todo, también el cierre de prueba. Busca FALLA.
-- Córrela antes de cerrar la caja de hoy de verdad.
-- =====================================================================
DO $$
DECLARE
  v_admin uuid := '00000000-0000-0000-0000-000000000000';  -- ← pega aquí tu UUID
  v_r text := '';
  v_hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  v_j jsonb;
  v_calc jsonb;
  v_ap_id uuid;
  v_sencillo numeric;
  v_m1 uuid := gen_random_uuid();
  v_m2 uuid := gen_random_uuid();
  v_m3 uuid := gen_random_uuid();
  v_m4 uuid := gen_random_uuid();
  v_m5 uuid := gen_random_uuid();
  v_c1 uuid := gen_random_uuid();
  v_c2 uuid := gen_random_uuid();
  v_cf uuid := gen_random_uuid();
  v_esperado numeric;
  v_contado2 numeric;
  v_huella text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  BEGIN
    IF to_regprocedure('public.caja_hoy()') IS NULL THEN
      RAISE EXCEPTION 'La migración del cierre de caja todavía no está aplicada: aplícala primero.';
    END IF;
    IF NOT public.caja_es_admin() THEN
      RAISE EXCEPTION 'El UUID pegado no es de una cuenta de Administración.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = v_hoy) THEN
      RAISE EXCEPTION 'Hoy ya está cerrado: esta prueba necesita un día sin cerrar.';
    END IF;

    -- 1. Apertura
    BEGIN
      PERFORM public.caja_abrir(v_hoy, 150, '{"100":1}'::jsonb, gen_random_uuid());
      v_r := v_r || E'\nFALLA 1. Aceptó 150 con un solo billete de 100';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'El total no coincide con los billetes y monedas.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '1. Billetes que no cuadran: ' || SQLERRM;
    END;
    v_j := public.caja_hoy()->'apertura';
    IF v_j IS NULL OR v_j = 'null'::jsonb THEN
      v_j := public.caja_abrir(v_hoy, 100, '{"100":1}'::jsonb, gen_random_uuid());
      v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false AND (v_j->>'sencillo')::numeric = 100 THEN 'OK    ' ELSE 'FALLA ' END
                 || '1b. Apertura con un billete de 100';
    ELSE
      v_r := v_r || E'\nAVISO 1b. Hoy ya tenía apertura; se usa esa.';
    END IF;
    v_ap_id := (v_j->>'id')::uuid;
    v_sencillo := (v_j->>'sencillo')::numeric;

    BEGIN
      PERFORM public.caja_corregir_apertura(v_ap_id, v_sencillo + 1, NULL, NULL);
      v_r := v_r || E'\nFALLA 1c. Corrigió la apertura sin motivo';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM LIKE 'Escribe el motivo de la corrección%' THEN 'OK    ' ELSE 'FALLA ' END
                 || '1c. Corregir sin motivo: ' || SQLERRM;
    END;
    v_j := public.caja_corregir_apertura(v_ap_id, v_sencillo + 1, NULL, 'Corrección de prueba');
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'sin_cambio')::boolean = false AND (v_j->>'sencillo')::numeric = v_sencillo + 1
                                     AND (v_j->>'corregida')::boolean THEN 'OK    ' ELSE 'FALLA ' END
               || '1d. Corregir el sencillo con motivo (' || coalesce(v_j->>'sencillo', '?') || ')';
    v_sencillo := v_sencillo + 1;
    v_j := public.caja_corregir_apertura(v_ap_id, v_sencillo, NULL, 'Corrección de prueba');
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'sin_cambio')::boolean THEN 'OK    ' ELSE 'FALLA ' END
               || '1e. Corregir con el mismo valor no cambia nada';

    -- 2. Gasto, anulación con motivo y reintentos
    v_j := public.caja_registrar_movimiento(v_hoy, 'gasto', 10, 'Gasto de prueba', v_m1);
    v_r := v_r || E'\n' || CASE WHEN v_j->'movimiento'->>'origen' = 'administracion'
                                     AND (v_j->'movimiento'->>'posterior_al_cierre')::boolean = false THEN 'OK    ' ELSE 'FALLA ' END
               || '2. Gasto de Administración con origen ' || coalesce(v_j->'movimiento'->>'origen', '?');
    BEGIN
      PERFORM public.caja_anular_movimiento(v_m1, NULL);
      v_r := v_r || E'\nFALLA 2b. Anuló sin motivo';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM LIKE 'Escribe el motivo de la anulación%' THEN 'OK    ' ELSE 'FALLA ' END
                 || '2b. Anular sin motivo: ' || SQLERRM;
    END;
    v_j := public.caja_anular_movimiento(v_m1, 'Anulación de prueba');
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false THEN 'OK    ' ELSE 'FALLA ' END || '2c. Anular con motivo';
    v_j := public.caja_anular_movimiento(v_m1, 'Anulación de prueba');
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean THEN 'OK    ' ELSE 'FALLA ' END || '2d. Repetir la anulación no hace nada';
    BEGIN
      PERFORM public.caja_anular_movimiento(v_m1, 'Otro motivo distinto');
      v_r := v_r || E'\nFALLA 2e. Anuló dos veces con otro motivo';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Ese movimiento ya está anulado.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '2e. Anular otra vez con otro motivo: ' || SQLERRM;
    END;
    BEGIN
      PERFORM public.caja_corregir_movimiento(v_m1, 12, 'Gasto de prueba', 'Motivo de prueba', gen_random_uuid());
      v_r := v_r || E'\nFALLA 2f. Corrigió un movimiento anulado';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM LIKE 'Ese movimiento ya está anulado; no se puede corregir.%' THEN 'OK    ' ELSE 'FALLA ' END
                 || '2f. Corregir uno anulado: ' || SQLERRM;
    END;

    -- 3. Depósito y corrección
    PERFORM public.caja_registrar_movimiento(v_hoy, 'deposito', 20, 'Depósito de prueba', v_m2);
    BEGIN
      PERFORM public.caja_corregir_movimiento(v_m2, 20, 'Depósito de prueba', 'Motivo de prueba', gen_random_uuid());
      v_r := v_r || E'\nFALLA 3. Guardó una corrección sin cambios';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'No hay cambios para guardar.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '3. Corrección sin cambios: ' || SQLERRM;
    END;
    v_j := public.caja_corregir_movimiento(v_m2, 25, 'Depósito de prueba', 'Corrección de prueba', v_m3);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false AND (v_j->>'corrige_a')::uuid = v_m2
                                     AND (SELECT m.anulado_en IS NOT NULL FROM public.caja_movimientos m WHERE m.id = v_m2)
                               THEN 'OK    ' ELSE 'FALLA ' END
               || '3b. Corregir el depósito a 25 anula el original y crea el nuevo';
    v_j := public.caja_corregir_movimiento(v_m2, 25, 'Depósito de prueba', 'Corrección de prueba', v_m3);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean THEN 'OK    ' ELSE 'FALLA ' END || '3c. Repetir la corrección no la duplica';

    -- 4. Fechas y consultas antes del cierre
    BEGIN
      PERFORM public.caja_registrar_movimiento(v_hoy + 1, 'gasto', 5, 'Gasto de mañana', gen_random_uuid());
      v_r := v_r || E'\nFALLA 4. Registró un gasto de mañana';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM LIKE 'Esa fecha está fuera del cierre de caja%' THEN 'OK    ' ELSE 'FALLA ' END
                 || '4. Gasto de mañana: ' || SQLERRM;
    END;
    BEGIN
      PERFORM public.caja_detalle(v_hoy);
      v_r := v_r || E'\nFALLA 4b. Mostró el detalle de un día sin cerrar';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Ese día no está cerrado.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '4b. Detalle de hoy sin cerrar: ' || SQLERRM;
    END;

    -- 5. Nadie borra ni cambia movimientos o aperturas por fuera
    PERFORM public.caja_registrar_movimiento(v_hoy, 'gasto', 1, 'Gasto chico de prueba', v_m4);
    BEGIN
      UPDATE public.caja_movimientos SET monto = 2 WHERE id = v_m4;
      v_r := v_r || E'\nFALLA 5. Se pudo cambiar el monto de un movimiento';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Un movimiento de caja solo se puede anular.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '5. Cambiar el monto por fuera: ' || SQLERRM;
    END;
    BEGIN
      DELETE FROM public.caja_movimientos WHERE id = v_m4;
      v_r := v_r || E'\nFALLA 5b. Se pudo borrar un movimiento';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM LIKE 'Los movimientos de caja no se borran%' THEN 'OK    ' ELSE 'FALLA ' END
                 || '5b. Borrar un movimiento: ' || SQLERRM;
    END;
    BEGIN
      DELETE FROM public.caja_aperturas WHERE fecha = v_hoy;
      v_r := v_r || E'\nFALLA 5c. Se pudo borrar la apertura';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'La apertura de caja no se puede borrar.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '5c. Borrar la apertura: ' || SQLERRM;
    END;

    -- 6. Conteo a ciegas y recuento
    v_j := public.caja_estado(v_hoy);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'a_ciegas')::boolean AND NOT (v_j ? 'esperado') THEN 'OK    '
                                ELSE 'AVISO ' END
               || '6. Antes de contar no se ve el esperado (a ciegas = ' || coalesce(v_j->>'a_ciegas', '?') || ')';
    v_j := public.caja_contar(v_hoy, 500, NULL, 'Primer conteo de prueba', v_c1);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false AND (v_j->'conteo'->>'id')::uuid = v_c1 THEN 'OK    ' ELSE 'FALLA ' END
               || '6b. Primer conteo de 500';
    v_j := public.caja_contar(v_hoy, 500, NULL, 'Primer conteo de prueba', v_c1);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean THEN 'OK    ' ELSE 'FALLA ' END || '6c. Repetir el conteo no lo duplica';
    BEGIN
      PERFORM public.caja_contar(v_hoy, 400, NULL, NULL, gen_random_uuid());
      v_r := v_r || E'\nFALLA 6d. Volvió a contar sin motivo';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM LIKE 'Para volver a contar escribe el motivo%' THEN 'OK    ' ELSE 'FALLA ' END
                 || '6d. Recontar sin motivo: ' || SQLERRM;
    END;
    BEGIN
      PERFORM public.caja_contar(v_hoy, 400, '{"100":1}'::jsonb, 'Motivo de prueba', gen_random_uuid());
      v_r := v_r || E'\nFALLA 6e. Aceptó un conteo con billetes que no cuadran';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'El total no coincide con los billetes y monedas.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '6e. Conteo que no cuadra: ' || SQLERRM;
    END;
    v_esperado := (v_j->>'esperado')::numeric;
    v_contado2 := greatest(v_esperado, 0) + 7.50;
    v_j := public.caja_contar(v_hoy, v_contado2, NULL, 'Recuento de prueba', v_c2);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false AND (v_j->'conteo'->>'id')::uuid = v_c2
                                     AND (v_j->'conteo'->>'numero')::int >= 2 THEN 'OK    ' ELSE 'FALLA ' END
               || '6f. Recuento con motivo (conteo número ' || coalesce(v_j->'conteo'->>'numero', '?') || ')';

    -- 7. El cálculo: sencillo aparte, anulados fuera
    v_calc := v_j->'calculo';
    v_huella := v_j->>'huella';
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'esperado')::numeric =
                                     (v_calc->>'ventas_efectivo')::numeric + (v_calc->>'membresias_efectivo')::numeric
                                     - (v_calc->>'gastos')::numeric - (v_calc->>'depositos')::numeric
                               THEN 'OK    ' ELSE 'FALLA ' END
               || '7. Esperado = efectivo de ventas y membresías − gastos − depósitos (' || coalesce(v_j->>'esperado', '?') || ')';
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'diferencia')::numeric = v_contado2 - v_esperado
                                     AND (v_j->>'sencillo_inicial')::numeric = v_sencillo THEN 'OK    ' ELSE 'FALLA ' END
               || '7b. Diferencia = contado − esperado, sin sumar el sencillo (' || coalesce(v_j->>'diferencia', '?') || ')';
    v_r := v_r || E'\n' || CASE WHEN v_calc->'movimientos' @> jsonb_build_array(jsonb_build_object('id', v_m3))
                                     AND v_calc->'movimientos' @> jsonb_build_array(jsonb_build_object('id', v_m4))
                                     AND NOT v_calc->'movimientos' @> jsonb_build_array(jsonb_build_object('id', v_m1))
                                     AND NOT v_calc->'movimientos' @> jsonb_build_array(jsonb_build_object('id', v_m2))
                               THEN 'OK    ' ELSE 'FALLA ' END
               || '7c. El cálculo cuenta los movimientos vigentes y deja fuera los anulados';
    v_r := v_r || E'\n' || CASE WHEN (v_calc->'felynx'->>'informativo')::boolean THEN 'OK    ' ELSE 'FALLA ' END
               || '7d. Felynx va aparte, solo informativo';

    -- 8. Confirmaciones que no deben cerrar
    v_j := public.caja_confirmar(v_hoy, v_c2, 'x', 'Diferencia de prueba', gen_random_uuid());
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'cambio')::boolean AND NOT (v_j->>'cerrada')::boolean THEN 'OK    ' ELSE 'FALLA ' END
               || '8. Con una huella vieja no cierra y avisa que algo cambió';
    v_j := public.caja_confirmar(v_hoy, v_c1, v_huella, 'Diferencia de prueba', gen_random_uuid());
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'cambio')::boolean AND NOT (v_j->>'cerrada')::boolean THEN 'OK    ' ELSE 'FALLA ' END
               || '8b. Con un conteo viejo no cierra';
    BEGIN
      PERFORM public.caja_confirmar(v_hoy, v_c2, v_huella, NULL, gen_random_uuid());
      v_r := v_r || E'\nFALLA 8c. Cerró con diferencia y sin explicación';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM LIKE 'Explica la diferencia%' THEN 'OK    ' ELSE 'FALLA ' END
                 || '8c. Diferencia sin explicación: ' || SQLERRM;
    END;

    -- 9. Cierre del día
    v_j := public.caja_confirmar(v_hoy, v_c2, v_huella, 'Diferencia de prueba', v_cf);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'cerrada')::boolean AND (v_j->>'ya')::boolean = false
                                     AND (v_j->'cierre'->>'contado')::numeric = v_contado2
                                     AND (v_j->'cierre'->>'esperado')::numeric = v_esperado
                                     AND (v_j->'cierre'->>'diferencia')::numeric = v_contado2 - v_esperado
                                     AND (v_j->'cierre'->>'sencillo_inicial')::numeric = v_sencillo
                                     AND v_j->'cierre'->>'huella' = v_huella
                               THEN 'OK    ' ELSE 'FALLA ' END
               || '9. Cierre confirmado con su copia y su huella';
    v_j := public.caja_confirmar(v_hoy, v_c2, v_huella, 'Diferencia de prueba', v_cf);
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean THEN 'OK    ' ELSE 'FALLA ' END || '9b. Repetir el cierre no lo duplica';
    BEGIN
      PERFORM public.caja_confirmar(v_hoy, v_c2, v_huella, 'Diferencia de prueba', gen_random_uuid());
      v_r := v_r || E'\nFALLA 9c. Cerró el mismo día dos veces';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Ese día ya está cerrado.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '9c. Segundo cierre: ' || SQLERRM;
    END;

    -- 10. Con el día cerrado
    BEGIN
      PERFORM public.caja_corregir_apertura(v_ap_id, v_sencillo + 1, NULL, 'Motivo de prueba');
      v_r := v_r || E'\nFALLA 10. Corrigió la apertura de un día cerrado';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Ese día ya está cerrado; la apertura ya no se corrige.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '10. Corregir la apertura cerrada: ' || SQLERRM;
    END;
    BEGIN
      PERFORM public.caja_anular_movimiento(v_m3, 'Motivo de prueba');
      v_r := v_r || E'\nFALLA 10b. Anuló un movimiento que ya estaba en el cierre';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Ese día ya está cerrado; el movimiento quedó en el cierre.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '10b. Anular algo ya cerrado: ' || SQLERRM;
    END;
    v_j := public.caja_registrar_movimiento(v_hoy, 'gasto', 3, 'Gasto después del cierre', v_m5);
    v_r := v_r || E'\n' || CASE WHEN (v_j->'movimiento'->>'posterior_al_cierre')::boolean THEN 'OK    ' ELSE 'FALLA ' END
               || '10c. Un gasto nuevo queda marcado como posterior al cierre';
    v_j := public.caja_anular_movimiento(v_m5, 'Anulación de prueba');
    v_r := v_r || E'\n' || CASE WHEN (v_j->>'ya')::boolean = false THEN 'OK    ' ELSE 'FALLA ' END
               || '10d. El gasto posterior sí se puede anular';
    BEGIN
      PERFORM public.caja_contar(v_hoy, 10, NULL, 'Motivo de prueba', gen_random_uuid());
      v_r := v_r || E'\nFALLA 10e. Contó en un día cerrado';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Ese día ya está cerrado.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '10e. Contar en día cerrado: ' || SQLERRM;
    END;
    BEGIN
      PERFORM public.caja_abrir(v_hoy, 100, '{"100":1}'::jsonb, gen_random_uuid());
      v_r := v_r || E'\nFALLA 10f. Abrió un día cerrado';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Ese día ya está cerrado.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '10f. Abrir un día cerrado: ' || SQLERRM;
    END;

    -- 11. Pendientes, detalle e historial
    v_j := public.caja_pendientes();
    v_r := v_r || E'\n' || CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_j->'dias') e
                                                 WHERE (e->>'fecha')::date = v_hoy) THEN 'OK    ' ELSE 'FALLA ' END
               || '11. Hoy ya no sale en pendientes (' || jsonb_array_length(v_j->'dias') || ' días pendientes)';
    v_j := public.caja_detalle(v_hoy);
    v_r := v_r || E'\n' || CASE WHEN (v_j->'posteriores'->>'hay')::boolean AND v_j->'cierre'->>'huella' = v_huella
                                     AND jsonb_array_length(v_j->'conteos') >= 2 THEN 'OK    ' ELSE 'FALLA ' END
               || '11b. El detalle muestra el cierre, los conteos y lo posterior';
    v_j := public.caja_historial(v_hoy, v_hoy);
    v_r := v_r || E'\n' || CASE WHEN jsonb_array_length(v_j->'cierres') = 1
                                     AND (v_j->'cierres'->0->>'con_posteriores')::boolean THEN 'OK    ' ELSE 'FALLA ' END
               || '11c. El historial trae el cierre de hoy';

    -- 12. Un cierre y sus conteos no se cambian ni se borran
    BEGIN
      UPDATE public.caja_cierres SET explicacion = 'Cambio indebido' WHERE fecha = v_hoy;
      v_r := v_r || E'\nFALLA 12. Se pudo cambiar el cierre';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Este registro de caja no se puede modificar ni borrar.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '12. Cambiar el cierre: ' || SQLERRM;
    END;
    BEGIN
      DELETE FROM public.caja_cierres WHERE fecha = v_hoy;
      v_r := v_r || E'\nFALLA 12b. Se pudo borrar el cierre';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Este registro de caja no se puede modificar ni borrar.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '12b. Borrar el cierre: ' || SQLERRM;
    END;
    BEGIN
      UPDATE public.caja_conteos SET contado = 1 WHERE id = v_c1;
      v_r := v_r || E'\nFALLA 12c. Se pudo cambiar un conteo';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Este registro de caja no se puede modificar ni borrar.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '12c. Cambiar un conteo: ' || SQLERRM;
    END;
    BEGIN
      DELETE FROM public.caja_conteos WHERE id = v_c1;
      v_r := v_r || E'\nFALLA 12d. Se pudo borrar un conteo';
    EXCEPTION WHEN OTHERS THEN
      v_r := v_r || E'\n' || CASE WHEN SQLERRM = 'Este registro de caja no se puede modificar ni borrar.' THEN 'OK    ' ELSE 'FALLA ' END
                 || '12d. Borrar un conteo: ' || SQLERRM;
    END;
  EXCEPTION WHEN OTHERS THEN
    v_r := v_r || E'\nERROR durante la prueba: ' || SQLERRM;
  END;
  RAISE EXCEPTION 'RESULTADO (todo se revirtió, nada quedó guardado):%', v_r;
END;
$$;
