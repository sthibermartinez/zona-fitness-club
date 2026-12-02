BEGIN;

CREATE OR REPLACE FUNCTION public.sumar_mes_membresia(p_fecha date, p_dia integer DEFAULT NULL)
RETURNS date
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT primer_dia + (least(coalesce(p_dia, extract(day FROM p_fecha)::int), ultimo_dia) - 1)
  FROM (
    SELECT (date_trunc('month', p_fecha::timestamp) + interval '1 month')::date AS primer_dia,
           extract(day FROM date_trunc('month', p_fecha::timestamp) + interval '2 months - 1 day')::int AS ultimo_dia
  ) mes;
$$;
REVOKE ALL ON FUNCTION public.sumar_mes_membresia(date,integer) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.vencimiento_para_asistencia(ficha jsonb, dia date)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE WHEN fecha ~ '^\d{4}-\d{2}-\d{2}$' THEN fecha::date END
  FROM (
    SELECT CASE
      WHEN (ficha->>'tipo' = 'Paquete navideño · 3 meses'
        OR (ficha->>'tipo' = 'Mensual' AND ficha->'historialMembresias'->-1 ? 'diaCobro'))
        AND dia::text < ficha->>'fechaInicio'
      THEN ficha->>'vigenciaAnteriorHasta'
      ELSE ficha->>'vencimiento'
    END AS fecha
  ) vigencia;
$$;
REVOKE ALL ON FUNCTION public.vencimiento_para_asistencia(jsonb,date) FROM PUBLIC,anon,authenticated;

-- La firma de recepción difiere según si ya se instaló Familias.
-- Cambiamos solo el cálculo de fechas en la versión que esté instalada.
DO $migracion$
DECLARE
  firma regprocedure;
  definicion text;
  calculo_anterior text := '  fin := inicio + CASE WHEN p_tipo = ''Mensual'' THEN 30 ELSE 14 END;';
  calculo_calendario text := $calculo$
  IF p_tipo = 'Mensual' THEN
    dia_cobro := extract(day FROM inicio)::int;
    IF NOT alta AND NOT reactivacion AND ficha->>'tipo' = 'Mensual' THEN
      IF ficha->'historialMembresias'->-1->>'diaCobro' ~ '^([1-9]|[12][0-9]|3[01])$' THEN
        dia_anterior := (ficha->'historialMembresias'->-1->>'diaCobro')::int;
      ELSE
        dia_anterior := extract(day FROM coalesce(nullif(ficha->>'fechaInicio','')::date, vence))::int;
      END IF;
      ciclo_anterior := greatest(vence, public.sumar_mes_membresia(nullif(ficha->>'fechaInicio','')::date, dia_anterior));
      IF public.sumar_mes_membresia(ciclo_anterior, dia_anterior) > hoy THEN
        inicio := ciclo_anterior;
        dia_cobro := dia_anterior;
      END IF;
    END IF;
    fin := public.sumar_mes_membresia(inicio, dia_cobro);
  ELSE
    fin := inicio + 14;
  END IF;
$calculo$;
BEGIN
  firma := coalesce(
    to_regprocedure('public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid)'),
    to_regprocedure('public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text)'),
    to_regprocedure('public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text)')
  );
  IF firma IS NULL THEN RAISE EXCEPTION 'Instala primero la versión de recepción con reactivaciones.'; END IF;
  definicion := pg_get_functiondef(firma);
  IF strpos(definicion, 'fin := public.sumar_mes_membresia(inicio, dia_cobro)') > 0 THEN RETURN; END IF;
  IF strpos(definicion, calculo_anterior) = 0
    OR strpos(definicion, '  recibo bigint;') = 0
    OR strpos(definicion, 'ELSIF vence IS NULL OR vence >= hoy THEN') = 0
    OR strpos(definicion, '  IF reactivacion THEN' || chr(10) || '    cotizacion :=') = 0 THEN
    RAISE EXCEPTION 'La versión instalada de recepción no coincide con la actualización de mensualidades.';
  END IF;
  definicion := replace(definicion, '  recibo bigint;', E'  recibo bigint;\n  dia_cobro integer;\n  dia_anterior integer;\n  ciclo_anterior date;');
  definicion := replace(definicion, 'ELSIF vence IS NULL OR vence >= hoy THEN',
    $condicion$ELSIF vence IS NULL OR vence > hoy OR ficha->>'fechaInicio' > hoy::text
      OR (vence = hoy AND (p_tipo IS DISTINCT FROM 'Mensual' OR ficha->>'tipo' IS DISTINCT FROM 'Mensual')) THEN$condicion$);
  definicion := replace(definicion, calculo_anterior, calculo_calendario);
  definicion := replace(definicion, '  IF reactivacion THEN' || chr(10) || '    cotizacion :=',
    '  IF tipo = ''Mensual'' THEN cotizacion := cotizacion || jsonb_build_object(''diaCobro'',dia_cobro); END IF;' ||
    chr(10) || '  IF reactivacion THEN' || chr(10) || '    cotizacion :=');
  EXECUTE definicion;
END;
$migracion$;

CREATE OR REPLACE FUNCTION public.proteger_renovaciones_recepcion()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  anterior jsonb;
  nuevo jsonb;
  i integer;
  anteriores jsonb;
  entrantes jsonb;
  ficha jsonb;
BEGIN
  IF NEW.clientes IS NOT DISTINCT FROM OLD.clientes OR jsonb_typeof(NEW.clientes) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
  FOR anterior IN SELECT value FROM jsonb_array_elements(coalesce(OLD.clientes::jsonb,'[]'::jsonb)) LOOP
    anteriores := coalesce(anterior->'historialMembresias','[]'::jsonb);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(anteriores) h WHERE h ? 'ventaId') THEN CONTINUE; END IF;
    SELECT e.value, (e.ordinality - 1)::int INTO nuevo, i
      FROM jsonb_array_elements(NEW.clientes::jsonb) WITH ORDINALITY e(value,ordinality)
      WHERE e.value->>'id' = anterior->>'id';
    IF NOT FOUND THEN
      IF anterior->>'archivado' = 'true' OR EXISTS (SELECT 1 FROM jsonb_array_elements(anteriores) h WHERE h ? 'ventaId' AND h->>'modalidad' = 'Inscripción inicial') THEN
        NEW.clientes := NEW.clientes || jsonb_build_array(anterior);
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'Este cliente tiene cobros vinculados a recepción. Conserva su ficha e historial.';
    END IF;
    entrantes := coalesce(nuevo->'historialMembresias','[]'::jsonb);
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(anteriores) h WHERE h ? 'ventaId'
      AND NOT entrantes @> jsonb_build_array(h)
      AND NOT EXISTS (
        SELECT 1 FROM public.renovaciones_recepcion r
        WHERE r.id::text = h->>'ventaId' AND r.directorio = OLD.user_id AND r.cliente_id = anterior->>'id'
          AND entrantes @> jsonb_build_array(r.registro)
          AND (r.registro - ARRAY['fechaInicio','fechaFin','diaCobro']) = (h - ARRAY['fechaInicio','fechaFin','diaCobro'])
      )) THEN
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(entrantes) h WHERE NOT anteriores @> jsonb_build_array(h)
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(anteriores) a WHERE h ? 'ventaId'
            AND (a - ARRAY['fechaInicio','fechaFin','diaCobro']) = (h - ARRAY['fechaInicio','fechaFin','diaCobro'])
        )) THEN
        RAISE EXCEPTION 'Se registró un pago desde recepción. Recarga la ficha antes de editar su membresía.';
      END IF;
      nuevo := anterior || (nuevo - ARRAY['tipo','precio','promocion','metodoPago','fechaInicio','vencimiento','vigenciaAnteriorHasta','historialMembresias','activo','archivado','inactivoDesde']);
      NEW.clientes := jsonb_set(NEW.clientes::jsonb, ARRAY[i::text], nuevo);
    END IF;
  END LOOP;
  FOR ficha IN SELECT value FROM jsonb_array_elements(NEW.clientes) LOOP
    IF ficha->>'archivado' = 'true' OR coalesce(btrim(ficha->>'telefono'),'') = '' THEN CONTINUE; END IF;
    -- Las fichas previas que conservan su teléfono no bloquean cambios ajenos.
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(OLD.clientes,'[]'::jsonb)) c
        WHERE c->>'id' = ficha->>'id' AND c->>'archivado' IS DISTINCT FROM 'true'
          AND btrim(c->>'telefono') = btrim(ficha->>'telefono')) THEN CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.clientes) c
        WHERE c->>'id' <> ficha->>'id' AND c->>'archivado' IS DISTINCT FROM 'true'
          AND btrim(c->>'telefono') = btrim(ficha->>'telefono')) THEN
      RAISE EXCEPTION 'El teléfono ya pertenece a otra ficha del directorio.';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;
CREATE OR REPLACE FUNCTION public.editar_vigencia_recibo_recepcion(
  p_id uuid, p_inicio date, p_inicio_anterior date, p_fin_anterior date
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  recibo public.renovaciones_recepcion%rowtype;
  directorio jsonb;
  ficha jsonb;
  posicion integer;
  historial jsonb;
  indice integer;
  anterior date;
  fin date;
  pago date;
  dia_cobro integer;
BEGIN
  IF NOT coalesce(public.es_admin(),false) THEN RAISE EXCEPTION 'Solo Administración puede editar la membresía.'; END IF;
  IF p_inicio IS NULL THEN RAISE EXCEPTION 'Elige la fecha de inicio.'; END IF;

  SELECT * INTO recibo FROM public.renovaciones_recepcion WHERE id=p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el recibo.'; END IF;
  SELECT clientes INTO directorio FROM public.zona_fitness_datos WHERE user_id=recibo.directorio FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el directorio de este cliente.'; END IF;
  SELECT * INTO recibo FROM public.renovaciones_recepcion WHERE id=p_id FOR UPDATE;
  IF NOT FOUND OR recibo.recibo_enviado_en IS NOT NULL THEN RAISE EXCEPTION 'El recibo ya fue enviado o no está disponible.'; END IF;
  IF coalesce(recibo.registro->>'modalidad','') NOT IN ('Renovación en recepción','Reactivación en recepción')
    AND NOT (recibo.registro->>'modalidad' = 'Inscripción inicial' AND recibo.registro->>'tipo' = 'Mensual') THEN
    RAISE EXCEPTION 'Este recibo no corresponde a una renovación o una inscripción mensual.';
  END IF;
  IF (recibo.registro->>'fechaInicio')::date IS DISTINCT FROM p_inicio_anterior
     OR (recibo.registro->>'fechaFin')::date IS DISTINCT FROM p_fin_anterior THEN
    RAISE EXCEPTION 'Otra persona corrigió este recibo. Cierra y vuelve a abrirlo.';
  END IF;

  SELECT c.value,(c.ordinality-1)::integer INTO ficha,posicion
    FROM jsonb_array_elements(directorio) WITH ORDINALITY c(value,ordinality)
    WHERE c.value->>'id'=recibo.cliente_id;
  IF NOT FOUND OR ficha->>'archivado'='true' THEN RAISE EXCEPTION 'No se encontró una membresía editable para este cliente.'; END IF;
  historial := ficha->'historialMembresias';
  indice := coalesce(jsonb_array_length(historial),0)-1;
  IF indice < 0 OR historial->indice IS DISTINCT FROM recibo.registro THEN
    RAISE EXCEPTION 'Este recibo ya no corresponde a la última membresía del cliente.';
  END IF;
  anterior := nullif(historial->(indice-1)->>'fechaFin','')::date;
  IF indice = 0 THEN anterior := NULL; END IF;
  pago := (recibo.registro->>'fechaPago')::date;
  IF p_inicio < anterior OR p_inicio > greatest(pago,p_inicio_anterior) THEN
    RAISE EXCEPTION 'Elige un inicio desde el último vencimiento hasta la fecha del pago o del inicio programado.';
  END IF;

  IF recibo.registro->>'tipo' = 'Mensual' THEN
    dia_cobro := CASE WHEN p_inicio = p_inicio_anterior AND recibo.registro->>'diaCobro' ~ '^([1-9]|[12][0-9]|3[01])$'
      THEN (recibo.registro->>'diaCobro')::int ELSE extract(day FROM p_inicio)::int END;
  END IF;
  fin := CASE recibo.registro->>'tipo'
    WHEN 'Mensual' THEN public.sumar_mes_membresia(p_inicio,dia_cobro)
    WHEN 'Quincenal' THEN p_inicio+14
    WHEN 'Paquete navideño · 3 meses' THEN (p_inicio+interval '3 months')::date
  END;
  IF fin IS NULL THEN RAISE EXCEPTION 'No se reconoce la duración de esta membresía.'; END IF;
  IF p_inicio = p_inicio_anterior AND fin = p_fin_anterior THEN RETURN to_jsonb(recibo); END IF;

  recibo.registro := recibo.registro || jsonb_build_object('fechaInicio',p_inicio,'fechaFin',fin);
  IF dia_cobro IS NOT NULL THEN
    recibo.registro := recibo.registro || jsonb_build_object('diaCobro',dia_cobro);
  END IF;
  UPDATE public.renovaciones_recepcion SET registro=recibo.registro WHERE id=p_id;
  ficha := ficha || jsonb_build_object('fechaInicio',p_inicio,'vencimiento',fin,
    'vigenciaAnteriorHasta',CASE WHEN p_inicio > pago THEN anterior END,
    'historialMembresias',jsonb_set(historial,ARRAY[indice::text],recibo.registro));
  UPDATE public.zona_fitness_datos SET clientes=jsonb_set(directorio,ARRAY[posicion::text],ficha),updated_at=now()
    WHERE user_id=recibo.directorio;
  RETURN to_jsonb(recibo);
END;
$$;
REVOKE ALL ON FUNCTION public.editar_vigencia_recibo_recepcion(uuid,date,date,date) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.editar_vigencia_recibo_recepcion(uuid,date,date,date) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
