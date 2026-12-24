-- =====================================================================
-- Cierre de caja diario único (como BATCYMS)
-- ---------------------------------------------------------------------
-- * Un solo cierre por fecha (día de Guatemala, de 00:00 a 00:00).
-- * Apertura: una por fecha, con el sencillo inicial contado por billetes
--   o por total. El sencillo va aparte: no se suma al esperado ni al contado.
-- * Movimientos de caja (gastos y depósitos) con origen. Solo
--   Administración los anula o corrige, siempre con motivo. Si se
--   registran después del cierre quedan marcados como posteriores.
-- * Cierre con copia inmutable de ventas y movimientos.
--   Esperado = ventas en efectivo + membresías en efectivo
--              - gastos de caja - depósitos.
--   Diferencia = contado (sin sencillo) - esperado; si no es 0 exige
--   explicación. Cada cierre lleva su huella.
-- * Solo Administración cuenta y confirma; sin doble cierre ni duplicados
--   al reintentar. Un cierre confirmado ya no se corrige.
-- * Felynx se muestra aparte y no entra en el esperado.
-- * Recepción registra la apertura y los movimientos de hoy y ve lo suyo.
--
-- Solo crea objetos nuevos con prefijo caja_. NO toca las tablas,
-- vistas ni funciones de cierres_efectivo* / cierre_efectivo_*.
-- =====================================================================

BEGIN;

-- ---------------------------------------------------------------------
-- 1. Configuración: fecha de publicación (primer día que se cierra)
-- ---------------------------------------------------------------------
CREATE TABLE public.caja_configuracion (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  fecha_inicio date NOT NULL
);

INSERT INTO public.caja_configuracion (id, fecha_inicio)
VALUES (true, (now() AT TIME ZONE 'America/Guatemala')::date)
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------
-- 2. Tablas
-- ---------------------------------------------------------------------
CREATE TABLE public.caja_aperturas (
  id uuid PRIMARY KEY,                                   -- id de operación
  fecha date NOT NULL UNIQUE,
  sencillo numeric(12,2) NOT NULL CHECK (sencillo >= 0),
  denominaciones jsonb CHECK (denominaciones IS NULL OR jsonb_typeof(denominaciones) = 'object'),
  registrada_por uuid NOT NULL REFERENCES public.perfiles(id),
  registrada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  corregida_por uuid REFERENCES public.perfiles(id),
  corregida_en timestamptz,
  motivo_correccion text,
  UNIQUE (id, fecha),
  CHECK ((corregida_por IS NULL AND corregida_en IS NULL AND motivo_correccion IS NULL)
      OR (corregida_por IS NOT NULL AND corregida_en IS NOT NULL
          AND char_length(btrim(motivo_correccion)) BETWEEN 3 AND 300))
);

CREATE TABLE public.caja_aperturas_cambios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  apertura_id uuid NOT NULL REFERENCES public.caja_aperturas(id),
  antes jsonb NOT NULL,
  despues jsonb NOT NULL,
  motivo text NOT NULL CHECK (char_length(btrim(motivo)) BETWEEN 3 AND 300),
  por uuid NOT NULL REFERENCES public.perfiles(id),
  en timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX caja_aperturas_cambios_apertura ON public.caja_aperturas_cambios (apertura_id, en);

CREATE TABLE public.caja_movimientos (
  id uuid PRIMARY KEY,                                   -- id de operación
  fecha date NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('gasto','deposito')),
  monto numeric(12,2) NOT NULL CHECK (monto > 0),
  descripcion text NOT NULL CHECK (char_length(btrim(descripcion)) BETWEEN 3 AND 200),
  origen text NOT NULL CHECK (origen IN ('recepcion','administracion')),
  corrige_a uuid REFERENCES public.caja_movimientos(id),
  posterior_al_cierre boolean NOT NULL DEFAULT false,
  creado_por uuid NOT NULL REFERENCES public.perfiles(id),
  creado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  anulado_en timestamptz,
  anulado_por uuid REFERENCES public.perfiles(id),
  motivo_anulacion text,
  CHECK ((anulado_en IS NULL AND anulado_por IS NULL AND motivo_anulacion IS NULL)
      OR (anulado_en IS NOT NULL AND anulado_por IS NOT NULL
          AND char_length(btrim(motivo_anulacion)) BETWEEN 3 AND 300))
);
CREATE UNIQUE INDEX caja_movimientos_corrige_a_unico ON public.caja_movimientos (corrige_a) WHERE corrige_a IS NOT NULL;
CREATE INDEX caja_movimientos_fecha ON public.caja_movimientos (fecha, creado_en);
CREATE INDEX caja_movimientos_creado_por ON public.caja_movimientos (creado_por, fecha);

-- Conteo del efectivo SIN el sencillo inicial.
CREATE TABLE public.caja_conteos (
  id uuid PRIMARY KEY,                                   -- id de operación
  fecha date NOT NULL,
  numero integer NOT NULL CHECK (numero >= 1),
  contado numeric(12,2) NOT NULL CHECK (contado >= 0),
  denominaciones jsonb CHECK (denominaciones IS NULL OR jsonb_typeof(denominaciones) = 'object'),
  motivo text CHECK (motivo IS NULL OR char_length(motivo) <= 300),
  contado_por uuid NOT NULL REFERENCES public.perfiles(id),
  contado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (fecha, numero),
  UNIQUE (id, fecha),
  CHECK (numero = 1 OR char_length(btrim(coalesce(motivo, ''))) >= 3)
);

CREATE TABLE public.caja_cierres (
  id uuid PRIMARY KEY,                                   -- id de operación
  fecha date NOT NULL UNIQUE,
  conteo_id uuid NOT NULL UNIQUE,
  apertura_id uuid,
  sencillo_inicial numeric(12,2),                        -- aparte, no se suma
  ventas_efectivo numeric(12,2) NOT NULL,
  membresias_efectivo numeric(12,2) NOT NULL,
  gastos numeric(12,2) NOT NULL,
  depositos numeric(12,2) NOT NULL,
  esperado numeric(12,2) NOT NULL,
  contado numeric(12,2) NOT NULL,
  diferencia numeric(12,2) NOT NULL,
  explicacion text,
  calculo jsonb NOT NULL,
  huella text NOT NULL CHECK (huella ~ '^[0-9a-f]{64}$'),
  confirmado_por uuid NOT NULL REFERENCES public.perfiles(id),
  confirmado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (conteo_id, fecha) REFERENCES public.caja_conteos (id, fecha),
  FOREIGN KEY (apertura_id, fecha) REFERENCES public.caja_aperturas (id, fecha),
  CHECK (esperado = ventas_efectivo + membresias_efectivo - gastos - depositos),
  CHECK (diferencia = contado - esperado),
  CHECK (explicacion IS NULL OR char_length(explicacion) <= 300),
  CHECK (diferencia = 0 OR char_length(btrim(coalesce(explicacion, ''))) >= 3)
);

-- ---------------------------------------------------------------------
-- 3. Protección de los registros (triggers)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.caja_bloquear_cambios()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'Este registro de caja no se puede modificar ni borrar.';
END
$$;

CREATE FUNCTION public.caja_dia_abierto()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = NEW.fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado.';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.caja_aperturas_proteger()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'La apertura de caja no se puede borrar.';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.fecha IS DISTINCT FROM OLD.fecha
     OR NEW.registrada_por IS DISTINCT FROM OLD.registrada_por
     OR NEW.registrada_en IS DISTINCT FROM OLD.registrada_en THEN
    RAISE EXCEPTION 'La apertura de caja solo se puede corregir en el sencillo.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = OLD.fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado; la apertura ya no se corrige.';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.caja_movimientos_proteger()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- La marca la decide la base, no quien registra.
    NEW.posterior_al_cierre := EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = NEW.fecha);
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Los movimientos de caja no se borran; se anulan con motivo.';
  END IF;
  IF OLD.anulado_en IS NOT NULL THEN
    RAISE EXCEPTION 'Ese movimiento ya está anulado.';
  END IF;
  IF NEW.anulado_en IS NULL
     OR (to_jsonb(NEW) - ARRAY['anulado_en','anulado_por','motivo_anulacion'])
        <> (to_jsonb(OLD) - ARRAY['anulado_en','anulado_por','motivo_anulacion']) THEN
    RAISE EXCEPTION 'Un movimiento de caja solo se puede anular.';
  END IF;
  IF NOT OLD.posterior_al_cierre
     AND EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = OLD.fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado; el movimiento quedó en el cierre.';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER caja_aperturas_dia_abierto BEFORE INSERT ON public.caja_aperturas
  FOR EACH ROW EXECUTE FUNCTION public.caja_dia_abierto();
CREATE TRIGGER caja_aperturas_proteger BEFORE UPDATE OR DELETE ON public.caja_aperturas
  FOR EACH ROW EXECUTE FUNCTION public.caja_aperturas_proteger();
CREATE TRIGGER caja_aperturas_sin_vaciar BEFORE TRUNCATE ON public.caja_aperturas
  FOR EACH STATEMENT EXECUTE FUNCTION public.caja_bloquear_cambios();

CREATE TRIGGER caja_aperturas_cambios_inmutable BEFORE UPDATE OR DELETE ON public.caja_aperturas_cambios
  FOR EACH ROW EXECUTE FUNCTION public.caja_bloquear_cambios();
CREATE TRIGGER caja_aperturas_cambios_sin_vaciar BEFORE TRUNCATE ON public.caja_aperturas_cambios
  FOR EACH STATEMENT EXECUTE FUNCTION public.caja_bloquear_cambios();

CREATE TRIGGER caja_movimientos_proteger BEFORE INSERT OR UPDATE OR DELETE ON public.caja_movimientos
  FOR EACH ROW EXECUTE FUNCTION public.caja_movimientos_proteger();
CREATE TRIGGER caja_movimientos_sin_vaciar BEFORE TRUNCATE ON public.caja_movimientos
  FOR EACH STATEMENT EXECUTE FUNCTION public.caja_bloquear_cambios();

CREATE TRIGGER caja_conteos_dia_abierto BEFORE INSERT ON public.caja_conteos
  FOR EACH ROW EXECUTE FUNCTION public.caja_dia_abierto();
CREATE TRIGGER caja_conteos_inmutable BEFORE UPDATE OR DELETE ON public.caja_conteos
  FOR EACH ROW EXECUTE FUNCTION public.caja_bloquear_cambios();
CREATE TRIGGER caja_conteos_sin_vaciar BEFORE TRUNCATE ON public.caja_conteos
  FOR EACH STATEMENT EXECUTE FUNCTION public.caja_bloquear_cambios();

CREATE TRIGGER caja_cierres_inmutable BEFORE UPDATE OR DELETE ON public.caja_cierres
  FOR EACH ROW EXECUTE FUNCTION public.caja_bloquear_cambios();
CREATE TRIGGER caja_cierres_sin_vaciar BEFORE TRUNCATE ON public.caja_cierres
  FOR EACH STATEMENT EXECUTE FUNCTION public.caja_bloquear_cambios();

CREATE TRIGGER caja_configuracion_inmutable BEFORE UPDATE OR DELETE ON public.caja_configuracion
  FOR EACH ROW EXECUTE FUNCTION public.caja_bloquear_cambios();

-- ---------------------------------------------------------------------
-- 4. Auxiliares (sin SECURITY DEFINER; no se exponen)
-- ---------------------------------------------------------------------
CREATE FUNCTION public.caja_fecha_hoy()
RETURNS date LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (now() AT TIME ZONE 'America/Guatemala')::date
$$;

CREATE FUNCTION public.caja_fecha_inicio()
RETURNS date LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT c.fecha_inicio FROM public.caja_configuracion c WHERE c.id
$$;

CREATE FUNCTION public.caja_inicio(p_fecha date)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT p_fecha::timestamp AT TIME ZONE 'America/Guatemala'
$$;

CREATE FUNCTION public.caja_monto_valido(p_monto numeric, p_minimo numeric)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(p_monto >= p_minimo AND p_monto <= 9999999.99
                  AND scale(trim_scale(p_monto)) <= 2, false)
$$;

CREATE FUNCTION public.caja_denominaciones_total(p_denominaciones jsonb)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = '' AS $$
DECLARE
  v_clave text;
  v_valor jsonb;
  v_total numeric := 0;
BEGIN
  IF jsonb_typeof(p_denominaciones) <> 'object' THEN
    RAISE EXCEPTION 'Revisa la cantidad de billetes y monedas.';
  END IF;
  FOR v_clave, v_valor IN SELECT e.key, e.value FROM jsonb_each(p_denominaciones) e LOOP
    IF v_clave NOT IN ('200','100','50','20','10','5','1','0.50','0.25','0.10','0.05')
       OR (CASE WHEN jsonb_typeof(v_valor) <> 'number' THEN true
                WHEN (v_valor #>> '{}')::numeric <> trunc((v_valor #>> '{}')::numeric) THEN true
                WHEN (v_valor #>> '{}')::numeric NOT BETWEEN 0 AND 99999 THEN true
                ELSE false END) THEN
      RAISE EXCEPTION 'Revisa la cantidad de billetes y monedas.';
    END IF;
    v_total := v_total + v_clave::numeric * (v_valor #>> '{}')::numeric;
  END LOOP;
  RETURN v_total;
END
$$;

CREATE FUNCTION public.caja_usuario_activo()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT EXISTS (SELECT 1 FROM public.perfiles p
                 WHERE p.id = auth.uid() AND p.activo AND p.rol IN ('admin','empleado'))
$$;

CREATE FUNCTION public.caja_es_admin()
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(public.es_admin(), false)
     AND EXISTS (SELECT 1 FROM public.perfiles p
                 WHERE p.id = auth.uid() AND p.activo AND p.rol = 'admin')
$$;

CREATE FUNCTION public.caja_exigir_usuario()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF NOT public.caja_usuario_activo() THEN
    RAISE EXCEPTION 'Tu usuario no tiene acceso a la caja.';
  END IF;
END
$$;

CREATE FUNCTION public.caja_exigir_admin()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF NOT public.caja_es_admin() THEN
    RAISE EXCEPTION 'Solo Administración puede hacer esto en la caja.';
  END IF;
END
$$;

-- Recepción: solo hoy. Administración: desde la publicación hasta hoy.
CREATE FUNCTION public.caja_validar_fecha(p_fecha date, p_admin boolean)
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF p_fecha IS NULL THEN
    RAISE EXCEPTION 'Falta la fecha.';
  END IF;
  IF p_admin THEN
    IF p_fecha < public.caja_fecha_inicio() OR p_fecha > public.caja_fecha_hoy() THEN
      RAISE EXCEPTION 'Esa fecha está fuera del cierre de caja (empieza el %).',
        to_char(public.caja_fecha_inicio(), 'DD/MM/YYYY');
    END IF;
  ELSIF p_fecha <> public.caja_fecha_hoy() THEN
    RAISE EXCEPTION 'Recepción solo puede registrar la caja de hoy.';
  END IF;
END
$$;

-- Todos los que escriben en la caja de una fecha se ponen en fila.
CREATE FUNCTION public.caja_bloquear(p_fecha date)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('caja'), (p_fecha - date '2000-01-01'));
END
$$;

CREATE FUNCTION public.caja_apertura_json(p_fecha date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', a.id, 'fecha', a.fecha, 'sencillo', a.sencillo, 'denominaciones', a.denominaciones,
    'registrada_por', coalesce(pr.nombre_completo, 'Sin nombre'), 'registrada_en', a.registrada_en,
    'corregida', a.corregida_en IS NOT NULL, 'corregida_por', pc.nombre_completo,
    'corregida_en', a.corregida_en, 'motivo_correccion', a.motivo_correccion)
  FROM public.caja_aperturas a
  LEFT JOIN public.perfiles pr ON pr.id = a.registrada_por
  LEFT JOIN public.perfiles pc ON pc.id = a.corregida_por
  WHERE a.fecha = p_fecha
$$;

CREATE FUNCTION public.caja_movimientos_lista(p_desde date, p_hasta date, p_usuario uuid, p_solo_posteriores boolean)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'fecha', m.fecha, 'tipo', m.tipo, 'monto', m.monto, 'descripcion', m.descripcion,
    'origen', m.origen, 'corrige_a', m.corrige_a, 'posterior_al_cierre', m.posterior_al_cierre,
    'creado_por', coalesce(pc.nombre_completo, 'Sin nombre'), 'creado_en', m.creado_en,
    'propio', m.creado_por = auth.uid(),
    'anulado', m.anulado_en IS NOT NULL, 'anulado_en', m.anulado_en,
    'anulado_por', pa.nombre_completo, 'motivo_anulacion', m.motivo_anulacion
  ) ORDER BY m.fecha DESC, m.creado_en DESC, m.id), '[]'::jsonb)
  FROM public.caja_movimientos m
  LEFT JOIN public.perfiles pc ON pc.id = m.creado_por
  LEFT JOIN public.perfiles pa ON pa.id = m.anulado_por
  WHERE m.fecha BETWEEN p_desde AND p_hasta
    AND (p_usuario IS NULL OR m.creado_por = p_usuario)
    AND (NOT p_solo_posteriores OR m.posterior_al_cierre)
$$;

CREATE FUNCTION public.caja_conteos_lista(p_fecha date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id, 'numero', k.numero, 'contado', k.contado, 'denominaciones', k.denominaciones,
    'motivo', k.motivo, 'contado_por', coalesce(p.nombre_completo, 'Sin nombre'), 'contado_en', k.contado_en
  ) ORDER BY k.numero), '[]'::jsonb)
  FROM public.caja_conteos k
  LEFT JOIN public.perfiles p ON p.id = k.contado_por
  WHERE k.fecha = p_fecha
$$;

-- Cálculo del día. Zona horaria fija para que la huella no cambie
-- según la sesión.
CREATE FUNCTION public.caja_calculo(p_fecha date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' SET timezone = 'UTC' AS $$
WITH r AS (
  SELECT public.caja_inicio(p_fecha) AS desde, public.caja_inicio(p_fecha + 1) AS hasta
),
cobros AS (
  SELECT vt.id::text AS id, vt.cobrada_en, vt.total, vt.metodo_pago,
         vt.anulada_en IS NOT NULL AS anulada,
         EXISTS (SELECT 1 FROM public.renovaciones_recepcion rr WHERE rr.id = vt.id) AS membresia,
         coalesce(to_jsonb(vt)->>'nombre_cajero', 'Sin nombre') AS cajero
  FROM public.ventas vt, r
  WHERE vt.cobrada_en >= r.desde AND vt.cobrada_en < r.hasta
),
v AS (
  SELECT
    coalesce(sum(total) FILTER (WHERE metodo_pago = 'Efectivo' AND NOT anulada AND NOT membresia), 0)::numeric(12,2) AS ventas,
    coalesce(sum(total) FILTER (WHERE metodo_pago = 'Efectivo' AND NOT anulada AND membresia), 0)::numeric(12,2) AS membresias,
    coalesce(sum(total) FILTER (WHERE metodo_pago = 'Tarjeta' AND NOT anulada), 0)::numeric(12,2) AS tarjeta,
    coalesce(sum(total) FILTER (WHERE metodo_pago = 'Transferencia' AND NOT anulada), 0)::numeric(12,2) AS transferencia,
    coalesce(sum(total) FILTER (WHERE metodo_pago = 'Depósito' AND NOT anulada), 0)::numeric(12,2) AS deposito,
    count(*) FILTER (WHERE NOT anulada) AS cantidad,
    count(*) FILTER (WHERE anulada) AS anuladas,
    coalesce(sum(total) FILTER (WHERE anulada), 0)::numeric(12,2) AS total_anulado
  FROM cobros
),
mov AS (
  SELECT m.id, m.tipo, m.monto, m.descripcion, m.origen, m.creado_en,
         coalesce(p.nombre_completo, 'Sin nombre') AS registro
  FROM public.caja_movimientos m
  LEFT JOIN public.perfiles p ON p.id = m.creado_por
  WHERE m.fecha = p_fecha AND m.anulado_en IS NULL AND NOT m.posterior_al_cierre
),
fin AS (
  SELECT f.id, f.concepto, f.monto, f.creado_en
  FROM public.finanzas_pagos f
  WHERE f.fecha_pago = p_fecha AND f.origen = 'caja' AND f.metodo = 'Efectivo' AND f.anulado_en IS NULL
),
t AS (
  SELECT
    (SELECT coalesce(sum(monto), 0) FROM mov WHERE tipo = 'gasto')::numeric(12,2) AS gastos_mov,
    (SELECT coalesce(sum(monto), 0) FROM fin)::numeric(12,2) AS gastos_fin,
    (SELECT coalesce(sum(monto), 0) FROM mov WHERE tipo = 'deposito')::numeric(12,2) AS depositos
),
fx AS (
  SELECT count(*) AS cantidad,
         coalesce(sum(fv.total) FILTER (WHERE fv.metodo_pago = 'Efectivo'), 0)::numeric(12,2) AS efectivo,
         coalesce(sum(fv.total), 0)::numeric(12,2) AS total
  FROM public.felynx_ventas fv, r
  WHERE fv.creada_en >= r.desde AND fv.creada_en < r.hasta
    AND to_jsonb(fv)->>'anulada_en' IS NULL
)
SELECT jsonb_build_object(
  'fecha', p_fecha, 'desde', r.desde, 'hasta', r.hasta,
  'ventas_efectivo', v.ventas, 'membresias_efectivo', v.membresias,
  'tarjeta', v.tarjeta, 'transferencia', v.transferencia, 'deposito', v.deposito,
  'cantidad_ventas', v.cantidad, 'anuladas_cantidad', v.anuladas, 'anuladas_total', v.total_anulado,
  'gastos_movimientos', t.gastos_mov, 'gastos_finanzas', t.gastos_fin,
  'gastos', t.gastos_mov + t.gastos_fin, 'depositos', t.depositos,
  'esperado', v.ventas + v.membresias - t.gastos_mov - t.gastos_fin - t.depositos,
  'por_metodo', (SELECT coalesce(jsonb_object_agg(x.metodo, x.total), '{}'::jsonb)
                 FROM (SELECT coalesce(metodo_pago, 'Sin método') AS metodo, sum(total)::numeric(12,2) AS total
                       FROM cobros WHERE NOT anulada GROUP BY 1) x),
  'por_cajero', (SELECT coalesce(jsonb_agg(jsonb_build_object('cajero', x.cajero, 'efectivo', x.efectivo,
                                                              'total', x.total, 'cantidad', x.cantidad)
                                           ORDER BY x.cajero), '[]'::jsonb)
                 FROM (SELECT cajero,
                              coalesce(sum(total) FILTER (WHERE metodo_pago = 'Efectivo'), 0)::numeric(12,2) AS efectivo,
                              coalesce(sum(total), 0)::numeric(12,2) AS total, count(*) AS cantidad
                       FROM cobros WHERE NOT anulada GROUP BY cajero) x),
  'ventas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'cobrada_en', c.cobrada_en,
                                                          'metodo', c.metodo_pago, 'total', c.total,
                                                          'membresia', c.membresia, 'anulada', c.anulada,
                                                          'cajero', c.cajero)
                                       ORDER BY c.cobrada_en, c.id), '[]'::jsonb)
             FROM cobros c),
  'movimientos', (SELECT coalesce(jsonb_agg(to_jsonb(m) ORDER BY m.creado_en, m.id), '[]'::jsonb) FROM mov m),
  'finanzas', (SELECT coalesce(jsonb_agg(to_jsonb(f) ORDER BY f.creado_en, f.id), '[]'::jsonb) FROM fin f),
  'felynx', jsonb_build_object('cantidad', fx.cantidad, 'efectivo', fx.efectivo, 'total', fx.total,
                               'informativo', true)
)
FROM r, v, t, fx
$$;

CREATE FUNCTION public.caja_huella(p_calculo jsonb, p_conteo_id uuid, p_apertura jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(p_calculo, p_conteo_id, p_apertura)::text, 'UTF8')), 'hex')
$$;

-- Situación de un día abierto. Antes del primer conteo es a ciegas:
-- no muestra ventas ni esperado.
CREATE FUNCTION public.caja_situacion(p_fecha date)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' SET timezone = 'UTC' AS $$
DECLARE
  v_conteo public.caja_conteos%ROWTYPE;
  v_ap jsonb;
  v_calculo jsonb;
  v_esperado numeric(12,2);
  v_base jsonb;
BEGIN
  SELECT jsonb_build_object('id', a.id, 'sencillo', a.sencillo, 'denominaciones', a.denominaciones)
    INTO v_ap
    FROM public.caja_aperturas a WHERE a.fecha = p_fecha;
  SELECT * INTO v_conteo
    FROM public.caja_conteos k WHERE k.fecha = p_fecha
    ORDER BY k.numero DESC LIMIT 1;

  v_base := jsonb_build_object(
    'fecha', p_fecha, 'cerrada', false, 'en_curso', p_fecha = public.caja_fecha_hoy(),
    'apertura', public.caja_apertura_json(p_fecha),
    'movimientos', public.caja_movimientos_lista(p_fecha, p_fecha, NULL, false));

  IF v_conteo.id IS NULL THEN
    RETURN v_base || jsonb_build_object('a_ciegas', true, 'conteo', NULL);
  END IF;

  v_calculo := public.caja_calculo(p_fecha);
  v_esperado := (v_calculo->>'esperado')::numeric;
  RETURN v_base || jsonb_build_object(
    'a_ciegas', false,
    'conteo', jsonb_build_object('id', v_conteo.id, 'numero', v_conteo.numero, 'contado', v_conteo.contado),
    'conteos', public.caja_conteos_lista(p_fecha),
    'calculo', v_calculo,
    'sencillo_inicial', v_ap->'sencillo',
    'esperado', v_esperado,
    'contado', v_conteo.contado,
    'diferencia', v_conteo.contado - v_esperado,
    'huella', public.caja_huella(v_calculo, v_conteo.id, v_ap));
END
$$;

-- Detalle de un día cerrado: la copia guardada y lo que pasó después.
CREATE FUNCTION public.caja_detalle_interno(p_fecha date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
WITH c AS (
  SELECT * FROM public.caja_cierres WHERE fecha = p_fecha
),
r AS (
  SELECT public.caja_inicio(p_fecha) AS desde, public.caja_inicio(p_fecha + 1) AS hasta
),
sv AS (
  SELECT e->>'id' AS id, coalesce((e->>'anulada')::boolean, false) AS anulada
  FROM c, jsonb_array_elements(c.calculo->'ventas') e
),
sf AS (
  SELECT (e->>'id')::uuid AS id, (e->>'monto')::numeric AS monto
  FROM c, jsonb_array_elements(c.calculo->'finanzas') e
),
vn AS (
  SELECT vt.id::text AS id, vt.cobrada_en, vt.metodo_pago AS metodo, vt.total,
         vt.anulada_en IS NOT NULL AS anulada,
         coalesce(to_jsonb(vt)->>'nombre_cajero', 'Sin nombre') AS cajero
  FROM public.ventas vt, r
  WHERE vt.cobrada_en >= r.desde AND vt.cobrada_en < r.hasta
    AND NOT EXISTS (SELECT 1 FROM sv WHERE sv.id = vt.id::text)
),
va AS (
  SELECT vt.id::text AS id, vt.cobrada_en, vt.metodo_pago AS metodo, vt.total,
         vt.anulada_en, vt.motivo_anulacion
  FROM public.ventas vt, r
  WHERE vt.cobrada_en >= r.desde AND vt.cobrada_en < r.hasta AND vt.anulada_en IS NOT NULL
    AND EXISTS (SELECT 1 FROM sv WHERE sv.id = vt.id::text AND NOT sv.anulada)
),
fn AS (
  SELECT f.id, f.concepto, f.monto, f.creado_en
  FROM public.finanzas_pagos f
  WHERE f.fecha_pago = p_fecha AND f.origen = 'caja' AND f.metodo = 'Efectivo' AND f.anulado_en IS NULL
    AND NOT EXISTS (SELECT 1 FROM sf WHERE sf.id = f.id)
),
fc AS (
  SELECT sf.id, sf.monto AS monto_en_cierre, f.monto AS monto_actual, f.concepto,
         f.anulado_en, f.anulado_motivo
  FROM sf
  LEFT JOIN public.finanzas_pagos f ON f.id = sf.id
  WHERE f.id IS NULL
     OR NOT (f.fecha_pago = p_fecha AND f.origen = 'caja' AND f.metodo = 'Efectivo'
             AND f.anulado_en IS NULL AND f.monto = sf.monto)
)
SELECT jsonb_build_object(
  'fecha', c.fecha, 'cerrada', true, 'a_ciegas', false,
  'cierre', jsonb_build_object(
    'id', c.id, 'conteo_id', c.conteo_id, 'apertura_id', c.apertura_id,
    'sencillo_inicial', c.sencillo_inicial,
    'ventas_efectivo', c.ventas_efectivo, 'membresias_efectivo', c.membresias_efectivo,
    'gastos', c.gastos, 'depositos', c.depositos, 'esperado', c.esperado,
    'contado', c.contado, 'diferencia', c.diferencia, 'explicacion', c.explicacion,
    'huella', c.huella, 'confirmado_por', coalesce(p.nombre_completo, 'Sin nombre'),
    'confirmado_en', c.confirmado_en),
  'calculo', c.calculo,
  'apertura', public.caja_apertura_json(c.fecha),
  'conteos', public.caja_conteos_lista(c.fecha),
  'movimientos', public.caja_movimientos_lista(c.fecha, c.fecha, NULL, false),
  'posteriores', jsonb_build_object(
    'hay', EXISTS (SELECT 1 FROM vn) OR EXISTS (SELECT 1 FROM va)
        OR EXISTS (SELECT 1 FROM fn) OR EXISTS (SELECT 1 FROM fc)
        OR EXISTS (SELECT 1 FROM public.caja_movimientos m
                   WHERE m.fecha = c.fecha AND m.posterior_al_cierre),
    'ventas_nuevas', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.cobrada_en, x.id), '[]'::jsonb) FROM vn x),
    'ventas_anuladas', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.cobrada_en, x.id), '[]'::jsonb) FROM va x),
    'movimientos', public.caja_movimientos_lista(c.fecha, c.fecha, NULL, true),
    'finanzas_nuevas', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.creado_en, x.id), '[]'::jsonb) FROM fn x),
    'finanzas_cambiadas', (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.id), '[]'::jsonb) FROM fc x))
)
FROM c
LEFT JOIN public.perfiles p ON p.id = c.confirmado_por
$$;

-- ---------------------------------------------------------------------
-- 5. Funciones públicas: Recepción y Administración
-- ---------------------------------------------------------------------

-- Apertura del día con el sencillo inicial (por billetes o por total).
CREATE FUNCTION public.caja_abrir(p_fecha date, p_sencillo numeric, p_denominaciones jsonb, p_operacion uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_admin boolean;
  v_ap public.caja_aperturas%ROWTYPE;
BEGIN
  PERFORM public.caja_exigir_usuario();
  v_admin := public.caja_es_admin();
  IF p_operacion IS NULL THEN
    RAISE EXCEPTION 'Falta la referencia de la operación.';
  END IF;
  p_fecha := coalesce(p_fecha, public.caja_fecha_hoy());
  PERFORM public.caja_bloquear(p_fecha);

  -- Reintento de la misma operación: devuelve lo ya guardado.
  SELECT * INTO v_ap FROM public.caja_aperturas a WHERE a.id = p_operacion;
  IF FOUND THEN
    IF v_ap.fecha <> p_fecha OR v_ap.registrada_por IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'La referencia corresponde a otra apertura.';
    END IF;
    RETURN public.caja_apertura_json(v_ap.fecha) || jsonb_build_object('ya', true);
  END IF;

  PERFORM public.caja_validar_fecha(p_fecha, v_admin);
  IF NOT public.caja_monto_valido(p_sencillo, 0) THEN
    RAISE EXCEPTION 'Revisa el monto del sencillo.';
  END IF;
  IF p_denominaciones IS NOT NULL AND public.caja_denominaciones_total(p_denominaciones) <> p_sencillo THEN
    RAISE EXCEPTION 'El total no coincide con los billetes y monedas.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = p_fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.caja_aperturas a WHERE a.fecha = p_fecha) THEN
    RAISE EXCEPTION 'Ese día ya tiene apertura.';
  END IF;

  INSERT INTO public.caja_aperturas (id, fecha, sencillo, denominaciones, registrada_por, registrada_en)
  VALUES (p_operacion, p_fecha, p_sencillo, p_denominaciones, auth.uid(), clock_timestamp());

  RETURN public.caja_apertura_json(p_fecha) || jsonb_build_object('ya', false);
END
$$;

-- Corrección del sencillo: solo Administración, con motivo, día abierto.
CREATE FUNCTION public.caja_corregir_apertura(p_apertura_id uuid, p_sencillo numeric, p_denominaciones jsonb, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_ap public.caja_aperturas%ROWTYPE;
  v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  PERFORM public.caja_exigir_admin();
  IF char_length(v_motivo) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Escribe el motivo de la corrección (de 3 a 300 caracteres).';
  END IF;
  IF NOT public.caja_monto_valido(p_sencillo, 0) THEN
    RAISE EXCEPTION 'Revisa el monto del sencillo.';
  END IF;
  IF p_denominaciones IS NOT NULL AND public.caja_denominaciones_total(p_denominaciones) <> p_sencillo THEN
    RAISE EXCEPTION 'El total no coincide con los billetes y monedas.';
  END IF;

  SELECT * INTO v_ap FROM public.caja_aperturas a WHERE a.id = p_apertura_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró la apertura.';
  END IF;
  PERFORM public.caja_bloquear(v_ap.fecha);
  SELECT * INTO v_ap FROM public.caja_aperturas a WHERE a.id = p_apertura_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = v_ap.fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado; la apertura ya no se corrige.';
  END IF;

  IF v_ap.sencillo = p_sencillo AND v_ap.denominaciones IS NOT DISTINCT FROM p_denominaciones THEN
    RETURN public.caja_apertura_json(v_ap.fecha) || jsonb_build_object('sin_cambio', true);
  END IF;

  INSERT INTO public.caja_aperturas_cambios (apertura_id, antes, despues, motivo, por, en)
  VALUES (v_ap.id,
          jsonb_build_object('sencillo', v_ap.sencillo, 'denominaciones', v_ap.denominaciones),
          jsonb_build_object('sencillo', p_sencillo::numeric(12,2), 'denominaciones', p_denominaciones),
          v_motivo, auth.uid(), clock_timestamp());

  UPDATE public.caja_aperturas
     SET sencillo = p_sencillo, denominaciones = p_denominaciones,
         corregida_por = auth.uid(), corregida_en = clock_timestamp(), motivo_correccion = v_motivo
   WHERE id = v_ap.id;

  RETURN public.caja_apertura_json(v_ap.fecha) || jsonb_build_object('sin_cambio', false);
END
$$;

-- Gasto o depósito de caja. El origen sale del rol.
CREATE FUNCTION public.caja_registrar_movimiento(p_fecha date, p_tipo text, p_monto numeric, p_descripcion text, p_operacion uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_admin boolean;
  v_mov public.caja_movimientos%ROWTYPE;
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
BEGIN
  PERFORM public.caja_exigir_usuario();
  v_admin := public.caja_es_admin();
  IF p_operacion IS NULL THEN
    RAISE EXCEPTION 'Falta la referencia de la operación.';
  END IF;
  p_fecha := coalesce(p_fecha, public.caja_fecha_hoy());
  PERFORM public.caja_bloquear(p_fecha);

  SELECT * INTO v_mov FROM public.caja_movimientos m WHERE m.id = p_operacion;
  IF FOUND THEN
    IF v_mov.fecha <> p_fecha OR v_mov.creado_por IS DISTINCT FROM auth.uid() OR v_mov.corrige_a IS NOT NULL THEN
      RAISE EXCEPTION 'La referencia corresponde a otro movimiento.';
    END IF;
    RETURN jsonb_build_object('ya', true, 'movimiento', (
      SELECT e FROM jsonb_array_elements(public.caja_movimientos_lista(p_fecha, p_fecha, NULL, false)) e
      WHERE e->>'id' = p_operacion::text));
  END IF;

  PERFORM public.caja_validar_fecha(p_fecha, v_admin);
  IF p_tipo IS NULL OR p_tipo NOT IN ('gasto','deposito') THEN
    RAISE EXCEPTION 'Elige si es gasto o depósito.';
  END IF;
  IF NOT public.caja_monto_valido(p_monto, 0.01) THEN
    RAISE EXCEPTION 'Revisa el monto.';
  END IF;
  IF char_length(v_descripcion) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Escribe la descripción (de 3 a 200 caracteres).';
  END IF;

  INSERT INTO public.caja_movimientos (id, fecha, tipo, monto, descripcion, origen, creado_por, creado_en)
  VALUES (p_operacion, p_fecha, p_tipo, p_monto, v_descripcion,
          CASE WHEN v_admin THEN 'administracion' ELSE 'recepcion' END,
          auth.uid(), clock_timestamp());

  RETURN jsonb_build_object('ya', false, 'movimiento', (
    SELECT e FROM jsonb_array_elements(public.caja_movimientos_lista(p_fecha, p_fecha, NULL, false)) e
    WHERE e->>'id' = p_operacion::text));
END
$$;

-- Anular: solo Administración, con motivo. Si el movimiento entró en
-- un cierre confirmado ya no se puede.
CREATE FUNCTION public.caja_anular_movimiento(p_id uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_mov public.caja_movimientos%ROWTYPE;
  v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  PERFORM public.caja_exigir_admin();
  IF char_length(v_motivo) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Escribe el motivo de la anulación (de 3 a 300 caracteres).';
  END IF;
  SELECT * INTO v_mov FROM public.caja_movimientos m WHERE m.id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró el movimiento.';
  END IF;
  PERFORM public.caja_bloquear(v_mov.fecha);
  SELECT * INTO v_mov FROM public.caja_movimientos m WHERE m.id = p_id FOR UPDATE;

  IF v_mov.anulado_en IS NOT NULL THEN
    IF v_mov.motivo_anulacion = v_motivo THEN
      RETURN jsonb_build_object('ya', true, 'id', v_mov.id);
    END IF;
    RAISE EXCEPTION 'Ese movimiento ya está anulado.';
  END IF;
  IF NOT v_mov.posterior_al_cierre
     AND EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = v_mov.fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado; el movimiento quedó en el cierre.';
  END IF;

  UPDATE public.caja_movimientos
     SET anulado_en = clock_timestamp(), anulado_por = auth.uid(), motivo_anulacion = v_motivo
   WHERE id = v_mov.id;
  RETURN jsonb_build_object('ya', false, 'id', v_mov.id);
END
$$;

-- Corregir: anula el original y crea uno nuevo que lo reemplaza.
CREATE FUNCTION public.caja_corregir_movimiento(p_id uuid, p_monto numeric, p_descripcion text, p_motivo text, p_operacion uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_mov public.caja_movimientos%ROWTYPE;
  v_nuevo public.caja_movimientos%ROWTYPE;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
BEGIN
  PERFORM public.caja_exigir_admin();
  IF p_operacion IS NULL THEN
    RAISE EXCEPTION 'Falta la referencia de la operación.';
  END IF;
  SELECT * INTO v_mov FROM public.caja_movimientos m WHERE m.id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'No se encontró el movimiento.';
  END IF;
  PERFORM public.caja_bloquear(v_mov.fecha);

  SELECT * INTO v_nuevo FROM public.caja_movimientos m WHERE m.id = p_operacion;
  IF FOUND THEN
    IF v_nuevo.corrige_a IS DISTINCT FROM p_id OR v_nuevo.creado_por IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'La referencia corresponde a otro movimiento.';
    END IF;
    RETURN jsonb_build_object('ya', true, 'id', v_nuevo.id, 'corrige_a', p_id);
  END IF;

  IF char_length(v_motivo) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Escribe el motivo de la corrección (de 3 a 300 caracteres).';
  END IF;
  IF NOT public.caja_monto_valido(p_monto, 0.01) THEN
    RAISE EXCEPTION 'Revisa el monto.';
  END IF;
  IF char_length(v_descripcion) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Escribe la descripción (de 3 a 200 caracteres).';
  END IF;

  SELECT * INTO v_mov FROM public.caja_movimientos m WHERE m.id = p_id FOR UPDATE;
  IF v_mov.anulado_en IS NOT NULL THEN
    RAISE EXCEPTION 'Ese movimiento ya está anulado; no se puede corregir.';
  END IF;
  IF NOT v_mov.posterior_al_cierre
     AND EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = v_mov.fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado; el movimiento quedó en el cierre.';
  END IF;
  IF v_mov.monto = p_monto AND v_mov.descripcion = v_descripcion THEN
    RAISE EXCEPTION 'No hay cambios para guardar.';
  END IF;

  UPDATE public.caja_movimientos
     SET anulado_en = clock_timestamp(), anulado_por = auth.uid(), motivo_anulacion = v_motivo
   WHERE id = v_mov.id;

  INSERT INTO public.caja_movimientos (id, fecha, tipo, monto, descripcion, origen, corrige_a, creado_por, creado_en)
  VALUES (p_operacion, v_mov.fecha, v_mov.tipo, p_monto, v_descripcion, 'administracion',
          v_mov.id, auth.uid(), clock_timestamp());

  RETURN jsonb_build_object('ya', false, 'id', p_operacion, 'corrige_a', p_id);
END
$$;

-- Caja de hoy para la pantalla de Recepción (sin ventas ni esperado).
CREATE FUNCTION public.caja_hoy()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_hoy date := public.caja_fecha_hoy();
  v_admin boolean;
BEGIN
  PERFORM public.caja_exigir_usuario();
  v_admin := public.caja_es_admin();
  RETURN jsonb_build_object(
    'fecha', v_hoy,
    'inicio', public.caja_fecha_inicio(),
    'es_admin', v_admin,
    'cerrada', EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = v_hoy),
    'apertura', public.caja_apertura_json(v_hoy),
    'movimientos', public.caja_movimientos_lista(v_hoy, v_hoy,
                     CASE WHEN v_admin THEN NULL ELSE auth.uid() END, false));
END
$$;

-- Movimientos en un rango: Recepción ve los suyos; Administración, todos.
CREATE FUNCTION public.caja_mis_movimientos(p_desde date, p_hasta date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_hasta date := coalesce(p_hasta, public.caja_fecha_hoy());
  v_desde date := coalesce(p_desde, coalesce(p_hasta, public.caja_fecha_hoy()) - 6);
  v_admin boolean;
BEGIN
  PERFORM public.caja_exigir_usuario();
  v_admin := public.caja_es_admin();
  IF v_desde > v_hasta OR v_hasta - v_desde > 62 THEN
    RAISE EXCEPTION 'Elige un rango de hasta 62 días.';
  END IF;
  RETURN jsonb_build_object('desde', v_desde, 'hasta', v_hasta,
    'movimientos', public.caja_movimientos_lista(v_desde, v_hasta,
                     CASE WHEN v_admin THEN NULL ELSE auth.uid() END, false));
END
$$;

-- ---------------------------------------------------------------------
-- 6. Funciones públicas: solo Administración
-- ---------------------------------------------------------------------

-- Estado de un día: a ciegas hasta el primer conteo; cerrado = detalle.
CREATE FUNCTION public.caja_estado(p_fecha date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.caja_exigir_admin();
  p_fecha := coalesce(p_fecha, public.caja_fecha_hoy());
  PERFORM public.caja_validar_fecha(p_fecha, true);
  IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = p_fecha) THEN
    RETURN public.caja_detalle_interno(p_fecha);
  END IF;
  RETURN public.caja_situacion(p_fecha);
END
$$;

-- Conteo del efectivo (sin el sencillo). Recontar exige motivo.
CREATE FUNCTION public.caja_contar(p_fecha date, p_contado numeric, p_denominaciones jsonb, p_motivo text, p_operacion uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_conteo public.caja_conteos%ROWTYPE;
  v_numero integer;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  PERFORM public.caja_exigir_admin();
  IF p_operacion IS NULL THEN
    RAISE EXCEPTION 'Falta la referencia de la operación.';
  END IF;
  p_fecha := coalesce(p_fecha, public.caja_fecha_hoy());
  PERFORM public.caja_bloquear(p_fecha);

  SELECT * INTO v_conteo FROM public.caja_conteos k WHERE k.id = p_operacion;
  IF FOUND THEN
    IF v_conteo.fecha <> p_fecha OR v_conteo.contado_por IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'La referencia corresponde a otro conteo.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = p_fecha) THEN
      RETURN public.caja_detalle_interno(p_fecha) || jsonb_build_object('ya', true);
    END IF;
    RETURN public.caja_situacion(p_fecha) || jsonb_build_object('ya', true);
  END IF;

  PERFORM public.caja_validar_fecha(p_fecha, true);
  IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = p_fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado.';
  END IF;
  IF NOT public.caja_monto_valido(p_contado, 0) THEN
    RAISE EXCEPTION 'Revisa el monto contado.';
  END IF;
  IF p_denominaciones IS NOT NULL AND public.caja_denominaciones_total(p_denominaciones) <> p_contado THEN
    RAISE EXCEPTION 'El total no coincide con los billetes y monedas.';
  END IF;

  SELECT coalesce(max(k.numero), 0) + 1 INTO v_numero FROM public.caja_conteos k WHERE k.fecha = p_fecha;
  IF v_numero > 1 AND (v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 3 AND 300) THEN
    RAISE EXCEPTION 'Para volver a contar escribe el motivo (de 3 a 300 caracteres).';
  END IF;
  IF v_motivo IS NOT NULL AND char_length(v_motivo) > 300 THEN
    RAISE EXCEPTION 'El motivo no puede pasar de 300 caracteres.';
  END IF;

  INSERT INTO public.caja_conteos (id, fecha, numero, contado, denominaciones, motivo, contado_por, contado_en)
  VALUES (p_operacion, p_fecha, v_numero, p_contado, p_denominaciones, v_motivo, auth.uid(), clock_timestamp());

  RETURN public.caja_situacion(p_fecha) || jsonb_build_object('ya', false);
END
$$;

-- Confirmación del cierre. Si algo cambió desde que se mostró
-- (huella distinta o hay un conteo más nuevo) no cierra y devuelve
-- la situación nueva con cambio = true.
CREATE FUNCTION public.caja_confirmar(p_fecha date, p_conteo_id uuid, p_huella text, p_explicacion text, p_operacion uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_cierre public.caja_cierres%ROWTYPE;
  v_conteo public.caja_conteos%ROWTYPE;
  v_situacion jsonb;
  v_calculo jsonb;
  v_esperado numeric(12,2);
  v_diferencia numeric(12,2);
  v_explicacion text := nullif(btrim(coalesce(p_explicacion, '')), '');
BEGIN
  PERFORM public.caja_exigir_admin();
  IF p_operacion IS NULL THEN
    RAISE EXCEPTION 'Falta la referencia de la operación.';
  END IF;
  IF p_fecha IS NULL THEN
    RAISE EXCEPTION 'Falta la fecha.';
  END IF;
  PERFORM public.caja_bloquear(p_fecha);

  SELECT * INTO v_cierre FROM public.caja_cierres c WHERE c.id = p_operacion;
  IF FOUND THEN
    IF v_cierre.fecha <> p_fecha OR v_cierre.confirmado_por IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'La referencia corresponde a otro cierre.';
    END IF;
    RETURN public.caja_detalle_interno(p_fecha) || jsonb_build_object('ya', true);
  END IF;

  IF EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = p_fecha) THEN
    RAISE EXCEPTION 'Ese día ya está cerrado.';
  END IF;
  PERFORM public.caja_validar_fecha(p_fecha, true);

  SELECT * INTO v_conteo FROM public.caja_conteos k WHERE k.fecha = p_fecha ORDER BY k.numero DESC LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Primero cuenta el efectivo.';
  END IF;

  -- Que nadie cambie los gastos de Finanzas de ese día mientras se cierra.
  PERFORM 1 FROM public.finanzas_pagos f WHERE f.fecha_pago = p_fecha AND f.origen = 'caja' FOR SHARE OF f;

  v_situacion := public.caja_situacion(p_fecha);
  IF v_conteo.id IS DISTINCT FROM p_conteo_id OR (v_situacion->>'huella') IS DISTINCT FROM p_huella THEN
    RETURN v_situacion || jsonb_build_object('cambio', true);
  END IF;

  v_calculo := v_situacion->'calculo';
  v_esperado := (v_calculo->>'esperado')::numeric;
  v_diferencia := v_conteo.contado - v_esperado;
  IF v_explicacion IS NOT NULL AND char_length(v_explicacion) > 300 THEN
    RAISE EXCEPTION 'La explicación no puede pasar de 300 caracteres.';
  END IF;
  IF v_diferencia <> 0 AND (v_explicacion IS NULL OR char_length(v_explicacion) < 3) THEN
    RAISE EXCEPTION 'Explica la diferencia (de 3 a 300 caracteres).';
  END IF;

  INSERT INTO public.caja_cierres (
    id, fecha, conteo_id, apertura_id, sencillo_inicial,
    ventas_efectivo, membresias_efectivo, gastos, depositos,
    esperado, contado, diferencia, explicacion, calculo, huella,
    confirmado_por, confirmado_en)
  VALUES (
    p_operacion, p_fecha, v_conteo.id,
    (v_situacion->'apertura'->>'id')::uuid,
    (v_situacion->>'sencillo_inicial')::numeric,
    (v_calculo->>'ventas_efectivo')::numeric, (v_calculo->>'membresias_efectivo')::numeric,
    (v_calculo->>'gastos')::numeric, (v_calculo->>'depositos')::numeric,
    v_esperado, v_conteo.contado, v_diferencia, v_explicacion, v_calculo, v_situacion->>'huella',
    auth.uid(), clock_timestamp());

  RETURN public.caja_detalle_interno(p_fecha) || jsonb_build_object('ya', false);
END
$$;

-- Días pendientes desde la publicación hasta hoy (también sin ventas).
CREATE FUNCTION public.caja_pendientes()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_hoy date := public.caja_fecha_hoy();
  v_inicio date := public.caja_fecha_inicio();
BEGIN
  PERFORM public.caja_exigir_admin();
  RETURN jsonb_build_object('inicio', v_inicio, 'hoy', v_hoy, 'dias', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'fecha', d.dia,
      'en_curso', d.dia = v_hoy,
      'ventas', (SELECT count(*) FROM public.ventas vt
                 WHERE vt.cobrada_en >= public.caja_inicio(d.dia)
                   AND vt.cobrada_en < public.caja_inicio(d.dia + 1)
                   AND vt.anulada_en IS NULL),
      'con_apertura', EXISTS (SELECT 1 FROM public.caja_aperturas a WHERE a.fecha = d.dia),
      'conteos', (SELECT count(*) FROM public.caja_conteos k WHERE k.fecha = d.dia),
      'movimientos', (SELECT count(*) FROM public.caja_movimientos m
                      WHERE m.fecha = d.dia AND m.anulado_en IS NULL)
    ) ORDER BY d.dia DESC), '[]'::jsonb)
    FROM (SELECT g::date AS dia
          FROM generate_series(v_inicio::timestamp, v_hoy::timestamp, interval '1 day') g) d
    WHERE NOT EXISTS (SELECT 1 FROM public.caja_cierres c WHERE c.fecha = d.dia)));
END
$$;

-- Cierres confirmados en un rango, con marca de registros posteriores.
CREATE FUNCTION public.caja_historial(p_desde date, p_hasta date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_hasta date := coalesce(p_hasta, public.caja_fecha_hoy());
  v_desde date := coalesce(p_desde, coalesce(p_hasta, public.caja_fecha_hoy()) - 30);
BEGIN
  PERFORM public.caja_exigir_admin();
  IF v_desde > v_hasta OR v_hasta - v_desde > 62 THEN
    RAISE EXCEPTION 'Elige un rango de hasta 62 días.';
  END IF;
  RETURN jsonb_build_object('desde', v_desde, 'hasta', v_hasta, 'cierres', (
    SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'fecha', c.fecha, 'sencillo_inicial', c.sencillo_inicial,
      'ventas_efectivo', c.ventas_efectivo, 'membresias_efectivo', c.membresias_efectivo,
      'gastos', c.gastos, 'depositos', c.depositos, 'esperado', c.esperado,
      'contado', c.contado, 'diferencia', c.diferencia, 'explicacion', c.explicacion,
      'felynx', c.calculo->'felynx',
      'confirmado_por', coalesce(p.nombre_completo, 'Sin nombre'), 'confirmado_en', c.confirmado_en,
      'con_posteriores', coalesce((public.caja_detalle_interno(c.fecha)->'posteriores'->>'hay')::boolean, false)
    ) ORDER BY c.fecha DESC), '[]'::jsonb)
    FROM public.caja_cierres c
    LEFT JOIN public.perfiles p ON p.id = c.confirmado_por
    WHERE c.fecha BETWEEN v_desde AND v_hasta));
END
$$;

-- Detalle de un día cerrado.
CREATE FUNCTION public.caja_detalle(p_fecha date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_detalle jsonb;
BEGIN
  PERFORM public.caja_exigir_admin();
  v_detalle := public.caja_detalle_interno(p_fecha);
  IF v_detalle IS NULL THEN
    RAISE EXCEPTION 'Ese día no está cerrado.';
  END IF;
  RETURN v_detalle;
END
$$;

-- ---------------------------------------------------------------------
-- 7. Permisos
-- ---------------------------------------------------------------------
-- Tablas: solo a través de las funciones.
ALTER TABLE public.caja_configuracion     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caja_aperturas         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caja_aperturas_cambios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caja_movimientos       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caja_conteos           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caja_cierres           ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.caja_configuracion     FROM anon, authenticated;
REVOKE ALL ON public.caja_aperturas         FROM anon, authenticated;
REVOKE ALL ON public.caja_aperturas_cambios FROM anon, authenticated;
REVOKE ALL ON public.caja_movimientos       FROM anon, authenticated;
REVOKE ALL ON public.caja_conteos           FROM anon, authenticated;
REVOKE ALL ON public.caja_cierres           FROM anon, authenticated;

-- Triggers y auxiliares: nadie desde la app.
REVOKE ALL ON FUNCTION public.caja_bloquear_cambios() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_dia_abierto() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_aperturas_proteger() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_movimientos_proteger() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_fecha_hoy() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_fecha_inicio() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_inicio(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_monto_valido(numeric, numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_denominaciones_total(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_usuario_activo() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_es_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_exigir_usuario() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_exigir_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_validar_fecha(date, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_bloquear(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_apertura_json(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_movimientos_lista(date, date, uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_conteos_lista(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_calculo(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_huella(jsonb, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_situacion(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_detalle_interno(date) FROM PUBLIC, anon, authenticated;

-- Públicas: solo usuarios con sesión; cada función revisa el rol.
REVOKE ALL ON FUNCTION public.caja_abrir(date, numeric, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_corregir_apertura(uuid, numeric, jsonb, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_registrar_movimiento(date, text, numeric, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_anular_movimiento(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_corregir_movimiento(uuid, numeric, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_hoy() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_mis_movimientos(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_estado(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_contar(date, numeric, jsonb, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_confirmar(date, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_pendientes() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_historial(date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.caja_detalle(date) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.caja_abrir(date, numeric, jsonb, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_corregir_apertura(uuid, numeric, jsonb, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_registrar_movimiento(date, text, numeric, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_anular_movimiento(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_corregir_movimiento(uuid, numeric, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_hoy() TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_mis_movimientos(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_estado(date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_contar(date, numeric, jsonb, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_confirmar(date, uuid, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_pendientes() TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_historial(date, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.caja_detalle(date) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
