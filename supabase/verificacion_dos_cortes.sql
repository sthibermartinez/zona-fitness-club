-- Verificación de la migración 20261223200000 (dos cortes diarios).
-- Se ejecuta en Supabase > SQL Editor, una parte a la vez. No deja cambios:
-- la parte C termina con un error a propósito que revierte todo lo que hizo.
-- Este archivo no es una migración: no lo muevas a supabase/migrations.

-- ============================================================================
-- A. ANTES de aplicar (solo lectura)
-- ============================================================================

-- A1. Ventas con hora de cobro desde el 23/12. Esperado: desde_23_dic > 0 y sin_hora = 0.
SELECT count(*) FILTER (WHERE cobrada_en >= (DATE '2026-12-23' + TIME '00:00') AT TIME ZONE 'America/Guatemala') AS desde_23_dic,
       count(*) FILTER (WHERE cobrada_en IS NULL) AS sin_hora,
       min(cobrada_en AT TIME ZONE 'America/Guatemala')
         FILTER (WHERE cobrada_en >= (DATE '2026-12-23' + TIME '00:00') AT TIME ZONE 'America/Guatemala') AS primera,
       max(cobrada_en AT TIME ZONE 'America/Guatemala') AS ultima
FROM public.ventas;

-- A2. Turnos del 23/12 (contexto para pendientes).
SELECT numero, estado, cerrado_en AT TIME ZONE 'America/Guatemala' AS cerrado_gt
FROM public.turnos WHERE fecha = DATE '2026-12-23' ORDER BY numero;

-- ============================================================================
-- B. DESPUÉS de aplicar: permisos por rol (solo lectura)
-- Esperado: columna ok = true en todas las filas. Si las públicas salen con
-- existe = false, la migración todavía no está aplicada.
-- ============================================================================
SELECT grupo, firma, existe, anon, authenticated,
       CASE WHEN NOT existe THEN grupo = 'antigua'
            ELSE NOT anon AND authenticated = (grupo = 'publica') END AS ok
FROM (
  SELECT grupo, firma, to_regprocedure(firma) IS NOT NULL AS existe,
         coalesce(has_function_privilege('anon', to_regprocedure(firma), 'EXECUTE'), false) AS anon,
         coalesce(has_function_privilege('authenticated', to_regprocedure(firma), 'EXECUTE'), false) AS authenticated
  FROM (VALUES
  ('publica', 'public.cierre_efectivo_pendientes()'),
  ('publica', 'public.cierre_efectivo_estado(date,text)'),
  ('publica', 'public.cierre_efectivo_anotar(uuid,date,text,text,numeric,text,uuid)'),
  ('publica', 'public.cierre_efectivo_quitar(date,text,uuid)'),
  ('publica', 'public.cierre_efectivo_contar(uuid,date,text,numeric,jsonb,numeric,text)'),
  ('publica', 'public.cierre_efectivo_confirmar(uuid,date,text,text,text)'),
  ('publica', 'public.cierre_efectivo_corregir(uuid,uuid,text)'),
  ('publica', 'public.cierre_efectivo_cancelar_correccion(date,text)'),
  ('publica', 'public.cierre_efectivo_historial(integer,date,date,text,uuid,boolean)'),
  ('publica', 'public.cierre_efectivo_detalle(uuid)'),
  ('publica', 'public.cierre_efectivo_resumen(date,text,uuid)'),
  ('auxiliar', 'public.cierre_efectivo_corte_nombre(text)'),
  ('auxiliar', 'public.cierre_efectivo_corte_orden(date,text)'),
  ('auxiliar', 'public.cierre_efectivo_corte_inicio()'),
  ('auxiliar', 'public.cierre_efectivo_corte_hoy()'),
  ('auxiliar', 'public.cierre_efectivo_corte_ultimo()'),
  ('auxiliar', 'public.cierre_efectivo_corte_siguiente()'),
  ('auxiliar', 'public.cierre_efectivo_corte_desde()'),
  ('auxiliar', 'public.cierre_efectivo_corte_revision_abierta(date,text)'),
  ('auxiliar', 'public.cierre_efectivo_lista_movimientos_corte(date,text)'),
  ('auxiliar', 'public.cierre_efectivo_calculo_corte(uuid)'),
  ('auxiliar', 'public.cierre_efectivo_huella_corte(uuid,uuid)'),
  ('auxiliar', 'public.cierre_efectivo_tomar_corte(date,text)'),
  ('auxiliar', 'public.cierre_efectivo_corte_bloqueo(date,text,text)'),
  ('auxiliar', 'public.cierre_efectivo_situacion_corte(date,text)'),
  ('auxiliar', 'public.cierre_efectivo_ficha(uuid)'),
  ('antigua', 'public.cierre_efectivo_estado(bigint)'),
  ('antigua', 'public.cierre_efectivo_anotar(uuid,bigint,text,numeric,text,uuid)'),
  ('antigua', 'public.cierre_efectivo_quitar(bigint,uuid)'),
  ('antigua', 'public.cierre_efectivo_contar(uuid,bigint,numeric,jsonb,numeric,text)'),
  ('antigua', 'public.cierre_efectivo_confirmar(uuid,bigint,text,text)'),
  ('antigua', 'public.cierre_efectivo_cancelar_correccion(bigint)')
  ) AS f(grupo, firma)
) AS x
ORDER BY ok, grupo, firma;

-- La vista interna no se lee desde la web. Esperado: false y false.
SELECT to_regclass('public.cierres_efectivo_orden') IS NOT NULL AS existe,
       has_table_privilege('anon', to_regclass('public.cierres_efectivo_orden'), 'SELECT') AS anon,
       has_table_privilege('authenticated', to_regclass('public.cierres_efectivo_orden'), 'SELECT') AS authenticated;

-- ============================================================================
-- C. DESPUÉS de aplicar: prueba completa con reversión
-- 1) Copia tu UUID de Authentication > Users (una cuenta de Administración)
--    y pégalo en v_admin. 2) Ejecuta. 3) El resultado sale como «ERROR: RESULTADO…»:
--    ese error es a propósito y revierte todo. Busca las líneas FALLA.
-- ============================================================================
DO $$
DECLARE
  v_admin uuid := '00000000-0000-0000-0000-000000000000';  -- ← pega aquí tu UUID
  v_r text := '';
  v_p jsonb;
  v_res jsonb;
  v_fecha date;
  v_tipo text;
  v_rev uuid;
  v_conteo uuid := gen_random_uuid();
  v_cierre uuid := gen_random_uuid();
  v_corr uuid := gen_random_uuid();
  v_corr2 uuid := gen_random_uuid();
  v_conteo2 uuid := gen_random_uuid();
  v_cierre2 uuid := gen_random_uuid();
  v_sit text;
  v_n integer;
  v_hoy date;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  BEGIN
    IF to_regprocedure('public.cierre_efectivo_corte_hoy()') IS NULL THEN
      RAISE EXCEPTION 'La migración 20261223200000 todavía no está aplicada: aplícala primero.';
    END IF;
    IF NOT coalesce(public.es_admin(), false) THEN
      RAISE EXCEPTION 'El UUID pegado no es de una cuenta de Administración.';
    END IF;
    v_hoy := public.cierre_efectivo_corte_hoy();
    v_r := v_r || E'\nHora de Guatemala: ' || to_char(now() AT TIME ZONE 'America/Guatemala', 'DD/MM HH24:MI');

    -- 1. Bloqueos nuevos (se miden antes de contar nada).
    v_r := v_r || E'\n1. Corte 15:00 de hoy → '
      || coalesce(public.cierre_efectivo_corte_bloqueo(v_hoy, 'tarde', 'contar'), 'se puede contar')
      || E'\n   (antes de las 15:00 debe decir «se cuenta desde las 15:00»)';
    v_r := v_r || E'\n1. Cierre del día de hoy → '
      || coalesce(public.cierre_efectivo_corte_bloqueo(v_hoy, 'dia', 'contar'), 'se puede contar')
      || E'\n   (con un turno abierto debe decir «cuando el último turno esté cerrado»)';

    -- 3. Pendientes: solo cortes, ninguno anterior al 23/12 ni ningún turno.
    v_p := public.cierre_efectivo_pendientes();
    SELECT count(*) INTO v_n FROM jsonb_array_elements(v_p) e
    WHERE e->>'tipo' NOT IN ('tarde', 'dia') OR (e->>'fecha')::date < DATE '2026-12-23';
    v_r := v_r || E'\n' || CASE WHEN v_n = 0 THEN 'OK    ' ELSE 'FALLA ' END
      || '3. Pendientes sin turnos: '
      || coalesce((SELECT string_agg(to_char((e->>'fecha')::date, 'DD/MM') || ' ' || (e->>'tipo')
                     || CASE WHEN (e->>'puede_contar')::boolean THEN '' ELSE ' (bloqueado)' END, ', ')
                   FROM jsonb_array_elements(v_p) e), 'ninguno');

    SELECT (e->>'fecha')::date, e->>'tipo' INTO v_fecha, v_tipo
    FROM jsonb_array_elements(v_p) e
    WHERE (e->>'puede_contar')::boolean
    ORDER BY public.cierre_efectivo_corte_orden((e->>'fecha')::date, e->>'tipo')
    LIMIT 1;
    IF v_fecha IS NULL THEN RAISE EXCEPTION 'No hay ningún corte que se pueda contar ahora.'; END IF;
    v_r := v_r || E'\nCorte de prueba: ' || to_char(v_fecha, 'DD/MM') || ' ' || v_tipo;

    -- Conteo original y confirmación.
    PERFORM public.cierre_efectivo_contar(v_conteo, v_fecha, v_tipo, 0);
    v_rev := public.cierre_efectivo_corte_revision_abierta(v_fecha, v_tipo);
    v_res := public.cierre_efectivo_confirmar(v_cierre, v_fecha, v_tipo,
               public.cierre_efectivo_huella_corte(v_rev, v_conteo), 'Prueba de verificación');
    v_r := v_r || E'\n' || CASE WHEN v_res->>'fase' = 'cerrado' THEN 'OK    ' ELSE 'FALLA ' END
      || 'Contar y confirmar. Ventas en efectivo del periodo: '
      || coalesce(public.cierre_efectivo_calculo_corte(v_rev)->>'ventas_efectivo', '?');

    -- 4. Ventas del periodo encontradas por cobrada_en.
    SELECT count(*) INTO v_n FROM public.ventas vt, public.cierres_efectivo_revisiones r
    WHERE r.id = v_rev AND vt.cobrada_en >= r.periodo_desde AND vt.cobrada_en < r.periodo_hasta;
    v_r := v_r || E'\n' || CASE WHEN v_n > 0 THEN 'OK    ' ELSE 'AVISO ' END
      || '4. Ventas del periodo por cobrada_en: ' || v_n;

    -- 5. Corrección abierta y cancelada: el original sigue vigente.
    PERFORM public.cierre_efectivo_corregir(v_corr, v_cierre, 'Prueba de verificación');
    SELECT situacion INTO v_sit FROM public.cierres_efectivo_orden WHERE id = v_cierre;
    v_r := v_r || E'\n' || CASE WHEN v_sit = 'vigente' THEN 'OK    ' ELSE 'FALLA ' END
      || '5. Con la corrección abierta, el original está: ' || coalesce(v_sit, '?');
    PERFORM public.cierre_efectivo_cancelar_correccion(v_fecha, v_tipo);
    SELECT situacion INTO v_sit FROM public.cierres_efectivo_orden WHERE id = v_cierre;
    v_r := v_r || E'\n' || CASE WHEN v_sit = 'vigente' THEN 'OK    ' ELSE 'FALLA ' END
      || '5. Tras cancelar, el original está: ' || coalesce(v_sit, '?')
      || '; la corrección quedó: '
      || coalesce((SELECT estado FROM public.cierres_efectivo_revisiones WHERE id = v_corr), '?');

    -- Corrección confirmada: ahora el original pasa a corregido.
    PERFORM public.cierre_efectivo_corregir(v_corr2, v_cierre, 'Prueba de verificación');
    PERFORM public.cierre_efectivo_contar(v_conteo2, v_fecha, v_tipo, 0);
    v_rev := public.cierre_efectivo_corte_revision_abierta(v_fecha, v_tipo);
    v_res := public.cierre_efectivo_confirmar(v_cierre2, v_fecha, v_tipo,
               public.cierre_efectivo_huella_corte(v_rev, v_conteo2), 'Prueba de verificación');
    SELECT situacion INTO v_sit FROM public.cierres_efectivo_orden WHERE id = v_cierre;
    v_r := v_r || E'\n' || CASE WHEN v_sit = 'corregido' THEN 'OK    ' ELSE 'FALLA ' END
      || '5. Tras confirmar una corrección, el original está: ' || coalesce(v_sit, '?');

    -- 6. resumen devuelve recontados (la corrección cuenta como recontado).
    v_res := public.cierre_efectivo_resumen(date_trunc('month', v_fecha)::date);
    v_r := v_r || E'\n' || CASE WHEN (v_res->'totales') ? 'recontados'
                              AND (v_res->'totales'->>'recontados')::int >= 1 THEN 'OK    ' ELSE 'FALLA ' END
      || '6. resumen.totales: ' || coalesce((v_res->'totales')::text, '?');
  EXCEPTION WHEN OTHERS THEN
    v_r := v_r || E'\nERROR durante la prueba: ' || SQLERRM;
  END;

  RAISE EXCEPTION 'RESULTADO (todo se revirtió, nada quedó guardado):%', v_r;
END;
$$;
