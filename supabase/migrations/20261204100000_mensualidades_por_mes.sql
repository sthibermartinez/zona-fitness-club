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

-- Instala la versión completa de recepción para la configuración de este proyecto.
-- Se retiran las firmas antiguas porque sus parámetros opcionales se traslapan.
DROP FUNCTION IF EXISTS public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text);
DROP FUNCTION IF EXISTS public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text);

DO $instalacion$
BEGIN
  IF to_regprocedure('public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid)') IS NOT NULL
     OR to_regclass('public.familias_clientes') IS NOT NULL THEN
    DROP FUNCTION IF EXISTS public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text);
CREATE OR REPLACE FUNCTION public.renovar_en_recepcion(
  p_cliente text, p_tipo text, p_promocion boolean DEFAULT false,
  p_turno bigint DEFAULT NULL, p_operacion uuid DEFAULT NULL, p_previa jsonb DEFAULT NULL,
  p_nombre text DEFAULT NULL, p_telefono text DEFAULT NULL,
  p_promocion_id text DEFAULT NULL, p_metodo text DEFAULT NULL, p_familia uuid DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  cuenta uuid := auth.uid();
  alta boolean := p_cliente IS NULL;
  metodo text := coalesce(p_metodo,'Efectivo');
  nombre text := regexp_replace(btrim(coalesce(p_nombre,'')), '[[:space:]]+', ' ', 'g');
  telefono text := btrim(coalesce(p_telefono,''));
  cliente text := p_cliente;
  cuota integer := CASE WHEN alta THEN 50 ELSE 0 END;
  lineas jsonb;
  fuente public.zona_fitness_datos%rowtype;
  ficha jsonb;
  familia public.familias_clientes;
  indice integer;
  oferta jsonb;
  ofertas jsonb;
  navidad text := 'Paquete navideño · 3 meses';
  promo_activa boolean;
  historial jsonb;
  previo public.renovaciones_recepcion%rowtype;
  inicio date;
  fin date;
  vence date;
  inactivo_desde date;
  reactivacion boolean := false;
  tipo text;
  importe numeric;
  cotizacion jsonb;
  cobro jsonb;
  registro jsonb;
  recibo bigint;
  dia_cobro integer;
  dia_anterior integer;
  ciclo_anterior date;
BEGIN
  IF NOT public.es_empleado_activo() THEN RAISE EXCEPTION 'Solo un instructor activo puede renovar desde recepción.'; END IF;

  IF metodo NOT IN ('Efectivo','Tarjeta','Transferencia') OR (NOT alta AND metodo <> 'Efectivo') THEN
    RAISE EXCEPTION 'Selecciona un método de pago válido para esta operación.';
  END IF;

  IF NOT alta AND p_familia IS NOT NULL THEN
    RAISE EXCEPTION 'Solo puedes elegir una familia al inscribir un cliente.';
  END IF;
  IF p_operacion IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_operacion::text,0));
    SELECT * INTO previo FROM public.renovaciones_recepcion WHERE id = p_operacion;
    IF FOUND THEN
      IF previo.responsable <> cuenta OR previo.registro->>'metodoPago' IS DISTINCT FROM metodo OR (NOT alta AND previo.cliente_id IS DISTINCT FROM p_cliente)
        OR (alta AND (previo.registro->>'modalidad' IS DISTINCT FROM 'Inscripción inicial'
          OR previo.registro->>'nombreCliente' IS DISTINCT FROM nombre
          OR previo.registro->>'familiaId' IS DISTINCT FROM p_familia::text
          OR (p_familia IS NULL AND previo.registro->>'telefonoCliente' IS DISTINCT FROM telefono))) THEN
        RAISE EXCEPTION 'La referencia corresponde a otro pago.';
      END IF;
      RETURN previo.registro;
    END IF;
  END IF;

  SELECT z.* INTO fuente FROM public.zona_fitness_datos z JOIN public.perfiles p ON p.id = z.user_id
  WHERE p.rol = 'admin' ORDER BY p.creado_en, p.id LIMIT 1 FOR UPDATE OF z;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el directorio del gimnasio.'; END IF;

  IF alta THEN
    IF length(nombre) > 120 OR nombre !~ '^[[:alpha:]À-ÖØ-öø-ÿ][[:alpha:]À-ÖØ-öø-ÿ.''’-]*( [[:alpha:]À-ÖØ-öø-ÿ][[:alpha:]À-ÖØ-öø-ÿ.''’-]*){2,}$' THEN
      RAISE EXCEPTION 'Escribe al menos un nombre y dos apellidos.';
    END IF;
    IF p_familia IS NOT NULL THEN
      SELECT * INTO familia FROM public.familias_clientes f WHERE f.id = p_familia AND f.directorio = fuente.user_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró esta familia. Búscala de nuevo.'; END IF;
      IF EXISTS (
        SELECT 1 FROM jsonb_array_elements(fuente.clientes) c
        WHERE c->>'id' = ANY(familia.integrantes) AND c->>'archivado' IS DISTINCT FROM 'true'
          AND lower(c->>'nombre') = lower(nombre)
      ) THEN RAISE EXCEPTION 'Ya hay un integrante con ese nombre. Búscalo en asistencia.'; END IF;
    ELSE
      IF telefono !~ '^[0-9]{8}$' THEN RAISE EXCEPTION 'Escribe un teléfono de 8 dígitos.'; END IF;
      IF EXISTS (SELECT 1 FROM public.familias_clientes f WHERE f.directorio = fuente.user_id AND f.telefono = btrim(coalesce(p_telefono,''))) THEN
        RAISE EXCEPTION 'Es un teléfono familiar. Usa Vincular a una familia existente.';
      END IF;
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(fuente.clientes,'[]'::jsonb)) c WHERE c->>'archivado' IS DISTINCT FROM 'true' AND btrim(c->>'telefono') = telefono) THEN
        RAISE EXCEPTION 'Ya existe un cliente con ese teléfono. Búscalo en asistencia.';
      END IF;
    END IF;
    ficha := jsonb_build_object('nombre',nombre,'telefono',CASE WHEN p_familia IS NULL THEN telefono ELSE '' END,
      'recordatoriosEnviados','[]'::jsonb);
  ELSE
    SELECT c.value, (c.ordinality - 1)::int INTO ficha, indice
    FROM jsonb_array_elements(fuente.clientes::jsonb) WITH ORDINALITY c(value,ordinality)
    WHERE c.value->>'id' = p_cliente;
    IF NOT FOUND OR ficha->>'archivado' = 'true' THEN
      RAISE EXCEPTION 'Este cliente requiere revisión de administración.';
    END IF;
    SELECT * INTO familia FROM public.familias_clientes f WHERE f.directorio = fuente.user_id AND cliente = ANY(f.integrantes);
    vence := public.vencimiento_para_asistencia(ficha,hoy);
    reactivacion := NOT coalesce((ficha->>'activo')::boolean,true);
    IF reactivacion THEN
      inactivo_desde := coalesce(nullif(ficha->>'inactivoDesde','')::date,vence);
      IF inactivo_desde IS NULL THEN
        RAISE EXCEPTION 'La ficha no tiene fecha de inactividad ni vencimiento. Pide a Administración que la revise.';
      END IF;
      IF hoy - inactivo_desde > 45 THEN cuota := 50; END IF;
    ELSIF vence IS NULL OR vence > hoy OR ficha->>'fechaInicio' > hoy::text
      OR (vence = hoy AND (p_tipo IS DISTINCT FROM 'Mensual' OR ficha->>'tipo' IS DISTINCT FROM 'Mensual')) THEN
      RAISE EXCEPTION 'Esta membresía ya tiene vigencia o está programada. Vuelve a buscar al cliente.';
    END IF;
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('Mensual','Quincenal') THEN RAISE EXCEPTION 'Selecciona una membresía.'; END IF;

  inicio := CASE WHEN reactivacion AND vence >= hoy THEN vence + 1 ELSE hoy END;
  tipo := p_tipo;
  importe := CASE WHEN p_tipo = 'Mensual' THEN 200 ELSE 125 END;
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
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p->>'id','nombre',p->>'nombre',
      'precio', CASE WHEN p->>'aplicaA' = navidad THEN 480 ELSE (p->>'precio')::numeric END,
      'navidad',p->>'aplicaA' = navidad) ORDER BY p->>'nombre',p->>'id'),'[]'::jsonb)
    INTO ofertas FROM jsonb_array_elements(coalesce(fuente.promociones::jsonb,'[]'::jsonb)) p
    WHERE nullif(p->>'id','') IS NOT NULL AND nullif(btrim(p->>'nombre'),'') IS NOT NULL
      AND p->>'activa' IS DISTINCT FROM 'false'
      AND CASE WHEN p->>'aplicaA' = navidad THEN p_tipo = 'Mensual'
        WHEN p->>'aplicaA' IN (p_tipo,'Ambas')
          AND (p->>'precio') ~ '^[0-9]{1,8}([.][0-9]{1,2})?$' THEN
          (p->>'precio')::numeric > 0 AND inicio::text BETWEEN p->>'fechaInicio' AND p->>'fechaFin'
        ELSE false END;
  SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(ofertas) e WHERE e->>'navidad' = 'true') INTO promo_activa;

  IF p_promocion_id IS NOT NULL OR p_promocion THEN
    SELECT value INTO oferta FROM jsonb_array_elements(ofertas)
      WHERE CASE WHEN p_promocion_id IS NOT NULL THEN value->>'id' = p_promocion_id
        ELSE value->>'navidad' = 'true' END LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'La promoción ya no está disponible para este plan.'; END IF;
    importe := (oferta->>'precio')::numeric;
    IF oferta->>'navidad' = 'true' THEN
      tipo := navidad;
      fin := (inicio + interval '3 months')::date;
    END IF;
  END IF;

  cotizacion := jsonb_build_object('fechaPago',hoy,'fechaInicio',inicio,'fechaFin',fin,'tipo',tipo,
    'precio',importe + cuota,'cuotaInscripcion',cuota,'promocion',coalesce(oferta->>'nombre',''));
  IF tipo = 'Mensual' THEN cotizacion := cotizacion || jsonb_build_object('diaCobro',dia_cobro); END IF;
  IF reactivacion THEN
    cotizacion := cotizacion || jsonb_build_object('reactivacion',true,'inactivoDesde',inactivo_desde);
  END IF;
  IF p_promocion_id IS NOT NULL THEN
    cotizacion := cotizacion || jsonb_build_object('promocionId',p_promocion_id);
  END IF;
  -- Las cotizaciones anteriores a este cambio se pueden confirmar con el efectivo predeterminado.
  IF p_metodo IS NOT NULL THEN
    cotizacion := cotizacion || jsonb_build_object('metodoPago',metodo);
  END IF;
  IF p_familia IS NOT NULL THEN
    cotizacion := cotizacion || jsonb_build_object('familiaId',p_familia,'telefonoFamiliar',familia.telefono);
  END IF;
  IF p_operacion IS NULL THEN
    RETURN cotizacion || jsonb_build_object('promocionesDisponibles',ofertas,'navidadDisponible',promo_activa);
  END IF;
  p_previa := p_previa - ARRAY['promocionesDisponibles','navidadDisponible'];
  -- Una cotización abierta antes de actualizar conserva validez si sus fechas y demás datos coinciden.
  IF p_previa IS NOT NULL AND tipo = 'Mensual' AND NOT (p_previa ? 'diaCobro') THEN
    p_previa := p_previa || jsonb_build_object('diaCobro',dia_cobro);
  END IF;
  IF p_previa IS DISTINCT FROM cotizacion AND (alta OR p_previa IS DISTINCT FROM cotizacion - 'cuotaInscripcion') THEN
    RAISE EXCEPTION 'La cotización cambió. Revisa los datos antes de confirmar.';
  END IF;
  IF p_turno IS NULL THEN RAISE EXCEPTION 'Abre un turno para registrar el pago.'; END IF;

  IF alta THEN
    cliente := p_operacion::text;
    indice := jsonb_array_length(coalesce(fuente.clientes,'[]'::jsonb));
    ficha := ficha || jsonb_build_object('id',cliente);
    UPDATE public.zona_fitness_datos
      SET clientes = coalesce(fuente.clientes,'[]'::jsonb) || jsonb_build_array(ficha)
      WHERE user_id = fuente.user_id;
  END IF;
  lineas := jsonb_build_array(jsonb_build_object('nombre',
    CASE WHEN alta THEN tipo WHEN reactivacion THEN 'Reactivación · ' || tipo ELSE 'Renovación · ' || tipo END,'cantidad',1,'precio_unitario',importe));
  IF cuota > 0 THEN
    lineas := lineas || jsonb_build_array(jsonb_build_object('nombre','Inscripción','cantidad',1,'precio_unitario',cuota));
  END IF;
  cobro := public.cobrar_cuenta(p_operacion,p_turno,metodo,lineas,jsonb_build_object('cliente_id',cliente));
  SELECT coalesce(max((pago->>'numeroRecibo')::bigint),0)+1 INTO recibo
  FROM jsonb_array_elements(coalesce(fuente.clientes,'[]'::jsonb)) c
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(c->'historialMembresias','[]'::jsonb)) pago
  WHERE pago->>'numeroRecibo' ~ '^[0-9]{1,15}$';
  historial := coalesce(ficha->'historialMembresias','[]'::jsonb);
  IF jsonb_array_length(historial) = 0 AND ficha ? 'fechaInicio' THEN
    historial := jsonb_build_array(jsonb_build_object('id','inicial-' || p_cliente,'tipo',ficha->>'tipo',
      'fechaInicio',ficha->>'fechaInicio','fechaFin',ficha->>'vencimiento','fechaPago',ficha->>'fechaInicio',
      'precio',ficha->>'precio','metodoPago',ficha->>'metodoPago','modalidad','Inscripción inicial'));
  END IF;
  registro := (cotizacion - 'cuotaInscripcion') || jsonb_build_object('id',p_operacion,'ventaId',p_operacion,
    'nombreCliente',ficha->>'nombre','telefonoCliente',coalesce(familia.telefono,ficha->>'telefono'),
    'clienteId',cliente,'numeroRecibo',recibo,'metodoPago',metodo,'incluyeInscripcion',cuota > 0,
    'modalidad',CASE WHEN alta THEN 'Inscripción inicial' WHEN reactivacion THEN 'Reactivación en recepción' ELSE 'Renovación en recepción' END,'cobradoEn',cobro->>'cobrada_en');
  UPDATE public.zona_fitness_datos
  SET clientes = jsonb_set(coalesce(clientes,'[]'::jsonb),ARRAY[indice::text],(ficha - 'inactivoDesde') || jsonb_build_object(
    'tipo',tipo,'precio',importe,'activo',true,'fechaInicio',inicio,'vencimiento',fin,'metodoPago',metodo,
    'promocion',registro->>'promocion',
    'vigenciaAnteriorHasta',CASE WHEN inicio > hoy THEN vence END,'historialMembresias',historial || jsonb_build_array(registro))), updated_at=now()
  WHERE user_id = fuente.user_id;
  IF p_familia IS NOT NULL THEN
    UPDATE public.familias_clientes SET integrantes = array_append(integrantes, cliente) WHERE id = p_familia;
  END IF;
  INSERT INTO public.renovaciones_recepcion(id,responsable,directorio,cliente_id,registro)
  VALUES(p_operacion,cuenta,fuente.user_id,cliente,registro);
  RETURN registro;
END;
$$;

REVOKE ALL ON FUNCTION public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid) TO authenticated;
  ELSE
CREATE OR REPLACE FUNCTION public.renovar_en_recepcion(
  p_cliente text, p_tipo text, p_promocion boolean DEFAULT false,
  p_turno bigint DEFAULT NULL, p_operacion uuid DEFAULT NULL, p_previa jsonb DEFAULT NULL,
  p_nombre text DEFAULT NULL, p_telefono text DEFAULT NULL,
  p_promocion_id text DEFAULT NULL, p_metodo text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  cuenta uuid := auth.uid();
  alta boolean := p_cliente IS NULL;
  metodo text := coalesce(p_metodo,'Efectivo');
  nombre text := regexp_replace(btrim(coalesce(p_nombre,'')), '[[:space:]]+', ' ', 'g');
  telefono text := btrim(coalesce(p_telefono,''));
  cliente text := p_cliente;
  cuota integer := CASE WHEN alta THEN 50 ELSE 0 END;
  lineas jsonb;
  fuente public.zona_fitness_datos%rowtype;
  ficha jsonb;
  indice integer;
  oferta jsonb;
  ofertas jsonb;
  navidad text := 'Paquete navideño · 3 meses';
  promo_activa boolean;
  historial jsonb;
  previo public.renovaciones_recepcion%rowtype;
  inicio date;
  fin date;
  vence date;
  inactivo_desde date;
  reactivacion boolean := false;
  tipo text;
  importe numeric;
  cotizacion jsonb;
  cobro jsonb;
  registro jsonb;
  recibo bigint;
  dia_cobro integer;
  dia_anterior integer;
  ciclo_anterior date;
BEGIN
  IF NOT public.es_empleado_activo() THEN RAISE EXCEPTION 'Solo un instructor activo puede renovar desde recepción.'; END IF;

  IF metodo NOT IN ('Efectivo','Tarjeta','Transferencia') OR (NOT alta AND metodo <> 'Efectivo') THEN
    RAISE EXCEPTION 'Selecciona un método de pago válido para esta operación.';
  END IF;

  IF p_operacion IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_operacion::text,0));
    SELECT * INTO previo FROM public.renovaciones_recepcion WHERE id = p_operacion;
    IF FOUND THEN
      IF previo.responsable <> cuenta OR previo.registro->>'metodoPago' IS DISTINCT FROM metodo OR (NOT alta AND previo.cliente_id IS DISTINCT FROM p_cliente)
        OR (alta AND (previo.registro->>'modalidad' IS DISTINCT FROM 'Inscripción inicial'
          OR previo.registro->>'nombreCliente' IS DISTINCT FROM nombre
          OR previo.registro->>'telefonoCliente' IS DISTINCT FROM telefono)) THEN
        RAISE EXCEPTION 'La referencia corresponde a otro pago.';
      END IF;
      RETURN previo.registro;
    END IF;
  END IF;

  SELECT z.* INTO fuente FROM public.zona_fitness_datos z JOIN public.perfiles p ON p.id = z.user_id
  WHERE p.rol = 'admin' ORDER BY p.creado_en, p.id LIMIT 1 FOR UPDATE OF z;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el directorio del gimnasio.'; END IF;

  IF alta THEN
    IF length(nombre) > 120 OR nombre !~ '^[[:alpha:]À-ÖØ-öø-ÿ][[:alpha:]À-ÖØ-öø-ÿ.''’-]*( [[:alpha:]À-ÖØ-öø-ÿ][[:alpha:]À-ÖØ-öø-ÿ.''’-]*){2,}$' THEN
      RAISE EXCEPTION 'Escribe al menos un nombre y dos apellidos.';
    END IF;
    IF telefono !~ '^[0-9]{8}$' THEN RAISE EXCEPTION 'Escribe un teléfono de 8 dígitos.'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(fuente.clientes,'[]'::jsonb)) c WHERE c->>'archivado' IS DISTINCT FROM 'true' AND btrim(c->>'telefono') = telefono) THEN
      RAISE EXCEPTION 'Ya existe un cliente con ese teléfono. Búscalo en asistencia.';
    END IF;
    ficha := jsonb_build_object('nombre',nombre,'telefono',telefono,'recordatoriosEnviados','[]'::jsonb);
  ELSE
    SELECT c.value, (c.ordinality - 1)::int INTO ficha, indice
    FROM jsonb_array_elements(fuente.clientes::jsonb) WITH ORDINALITY c(value,ordinality)
    WHERE c.value->>'id' = p_cliente;
    IF NOT FOUND OR ficha->>'archivado' = 'true' THEN
      RAISE EXCEPTION 'Este cliente requiere revisión de administración.';
    END IF;
    vence := public.vencimiento_para_asistencia(ficha,hoy);
    reactivacion := NOT coalesce((ficha->>'activo')::boolean,true);
    IF reactivacion THEN
      inactivo_desde := coalesce(nullif(ficha->>'inactivoDesde','')::date,vence);
      IF inactivo_desde IS NULL THEN
        RAISE EXCEPTION 'La ficha no tiene fecha de inactividad ni vencimiento. Pide a Administración que la revise.';
      END IF;
      IF hoy - inactivo_desde > 45 THEN cuota := 50; END IF;
    ELSIF vence IS NULL OR vence > hoy OR ficha->>'fechaInicio' > hoy::text
      OR (vence = hoy AND (p_tipo IS DISTINCT FROM 'Mensual' OR ficha->>'tipo' IS DISTINCT FROM 'Mensual')) THEN
      RAISE EXCEPTION 'Esta membresía ya tiene vigencia o está programada. Vuelve a buscar al cliente.';
    END IF;
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('Mensual','Quincenal') THEN RAISE EXCEPTION 'Selecciona una membresía.'; END IF;

  inicio := CASE WHEN reactivacion AND vence >= hoy THEN vence + 1 ELSE hoy END;
  tipo := p_tipo;
  importe := CASE WHEN p_tipo = 'Mensual' THEN 200 ELSE 125 END;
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
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p->>'id','nombre',p->>'nombre',
      'precio', CASE WHEN p->>'aplicaA' = navidad THEN 480 ELSE (p->>'precio')::numeric END,
      'navidad',p->>'aplicaA' = navidad) ORDER BY p->>'nombre',p->>'id'),'[]'::jsonb)
    INTO ofertas FROM jsonb_array_elements(coalesce(fuente.promociones::jsonb,'[]'::jsonb)) p
    WHERE nullif(p->>'id','') IS NOT NULL AND nullif(btrim(p->>'nombre'),'') IS NOT NULL
      AND p->>'activa' IS DISTINCT FROM 'false'
      AND CASE WHEN p->>'aplicaA' = navidad THEN p_tipo = 'Mensual'
        WHEN p->>'aplicaA' IN (p_tipo,'Ambas')
          AND (p->>'precio') ~ '^[0-9]{1,8}([.][0-9]{1,2})?$' THEN
          (p->>'precio')::numeric > 0 AND inicio::text BETWEEN p->>'fechaInicio' AND p->>'fechaFin'
        ELSE false END;
  SELECT EXISTS (SELECT 1 FROM jsonb_array_elements(ofertas) e WHERE e->>'navidad' = 'true') INTO promo_activa;

  IF p_promocion_id IS NOT NULL OR p_promocion THEN
    SELECT value INTO oferta FROM jsonb_array_elements(ofertas)
      WHERE CASE WHEN p_promocion_id IS NOT NULL THEN value->>'id' = p_promocion_id
        ELSE value->>'navidad' = 'true' END LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'La promoción ya no está disponible para este plan.'; END IF;
    importe := (oferta->>'precio')::numeric;
    IF oferta->>'navidad' = 'true' THEN
      tipo := navidad;
      fin := (inicio + interval '3 months')::date;
    END IF;
  END IF;

  cotizacion := jsonb_build_object('fechaPago',hoy,'fechaInicio',inicio,'fechaFin',fin,'tipo',tipo,
    'precio',importe + cuota,'cuotaInscripcion',cuota,'promocion',coalesce(oferta->>'nombre',''));
  IF tipo = 'Mensual' THEN cotizacion := cotizacion || jsonb_build_object('diaCobro',dia_cobro); END IF;
  IF reactivacion THEN
    cotizacion := cotizacion || jsonb_build_object('reactivacion',true,'inactivoDesde',inactivo_desde);
  END IF;
  IF p_promocion_id IS NOT NULL THEN
    cotizacion := cotizacion || jsonb_build_object('promocionId',p_promocion_id);
  END IF;
  -- Las cotizaciones anteriores a este cambio se pueden confirmar con el efectivo predeterminado.
  IF p_metodo IS NOT NULL THEN
    cotizacion := cotizacion || jsonb_build_object('metodoPago',metodo);
  END IF;
  IF p_operacion IS NULL THEN
    RETURN cotizacion || jsonb_build_object('promocionesDisponibles',ofertas,'navidadDisponible',promo_activa);
  END IF;
  p_previa := p_previa - ARRAY['promocionesDisponibles','navidadDisponible'];
  -- Una cotización abierta antes de actualizar conserva validez si sus fechas y demás datos coinciden.
  IF p_previa IS NOT NULL AND tipo = 'Mensual' AND NOT (p_previa ? 'diaCobro') THEN
    p_previa := p_previa || jsonb_build_object('diaCobro',dia_cobro);
  END IF;
  IF p_previa IS DISTINCT FROM cotizacion AND (alta OR p_previa IS DISTINCT FROM cotizacion - 'cuotaInscripcion') THEN
    RAISE EXCEPTION 'La cotización cambió. Revisa los datos antes de confirmar.';
  END IF;
  IF p_turno IS NULL THEN RAISE EXCEPTION 'Abre un turno para registrar el pago.'; END IF;

  IF alta THEN
    cliente := p_operacion::text;
    indice := jsonb_array_length(coalesce(fuente.clientes,'[]'::jsonb));
    ficha := ficha || jsonb_build_object('id',cliente);
    UPDATE public.zona_fitness_datos
      SET clientes = coalesce(fuente.clientes,'[]'::jsonb) || jsonb_build_array(ficha)
      WHERE user_id = fuente.user_id;
  END IF;
  lineas := jsonb_build_array(jsonb_build_object('nombre',
    CASE WHEN alta THEN tipo WHEN reactivacion THEN 'Reactivación · ' || tipo ELSE 'Renovación · ' || tipo END,'cantidad',1,'precio_unitario',importe));
  IF cuota > 0 THEN
    lineas := lineas || jsonb_build_array(jsonb_build_object('nombre','Inscripción','cantidad',1,'precio_unitario',cuota));
  END IF;
  cobro := public.cobrar_cuenta(p_operacion,p_turno,metodo,lineas,jsonb_build_object('cliente_id',cliente));
  SELECT coalesce(max((pago->>'numeroRecibo')::bigint),0)+1 INTO recibo
  FROM jsonb_array_elements(coalesce(fuente.clientes,'[]'::jsonb)) c
  CROSS JOIN LATERAL jsonb_array_elements(coalesce(c->'historialMembresias','[]'::jsonb)) pago
  WHERE pago->>'numeroRecibo' ~ '^[0-9]{1,15}$';
  historial := coalesce(ficha->'historialMembresias','[]'::jsonb);
  IF jsonb_array_length(historial) = 0 AND ficha ? 'fechaInicio' THEN
    historial := jsonb_build_array(jsonb_build_object('id','inicial-' || p_cliente,'tipo',ficha->>'tipo',
      'fechaInicio',ficha->>'fechaInicio','fechaFin',ficha->>'vencimiento','fechaPago',ficha->>'fechaInicio',
      'precio',ficha->>'precio','metodoPago',ficha->>'metodoPago','modalidad','Inscripción inicial'));
  END IF;
  registro := (cotizacion - 'cuotaInscripcion') || jsonb_build_object('id',p_operacion,'ventaId',p_operacion,
    'nombreCliente',ficha->>'nombre','telefonoCliente',ficha->>'telefono',
    'clienteId',cliente,'numeroRecibo',recibo,'metodoPago',metodo,'incluyeInscripcion',cuota > 0,
    'modalidad',CASE WHEN alta THEN 'Inscripción inicial' WHEN reactivacion THEN 'Reactivación en recepción' ELSE 'Renovación en recepción' END,'cobradoEn',cobro->>'cobrada_en');
  UPDATE public.zona_fitness_datos
  SET clientes = jsonb_set(coalesce(clientes,'[]'::jsonb),ARRAY[indice::text],(ficha - 'inactivoDesde') || jsonb_build_object(
    'tipo',tipo,'precio',importe,'activo',true,'fechaInicio',inicio,'vencimiento',fin,'metodoPago',metodo,
    'promocion',registro->>'promocion',
    'vigenciaAnteriorHasta',CASE WHEN inicio > hoy THEN vence END,'historialMembresias',historial || jsonb_build_array(registro))), updated_at=now()
  WHERE user_id = fuente.user_id;
  INSERT INTO public.renovaciones_recepcion(id,responsable,directorio,cliente_id,registro)
  VALUES(p_operacion,cuenta,fuente.user_id,cliente,registro);
  RETURN registro;
END;
$$;

REVOKE ALL ON FUNCTION public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text) TO authenticated;
  END IF;
END;
$instalacion$;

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
