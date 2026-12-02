BEGIN;

CREATE TABLE IF NOT EXISTS public.familias_clientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  directorio uuid NOT NULL,
  responsable text NOT NULL CHECK (char_length(responsable) BETWEEN 2 AND 120),
  telefono text NOT NULL CHECK (telefono ~ '^[0-9]{8}$'),
  integrantes text[] NOT NULL DEFAULT '{}',
  UNIQUE (directorio, telefono)
);
ALTER TABLE public.familias_clientes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.familias_clientes FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.listar_familias_clientes(p_telefono text DEFAULT NULL)
RETURNS TABLE(id uuid, responsable text, telefono text, integrantes text[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  titular uuid := auth.uid();
  es_admin boolean := coalesce(public.es_admin(), false);
BEGIN
  IF titular IS NULL OR NOT (es_admin OR coalesce(public.es_empleado_activo(), false)) THEN
    RAISE EXCEPTION 'No tienes acceso a familias.';
  END IF;
  IF NOT es_admin THEN
    IF p_telefono IS NULL OR p_telefono !~ '^[0-9]{8}$' THEN RETURN; END IF;
    SELECT z.user_id INTO titular FROM public.zona_fitness_datos z JOIN public.perfiles p ON p.id = z.user_id
      WHERE p.rol = 'admin' ORDER BY p.creado_en, p.id LIMIT 1;
  END IF;
  RETURN QUERY
    SELECT f.id, f.responsable, f.telefono, CASE WHEN es_admin THEN f.integrantes ELSE '{}'::text[] END
    FROM public.familias_clientes f
    WHERE f.directorio = titular AND (p_telefono IS NULL OR f.telefono = p_telefono)
    ORDER BY f.responsable, f.id;
END;
$$;

CREATE OR REPLACE FUNCTION public.guardar_familia_cliente(
  p_id uuid, p_responsable text, p_telefono text, p_integrantes text[],
  p_integrantes_anteriores text[] DEFAULT NULL, p_responsable_anterior text DEFAULT NULL, p_telefono_anterior text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  titular uuid := auth.uid();
  fichas jsonb;
  familia public.familias_clientes;
  responsable_limpio text := regexp_replace(btrim(coalesce(p_responsable, '')), '[[:space:]]+', ' ', 'g');
  miembros text[];
BEGIN
  IF titular IS NULL OR NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo Administración puede guardar familias.';
  END IF;
  IF char_length(responsable_limpio) NOT BETWEEN 2 AND 120 THEN
    RAISE EXCEPTION 'Escribe el nombre del responsable.';
  END IF;
  IF p_telefono IS NULL OR p_telefono !~ '^[0-9]{8}$' THEN
    RAISE EXCEPTION 'Escribe un teléfono familiar de 8 dígitos.';
  END IF;
  SELECT clientes INTO fichas FROM public.zona_fitness_datos WHERE user_id = titular FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Primero registra al menos un cliente en el directorio.'; END IF;
  SELECT coalesce(array_agg(DISTINCT cliente ORDER BY cliente), '{}'::text[]) INTO miembros
    FROM unnest(p_integrantes) cliente WHERE nullif(cliente, '') IS NOT NULL;
  IF p_id IS NULL AND cardinality(miembros) = 0 THEN RAISE EXCEPTION 'Selecciona al menos un cliente.'; END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(miembros) cliente WHERE NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(fichas) c WHERE c->>'id' = cliente AND c->>'archivado' IS DISTINCT FROM 'true'
    )
  ) THEN RAISE EXCEPTION 'Alguna ficha ya no está disponible. Actualiza la selección.'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.familias_clientes f WHERE f.directorio = titular AND f.id IS DISTINCT FROM p_id AND f.integrantes && miembros
  ) THEN RAISE EXCEPTION 'Alguna persona ya pertenece a otra familia.'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.familias_clientes f WHERE f.directorio = titular AND f.id IS DISTINCT FROM p_id AND f.telefono = p_telefono
  ) THEN RAISE EXCEPTION 'Ese número ya está registrado como teléfono de otra familia.'; END IF;
  IF p_id IS NULL THEN
    INSERT INTO public.familias_clientes(directorio, responsable, telefono, integrantes)
    VALUES (titular, responsable_limpio, p_telefono, miembros) RETURNING * INTO familia;
  ELSE
    UPDATE public.familias_clientes f
    SET responsable = responsable_limpio, telefono = p_telefono, integrantes = miembros
    WHERE f.id = p_id AND f.directorio = titular
      AND f.integrantes = p_integrantes_anteriores AND f.responsable = p_responsable_anterior AND f.telefono = p_telefono_anterior
    RETURNING * INTO familia;
    IF NOT FOUND THEN RAISE EXCEPTION 'La familia cambió. Abre su ficha de nuevo para editarla.'; END IF;
  END IF;
  RETURN to_jsonb(familia);
END;
$$;

REVOKE ALL ON FUNCTION public.listar_familias_clientes(text),
  public.guardar_familia_cliente(uuid,text,text,text[],text[],text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.listar_familias_clientes(text),
  public.guardar_familia_cliente(uuid,text,text,text[],text[],text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.buscar_clientes(p_texto text)
RETURNS TABLE(id text, nombre text, telefono text, vencimiento date, activo boolean, vigente boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  texto text := btrim(coalesce(p_texto, ''));
  patron text;
  fuente public.zona_fitness_datos%rowtype;
BEGIN
  IF NOT (coalesce(public.es_admin(), false) OR coalesce(public.es_empleado_activo(), false)) THEN
    RAISE EXCEPTION 'Sin autorización';
  END IF;
  IF length(texto) < 2 THEN RETURN; END IF;
  patron := '%' || replace(replace(replace(texto, '\', '\\'), '%', '\%'), '_', '\_') || '%';

  SELECT z.* INTO fuente FROM public.zona_fitness_datos z JOIN public.perfiles p ON p.id = z.user_id
    WHERE p.rol = 'admin' ORDER BY p.creado_en, p.id LIMIT 1;
  RETURN QUERY
    SELECT c->>'id', c->>'nombre', coalesce(f.telefono, c->>'telefono'), v.fecha, v.activo,
      (v.activo AND v.fecha IS NOT NULL AND v.fecha >= hoy)
    FROM jsonb_array_elements(coalesce(fuente.clientes, '[]'::jsonb)) c
    LEFT JOIN public.familias_clientes f ON f.directorio = fuente.user_id AND c->>'id' = ANY(f.integrantes)
    CROSS JOIN LATERAL (
      SELECT public.vencimiento_para_asistencia(c, hoy) AS fecha, coalesce((c->>'activo')::boolean, true) AS activo
    ) v
    WHERE c->>'archivado' IS DISTINCT FROM 'true'
      AND (c->>'nombre' ILIKE patron OR c->>'telefono' ILIKE patron OR f.telefono ILIKE patron)
    ORDER BY c->>'nombre', c->>'id'
    LIMIT 20;
END;
$$;

REVOKE ALL ON FUNCTION public.buscar_clientes(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.buscar_clientes(text) TO authenticated;

DROP FUNCTION IF EXISTS public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text);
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
    ELSIF vence IS NULL OR vence >= hoy THEN
      RAISE EXCEPTION 'Esta membresía ya tiene vigencia o está programada. Vuelve a buscar al cliente.';
    END IF;
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('Mensual','Quincenal') THEN RAISE EXCEPTION 'Selecciona una membresía.'; END IF;

  inicio := CASE WHEN reactivacion AND vence >= hoy THEN vence + 1 ELSE hoy END;
  tipo := p_tipo;
  importe := CASE WHEN p_tipo = 'Mensual' THEN 200 ELSE 125 END;
  fin := inicio + CASE WHEN p_tipo = 'Mensual' THEN 30 ELSE 14 END;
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
NOTIFY pgrst, 'reload schema';
COMMIT;
