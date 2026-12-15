-- Zona Fitness Club · Precio especial por cliente y Promoción de Enero
--
-- Qué agrega (sin borrar datos ni reglas existentes):
--   1. Tabla beneficios_promocion: medición corporal gratis otorgada por una promoción
--      de inscripción, con fecha de uso para que no se consuma dos veces.
--   2. promocion_inscripcion_vigente(): detecta la promoción de inscripción activa en
--      una fecha (zona horaria America/Guatemala la decide quien llama).
--   3. Trigger otorgar_beneficios_promocion: cuando una ficha nueva llega con
--      "promocionInscripcion", registra su medición gratis (altas de Administración,
--      altas familiares y altas de recepción usan el mismo camino).
--   4. Registro de la "Promoción de Enero" en el directorio del administrador si aún no existe.
--   5. renovar_en_recepcion(): misma firma; ahora aplica el precio especial del cliente
--      a la mensualidad y la Promoción de Enero a la inscripción de personas nuevas.
--   6. beneficios_medicion() y usar_medicion_promocional(): consulta y uso del beneficio,
--      reutilizando guardar_y_cobrar_medicion para que la venta quede en caja a Q0.
--
-- Ejecutar UNA SOLA VEZ en Supabase > SQL Editor (o con `supabase db push`).
-- Es idempotente: se puede volver a ejecutar sin duplicar información.

BEGIN;

-- 1. Beneficios otorgados por promociones -------------------------------------------
CREATE TABLE IF NOT EXISTS public.beneficios_promocion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  directorio uuid NOT NULL,
  cliente_id text NOT NULL,
  promocion_id text NOT NULL,
  promocion_nombre text NOT NULL,
  beneficio text NOT NULL CHECK (beneficio IN ('medicion_corporal')),
  otorgado_en date NOT NULL,
  vigente_hasta date,
  usado_en timestamptz,
  usado_por uuid,
  medicion_id text,
  medicion_fecha date,
  venta_id uuid,
  creado_en timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT beneficios_promocion_unico UNIQUE (directorio, cliente_id, promocion_id, beneficio)
);

ALTER TABLE public.beneficios_promocion ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.beneficios_promocion FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.beneficios_promocion FROM authenticated;
GRANT SELECT ON public.beneficios_promocion TO authenticated;

DROP POLICY IF EXISTS beneficios_promocion_lectura ON public.beneficios_promocion;
CREATE POLICY beneficios_promocion_lectura ON public.beneficios_promocion
  FOR SELECT TO authenticated
  USING (coalesce(public.es_admin(), false) OR coalesce(public.es_empleado_activo(), false));
-- Sin políticas de escritura: solo las funciones de este archivo modifican la tabla.

-- 2. Promoción de inscripción vigente ------------------------------------------------
CREATE OR REPLACE FUNCTION public.promocion_inscripcion_vigente(p_promociones jsonb, p_dia date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT p
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_promociones) = 'array' THEN p_promociones ELSE '[]'::jsonb END) p
  WHERE p->>'aplicaA' = 'Inscripción'
    AND p->>'activa' IS DISTINCT FROM 'false'
    AND coalesce(p->>'fechaInicio', '') ~ '^\d{4}-\d{2}-\d{2}$'
    AND coalesce(p->>'fechaFin', '') ~ '^\d{4}-\d{2}-\d{2}$'
    AND p_dia BETWEEN (p->>'fechaInicio')::date AND (p->>'fechaFin')::date
    AND coalesce(nullif(p->>'precio', ''), '0') ~ '^[0-9]{1,6}([.][0-9]{1,2})?$'
    AND coalesce(nullif(p->>'precio', ''), '0')::numeric <= 50
  ORDER BY coalesce(nullif(p->>'precio', ''), '0')::numeric, p->>'fechaInicio', p->>'id'
  LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.promocion_inscripcion_vigente(jsonb, date) FROM PUBLIC, anon, authenticated;

-- 3. Otorgar la medición gratis cuando una ficha nueva usa la promoción --------------
CREATE OR REPLACE FUNCTION public.otorgar_beneficios_promocion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF jsonb_typeof(NEW.clientes) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.perfiles p WHERE p.id = NEW.user_id AND p.rol = 'admin') THEN
    RETURN NULL;
  END IF;
  BEGIN
    INSERT INTO public.beneficios_promocion
      (directorio, cliente_id, promocion_id, promocion_nombre, beneficio, otorgado_en, vigente_hasta)
    SELECT NEW.user_id, c->>'id', p->>'id', p->>'nombre', 'medicion_corporal',
      (c->'promocionInscripcion'->>'fecha')::date,
      CASE WHEN coalesce(p->>'diasMedicion', '') ~ '^[0-9]{1,4}$' AND (p->>'diasMedicion')::int > 0
        THEN (c->'promocionInscripcion'->>'fecha')::date + (p->>'diasMedicion')::int END
    FROM jsonb_array_elements(NEW.clientes) c
    JOIN jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.promociones) = 'array' THEN NEW.promociones ELSE '[]'::jsonb END) p
      ON p->>'id' = c->'promocionInscripcion'->>'id'
    WHERE jsonb_typeof(c->'promocionInscripcion') = 'object'
      AND nullif(c->>'id', '') IS NOT NULL
      AND c->>'archivado' IS DISTINCT FROM 'true'
      AND c->>'eliminado' IS DISTINCT FROM 'true'
      AND c->'promocionInscripcion'->>'medicionGratis' = 'true'
      AND p->'beneficios'->>'medicionGratis' = 'true'
      AND coalesce(c->'promocionInscripcion'->>'fecha', '') ~ '^\d{4}-\d{2}-\d{2}$'
      AND coalesce(p->>'fechaInicio', '') ~ '^\d{4}-\d{2}-\d{2}$'
      AND coalesce(p->>'fechaFin', '') ~ '^\d{4}-\d{2}-\d{2}$'
      AND (c->'promocionInscripcion'->>'fecha')::date BETWEEN (p->>'fechaInicio')::date AND (p->>'fechaFin')::date
    ON CONFLICT ON CONSTRAINT beneficios_promocion_unico DO NOTHING;
  EXCEPTION WHEN others THEN
    -- Nunca bloquea el guardado del directorio; el beneficio se otorga en el siguiente guardado válido.
    RAISE WARNING 'No se pudo registrar un beneficio de promoción: %', SQLERRM;
  END;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.otorgar_beneficios_promocion() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS otorgar_beneficios_promocion ON public.zona_fitness_datos;
CREATE TRIGGER otorgar_beneficios_promocion
  AFTER INSERT OR UPDATE OF clientes ON public.zona_fitness_datos
  FOR EACH ROW EXECUTE FUNCTION public.otorgar_beneficios_promocion();

-- 4. Promoción de Enero en el directorio del administrador -------------------------
UPDATE public.zona_fitness_datos z
SET promociones = coalesce(z.promociones, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
    'id', 'promocion-enero-2027',
    'nombre', 'Promoción de Enero',
    'aplicaA', 'Inscripción',
    'precio', '0',
    'fechaInicio', '2026-12-16',
    'fechaFin', '2027-01-31',
    'activa', true,
    'sistema', true,
    'descripcion', 'Inscripción gratis y medición corporal gratis para nuevos inscritos.',
    'beneficios', jsonb_build_object('inscripcionGratis', true, 'medicionGratis', true),
    'elegibilidadMedicion', 'nuevos',
    'diasMedicion', 60
  )),
  updated_at = now()
FROM public.perfiles p
WHERE p.id = z.user_id AND p.rol = 'admin'
  AND NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(coalesce(z.promociones, '[]'::jsonb)) e
    WHERE e->>'id' = 'promocion-enero-2027'
  );

-- 5. Renovación e inscripción en recepción -------------------------------------------
-- Misma firma y comportamiento que la versión 20261205103000 (con el ajuste de método de
-- pago de 20261209100000). Cambios: precio especial de la mensualidad y promoción de
-- inscripción para personas nuevas.
CREATE OR REPLACE FUNCTION public.renovar_en_recepcion(
  p_cliente text, p_tipo text, p_promocion boolean DEFAULT false,
  p_turno bigint DEFAULT NULL, p_operacion uuid DEFAULT NULL, p_previa jsonb DEFAULT NULL,
  p_nombre text DEFAULT NULL, p_telefono text DEFAULT NULL,
  p_promocion_id text DEFAULT NULL, p_metodo text DEFAULT NULL, p_familia uuid DEFAULT NULL, p_anticipado boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  cuenta uuid := auth.uid();
  alta boolean := p_cliente IS NULL;
  anticipado boolean := coalesce(p_anticipado,false);
  metodo text := coalesce(p_metodo,'Efectivo');
  nombre text := regexp_replace(btrim(coalesce(p_nombre,'')), '[[:space:]]+', ' ', 'g');
  telefono text := btrim(coalesce(p_telefono,''));
  cliente text := p_cliente;
  cuota numeric := CASE WHEN alta THEN 50 ELSE 0 END;
  lineas jsonb;
  fuente public.zona_fitness_datos%rowtype;
  ficha jsonb;
  familia public.familias_clientes;
  indice integer;
  oferta jsonb;
  ofertas jsonb;
  navidad text := 'Paquete navideño · 3 meses';
  promo_activa boolean;
  promo_inscripcion jsonb;
  precio_especial numeric;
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

  IF metodo NOT IN ('Efectivo','Tarjeta','Transferencia') THEN
    RAISE EXCEPTION 'Selecciona un método de pago válido para esta operación.';
  END IF;

  IF alta AND anticipado THEN
    RAISE EXCEPTION 'El pago anticipado requiere una membresía existente.';
  END IF;
  IF NOT alta AND p_familia IS NOT NULL THEN
    RAISE EXCEPTION 'Solo puedes elegir una familia al inscribir un cliente.';
  END IF;
  IF p_operacion IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_operacion::text,0));
    SELECT * INTO previo FROM public.renovaciones_recepcion WHERE id = p_operacion;
    IF FOUND THEN
      IF previo.responsable <> cuenta OR coalesce((previo.registro->>'pagoAnticipado')::boolean,false) <> anticipado OR previo.registro->>'metodoPago' IS DISTINCT FROM metodo OR (NOT alta AND previo.cliente_id IS DISTINCT FROM p_cliente)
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
    -- Promoción de inscripción (p. ej. Promoción de Enero): solo personas nuevas.
    promo_inscripcion := public.promocion_inscripcion_vigente(fuente.promociones, hoy);
    IF promo_inscripcion IS NOT NULL THEN
      cuota := coalesce(nullif(promo_inscripcion->>'precio',''),'0')::numeric;
    END IF;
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
    IF ficha->>'fechaInicio' > hoy::text THEN
      RAISE EXCEPTION 'Este cliente ya tiene una membresía programada.';
    END IF;
    IF anticipado THEN
      IF reactivacion OR vence IS NULL OR vence <= hoy THEN
        RAISE EXCEPTION 'El pago anticipado requiere una membresía al día con vencimiento posterior a hoy.';
      END IF;
    ELSIF reactivacion THEN
      inactivo_desde := coalesce(nullif(ficha->>'inactivoDesde','')::date,vence);
      IF inactivo_desde IS NULL THEN
        RAISE EXCEPTION 'La ficha no tiene fecha de inactividad ni vencimiento. Pide a Administración que la revise.';
      END IF;
      IF hoy - inactivo_desde > 45 THEN cuota := 50; END IF;
    ELSIF vence IS NULL OR vence > hoy
      OR (vence = hoy AND (p_tipo IS DISTINCT FROM 'Mensual' OR ficha->>'tipo' IS DISTINCT FROM 'Mensual')) THEN
      RAISE EXCEPTION 'Esta membresía ya tiene vigencia o está programada. Vuelve a buscar al cliente.';
    END IF;
    -- Precio especial individual: solo Administración lo guarda en la ficha.
    IF ficha->>'precioEspecialActivo' = 'true'
      AND coalesce(ficha->>'precioEspecial','') ~ '^[0-9]{1,6}([.][0-9]{1,2})?$'
      AND (ficha->>'precioEspecial')::numeric > 0 THEN
      precio_especial := (ficha->>'precioEspecial')::numeric;
    END IF;
  END IF;
  IF p_tipo IS NULL OR p_tipo NOT IN ('Mensual','Quincenal') THEN RAISE EXCEPTION 'Selecciona una membresía.'; END IF;

  inicio := CASE WHEN (reactivacion OR anticipado) AND vence >= hoy THEN vence + 1 ELSE hoy END;
  tipo := p_tipo;
  importe := CASE WHEN p_tipo = 'Mensual' THEN coalesce(precio_especial, 200) ELSE 125 END;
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
          AND NOT (anticipado AND ficha->>'tipo' IS NOT DISTINCT FROM navidad)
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
    -- La promoción reemplaza la tarifa (también el precio especial): nunca se acumulan descuentos.
    importe := (oferta->>'precio')::numeric;
    IF oferta->>'navidad' = 'true' THEN
      IF anticipado THEN inicio := coalesce(ciclo_anterior, vence); END IF;
      tipo := navidad;
      fin := (inicio + interval '3 months')::date;
    END IF;
  END IF;

  cotizacion := jsonb_build_object('fechaPago',hoy,'fechaInicio',inicio,'fechaFin',fin,'tipo',tipo,
    'precio',importe + cuota,'cuotaInscripcion',cuota,'promocion',coalesce(oferta->>'nombre',''));
  IF precio_especial IS NOT NULL AND p_tipo = 'Mensual' THEN
    cotizacion := cotizacion || CASE WHEN oferta IS NULL
      THEN jsonb_build_object('precioEspecial',precio_especial)
      ELSE jsonb_build_object('precioEspecialOmitido',precio_especial) END;
  END IF;
  IF promo_inscripcion IS NOT NULL THEN
    cotizacion := cotizacion || jsonb_build_object('promocionInscripcion',jsonb_build_object(
      'id',promo_inscripcion->>'id','nombre',promo_inscripcion->>'nombre','cuotaNormal',50,'cuotaCobrada',cuota,
      'medicionGratis',coalesce(promo_inscripcion->'beneficios'->>'medicionGratis','false') = 'true'));
  END IF;
  IF anticipado THEN
    cotizacion := cotizacion || jsonb_build_object('pagoAnticipado',true,'vigenciaActualHasta',greatest(vence, inicio - 1));
  END IF;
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
    IF promo_inscripcion IS NOT NULL THEN
      ficha := ficha || jsonb_build_object('promocionInscripcion', (cotizacion->'promocionInscripcion')
        || jsonb_build_object('fecha',hoy));
    END IF;
    UPDATE public.zona_fitness_datos
      SET clientes = coalesce(fuente.clientes,'[]'::jsonb) || jsonb_build_array(ficha)
      WHERE user_id = fuente.user_id;
  END IF;
  lineas := jsonb_build_array(jsonb_build_object('nombre',
    CASE WHEN alta THEN tipo WHEN reactivacion THEN 'Reactivación · ' || tipo
      WHEN anticipado THEN 'Renovación anticipada · ' || tipo ELSE 'Renovación · ' || tipo END,'cantidad',1,'precio_unitario',importe));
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
    'clienteId',cliente,'numeroRecibo',recibo,'metodoPago',metodo,
    'incluyeInscripcion',cuota > 0 OR promo_inscripcion IS NOT NULL,
    'modalidad',CASE WHEN alta THEN 'Inscripción inicial' WHEN reactivacion THEN 'Reactivación en recepción' ELSE 'Renovación en recepción' END,'cobradoEn',cobro->>'cobrada_en');
  UPDATE public.zona_fitness_datos
  SET clientes = jsonb_set(coalesce(clientes,'[]'::jsonb),ARRAY[indice::text],(ficha - 'inactivoDesde') || jsonb_build_object(
    'tipo',tipo,'precio',importe,'activo',true,'fechaInicio',inicio,'vencimiento',fin,'metodoPago',metodo,
    'promocion',registro->>'promocion',
    'vigenciaAnteriorHasta',CASE WHEN inicio > hoy THEN greatest(vence, inicio - 1) END,'historialMembresias',historial || jsonb_build_array(registro))), updated_at=now()
  WHERE user_id = fuente.user_id;
  IF p_familia IS NOT NULL THEN
    UPDATE public.familias_clientes SET integrantes = array_append(integrantes, cliente) WHERE id = p_familia;
  END IF;
  INSERT INTO public.renovaciones_recepcion(id,responsable,directorio,cliente_id,registro)
  VALUES(p_operacion,cuenta,fuente.user_id,cliente,registro);
  RETURN registro;
END;
$$;

REVOKE ALL ON FUNCTION public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid,boolean) TO authenticated;

-- 6a. Consulta de beneficios de medición ---------------------------------------------
CREATE OR REPLACE FUNCTION public.beneficios_medicion()
RETURNS TABLE(id uuid, cliente_id text, nombre text, telefono text, promocion_id text, promocion_nombre text,
  otorgado_en date, vigente_hasta date, usado_en timestamptz, medicion_fecha date, vencido boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  fuente public.zona_fitness_datos%rowtype;
BEGIN
  IF NOT (coalesce(public.es_admin(), false) OR coalesce(public.es_empleado_activo(), false)) THEN
    RAISE EXCEPTION 'Sin autorización';
  END IF;
  SELECT z.* INTO fuente FROM public.zona_fitness_datos z JOIN public.perfiles p ON p.id = z.user_id
    WHERE p.rol = 'admin' ORDER BY p.creado_en, p.id LIMIT 1;
  RETURN QUERY
    SELECT b.id, b.cliente_id, coalesce(c->>'nombre', 'Cliente sin ficha'),
      coalesce(f.telefono, c->>'telefono', ''), b.promocion_id, b.promocion_nombre,
      b.otorgado_en, b.vigente_hasta, b.usado_en, b.medicion_fecha,
      (b.usado_en IS NULL AND b.vigente_hasta IS NOT NULL AND b.vigente_hasta < hoy)
    FROM public.beneficios_promocion b
    LEFT JOIN LATERAL (
      SELECT e AS c FROM jsonb_array_elements(coalesce(fuente.clientes, '[]'::jsonb)) e
      WHERE e->>'id' = b.cliente_id LIMIT 1
    ) ficha ON true
    LEFT JOIN public.familias_clientes f ON f.directorio = fuente.user_id AND b.cliente_id = ANY(f.integrantes)
    WHERE b.directorio = fuente.user_id AND b.beneficio = 'medicion_corporal'
      AND c->>'archivado' IS DISTINCT FROM 'true' AND c->>'eliminado' IS DISTINCT FROM 'true'
    ORDER BY (b.usado_en IS NOT NULL), b.otorgado_en DESC, b.id;
END;
$$;
REVOKE ALL ON FUNCTION public.beneficios_medicion() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.beneficios_medicion() TO authenticated;

-- 6b. Usar la medición gratis una sola vez -------------------------------------------
-- Reutiliza guardar_y_cobrar_medicion (guarda la medición y la venta del turno) y deja la
-- venta en Q0 dentro de la misma transacción. Si algo falla, no se guarda nada.
CREATE OR REPLACE FUNCTION public.usar_medicion_promocional(
  p_beneficio uuid, p_operacion uuid, p_turno bigint, p_metodo text, p_fecha date, p_datos jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  beneficio public.beneficios_promocion%rowtype;
  fuente public.zona_fitness_datos%rowtype;
  ficha jsonb;
  telefono text;
  resultado jsonb;
BEGIN
  IF NOT (coalesce(public.es_admin(), false) OR coalesce(public.es_empleado_activo(), false)) THEN
    RAISE EXCEPTION 'Sin autorización';
  END IF;
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia de la operación.'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('medicion-promocional:' || p_beneficio::text, 0));

  SELECT * INTO beneficio FROM public.beneficios_promocion WHERE id = p_beneficio FOR UPDATE;
  IF NOT FOUND OR beneficio.beneficio <> 'medicion_corporal' THEN
    RAISE EXCEPTION 'No se encontró el beneficio de medición.';
  END IF;
  IF beneficio.usado_en IS NOT NULL THEN
    IF beneficio.venta_id = p_operacion THEN
      -- Reintento de la misma operación: devuelve la medición ya guardada.
      SELECT to_jsonb(m) INTO resultado FROM public.mediciones_corporales m WHERE m.id::text = beneficio.medicion_id;
      RETURN coalesce(resultado, '{}'::jsonb) || jsonb_build_object('beneficioPromocion', beneficio.promocion_nombre);
    END IF;
    RAISE EXCEPTION 'Este cliente ya utilizó su medición gratis el %.', to_char(beneficio.medicion_fecha, 'DD/MM/YYYY');
  END IF;
  IF beneficio.vigente_hasta IS NOT NULL AND beneficio.vigente_hasta < hoy THEN
    RAISE EXCEPTION 'La medición gratis venció el %. Registra el cobro normal.', to_char(beneficio.vigente_hasta, 'DD/MM/YYYY');
  END IF;

  SELECT z.* INTO fuente FROM public.zona_fitness_datos z WHERE z.user_id = beneficio.directorio;
  SELECT c INTO ficha FROM jsonb_array_elements(coalesce(fuente.clientes, '[]'::jsonb)) c
    WHERE c->>'id' = beneficio.cliente_id LIMIT 1;
  IF ficha IS NULL OR ficha->>'archivado' = 'true' OR ficha->>'eliminado' = 'true' THEN
    RAISE EXCEPTION 'La ficha de este cliente ya no está disponible.';
  END IF;
  SELECT f.telefono INTO telefono FROM public.familias_clientes f
    WHERE f.directorio = beneficio.directorio AND beneficio.cliente_id = ANY(f.integrantes) LIMIT 1;
  telefono := coalesce(nullif(btrim(ficha->>'telefono'), ''), telefono);

  -- Literales sin tipo: se adaptan a la firma vigente de guardar_y_cobrar_medicion.
  EXECUTE format(
    'SELECT to_jsonb(r) FROM public.guardar_y_cobrar_medicion(p_operacion => %L, p_turno => %L, p_metodo => %L, '
    'p_cliente => %L, p_fecha => %L, p_datos => %L, p_nombre => %L, p_telefono => %L) r',
    p_operacion, p_turno, coalesce(p_metodo, 'Efectivo'), beneficio.cliente_id, p_fecha, p_datos,
    ficha->>'nombre', telefono)
  INTO resultado;
  IF resultado IS NULL OR NOT resultado ? 'id' THEN
    RAISE EXCEPTION 'No se pudo guardar la medición.';
  END IF;

  UPDATE public.ventas_detalle
    SET precio_unitario = 0,
        nombre = left(nombre || ' · ' || beneficio.promocion_nombre, 200)
    WHERE venta_id = p_operacion;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró el cobro de la medición en caja.';
  END IF;
  UPDATE public.ventas SET total = 0 WHERE id = p_operacion;

  UPDATE public.beneficios_promocion
    SET usado_en = now(), usado_por = auth.uid(), medicion_id = resultado->>'id',
        medicion_fecha = p_fecha, venta_id = p_operacion
    WHERE id = beneficio.id;

  RETURN resultado || jsonb_build_object('beneficioPromocion', beneficio.promocion_nombre);
END;
$$;
REVOKE ALL ON FUNCTION public.usar_medicion_promocional(uuid, uuid, bigint, text, date, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.usar_medicion_promocional(uuid, uuid, bigint, text, date, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
