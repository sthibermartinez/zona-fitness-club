-- Cierre de efectivo por turno con conteo a ciegas, explicación de la diferencia,
-- historial, resumen mensual y avisos para administración.
--
-- Amplía public.cierres_efectivo; no crea otro cierre ni borra o recalcula datos:
--   * Los cierres anteriores quedan con formula = 1 y sus cifras originales.
--   * Los nuevos usan formula = 2: el sencillo no se suma al efectivo esperado.
--
-- IMPORTANTE: publicar la web nueva junto con esta migración. Retira del navegador
-- efectivo_ventas_turno y registrar_cierre_efectivo, que mostraban el efectivo
-- esperado antes de contar. Una aplicación sin actualizar no podrá cerrar el
-- efectivo hasta recargarse; ventas, asistencia y finanzas no cambian.
-- Hacer un respaldo antes de aplicarla.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tablas
-- ---------------------------------------------------------------------------

-- Cada proceso de cierre de un turno: empieza con el primer conteo (o al iniciar
-- una corrección) y termina al confirmar.
CREATE TABLE IF NOT EXISTS public.cierres_efectivo_revisiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  turno_id bigint NOT NULL REFERENCES public.turnos(id) ON DELETE CASCADE,
  reaperturas integer NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('original','reapertura','correccion')),
  estado text NOT NULL DEFAULT 'abierta' CHECK (estado IN ('abierta','confirmada','descartada')),
  cierre_anterior uuid REFERENCES public.cierres_efectivo(id),
  motivo_correccion text CHECK (char_length(motivo_correccion) BETWEEN 3 AND 300),
  creada_por uuid NOT NULL REFERENCES public.perfiles(id),
  creada_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (tipo <> 'correccion' OR (cierre_anterior IS NOT NULL AND motivo_correccion IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS cierres_efectivo_revision_abierta
  ON public.cierres_efectivo_revisiones(turno_id) WHERE estado = 'abierta';
CREATE INDEX IF NOT EXISTS cierres_efectivo_revisiones_turno
  ON public.cierres_efectivo_revisiones(turno_id, creada_en);

-- Conteos: no se editan ni se borran; volver a contar agrega otra fila.
CREATE TABLE IF NOT EXISTS public.cierres_efectivo_conteos (
  id uuid PRIMARY KEY,
  revision_id uuid NOT NULL REFERENCES public.cierres_efectivo_revisiones(id) ON DELETE CASCADE,
  numero integer NOT NULL CHECK (numero > 0),
  contado numeric(12,2) NOT NULL CHECK (contado >= 0),
  sencillo numeric(12,2) CHECK (sencillo >= 0),
  denominaciones jsonb,
  motivo text CHECK (char_length(motivo) BETWEEN 3 AND 300),
  contado_por uuid NOT NULL REFERENCES public.perfiles(id),
  contado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (revision_id, numero),
  CHECK (numero = 1 OR motivo IS NOT NULL)
);

-- Entradas y salidas que no vienen de una venta. Pertenecen al turno.
CREATE TABLE IF NOT EXISTS public.cierres_efectivo_movimientos (
  id uuid PRIMARY KEY,
  turno_id bigint NOT NULL REFERENCES public.turnos(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('membresia','otro_ingreso','gasto','retiro','deposito','otra_salida')),
  direccion text NOT NULL GENERATED ALWAYS AS (
    CASE WHEN tipo IN ('membresia','otro_ingreso') THEN 'entrada' ELSE 'salida' END) STORED,
  monto numeric(12,2) NOT NULL CHECK (monto > 0),
  motivo text NOT NULL CHECK (char_length(motivo) BETWEEN 3 AND 200),
  finanzas_pago_id uuid REFERENCES public.finanzas_pagos(id),
  creado_por uuid NOT NULL REFERENCES public.perfiles(id),
  creado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  anulado_por uuid REFERENCES public.perfiles(id),
  anulado_en timestamptz,
  CHECK (finanzas_pago_id IS NULL OR tipo = 'gasto')
);
-- Un gasto de Finanzas solo puede descontarse en un turno.
CREATE UNIQUE INDEX IF NOT EXISTS cierres_efectivo_movimientos_gasto
  ON public.cierres_efectivo_movimientos(finanzas_pago_id)
  WHERE finanzas_pago_id IS NOT NULL AND anulado_en IS NULL;
CREATE INDEX IF NOT EXISTS cierres_efectivo_movimientos_turno
  ON public.cierres_efectivo_movimientos(turno_id);

-- Datos nuevos de cada cierre. Los anteriores conservan formula = 1.
ALTER TABLE public.cierres_efectivo
  ADD COLUMN IF NOT EXISTS formula smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'original',
  ADD COLUMN IF NOT EXISTS revision_id uuid REFERENCES public.cierres_efectivo_revisiones(id),
  ADD COLUMN IF NOT EXISTS reaperturas integer,
  ADD COLUMN IF NOT EXISTS cierre_anterior uuid REFERENCES public.cierres_efectivo(id),
  ADD COLUMN IF NOT EXISTS motivo_correccion text,
  ADD COLUMN IF NOT EXISTS sencillo_inicial numeric(12,2),
  ADD COLUMN IF NOT EXISTS contado_inicial numeric(12,2),
  ADD COLUMN IF NOT EXISTS conteos integer,
  ADD COLUMN IF NOT EXISTS explicacion text,
  ADD COLUMN IF NOT EXISTS desglose jsonb;

ALTER TABLE public.cierres_efectivo DROP CONSTRAINT IF EXISTS cierres_efectivo_formula_ciega;
ALTER TABLE public.cierres_efectivo ADD CONSTRAINT cierres_efectivo_formula_ciega CHECK (
  formula = 1 OR (
    formula = 2 AND sencillo = 0 AND tipo IN ('original','reapertura','correccion')
    AND revision_id IS NOT NULL AND reaperturas IS NOT NULL AND contado_inicial IS NOT NULL
    AND coalesce(conteos, 0) >= 1 AND desglose IS NOT NULL
    AND (tipo <> 'correccion' OR (cierre_anterior IS NOT NULL AND motivo_correccion IS NOT NULL))
    AND (contado = otros_movimientos + efectivo_ventas
         OR char_length(coalesce(explicacion, '')) BETWEEN 3 AND 300)
  ));
CREATE UNIQUE INDEX IF NOT EXISTS cierres_efectivo_revision
  ON public.cierres_efectivo(revision_id) WHERE revision_id IS NOT NULL;

ALTER TABLE public.cierres_efectivo_revisiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cierres_efectivo_conteos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cierres_efectivo_movimientos ENABLE ROW LEVEL SECURITY;
-- Sin políticas ni permisos directos: solo se usan mediante las funciones de abajo.
REVOKE ALL ON public.cierres_efectivo_revisiones, public.cierres_efectivo_conteos,
  public.cierres_efectivo_movimientos FROM PUBLIC, anon, authenticated;

-- Un cierre confirmado y un conteo guardado no se editan ni se borran.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_inmutable()
RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  -- Al borrar un turno sin cierres (limpieza del instructor de prueba) sus conteos se van con él.
  IF TG_OP = 'DELETE' AND TG_TABLE_NAME = 'cierres_efectivo_conteos' AND pg_trigger_depth() > 1 THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'Los cierres y conteos de efectivo no se editan ni se borran. Registra una corrección.';
END $$;
DROP TRIGGER IF EXISTS cierres_efectivo_inmutable ON public.cierres_efectivo;
CREATE TRIGGER cierres_efectivo_inmutable BEFORE UPDATE OR DELETE ON public.cierres_efectivo
  FOR EACH ROW EXECUTE FUNCTION public.cierre_efectivo_inmutable();
DROP TRIGGER IF EXISTS cierres_efectivo_conteos_inmutable ON public.cierres_efectivo_conteos;
CREATE TRIGGER cierres_efectivo_conteos_inmutable BEFORE UPDATE OR DELETE ON public.cierres_efectivo_conteos
  FOR EACH ROW EXECUTE FUNCTION public.cierre_efectivo_inmutable();

-- ---------------------------------------------------------------------------
-- 2. Piezas internas (sin acceso desde el navegador)
-- ---------------------------------------------------------------------------

-- Rechaza nulos, NaN, infinitos, montos bajo el mínimo y más de dos decimales.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_monto_valido(p_monto numeric, p_minimo numeric)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT coalesce(p_monto >= p_minimo AND p_monto <= 9999999.99 AND scale(trim_scale(p_monto)) <= 2, false)
$$;

-- Cierres con su lugar en la historia del turno. «ultimo» es el que cuenta en el resumen.
CREATE OR REPLACE VIEW public.cierres_efectivo_orden WITH (security_invoker = true) AS
SELECT x.id, x.turno_id, x.fecha, x.numero, x.turno_nombre, x.registrado_por, x.cerrado_por, x.registrado_en,
  x.formula, x.tipo, x.revision_id, x.cierre_anterior, x.motivo_correccion,
  x.sencillo, x.sencillo_inicial, x.otros_movimientos, x.efectivo_ventas,
  x.contado, x.contado_inicial, x.conteos, x.esperado, x.diferencia, x.explicacion, x.desglose,
  x.en_ciclo, x.orden = 1 AS ultimo,
  CASE WHEN NOT x.en_ciclo THEN 'antes_reapertura'
       WHEN x.orden = 1 THEN 'vigente'
       WHEN x.tipo_siguiente = 'correccion' THEN 'corregido'
       ELSE 'anterior' END AS situacion
FROM (
  SELECT c.*, t.fecha, t.numero, h.nombre AS turno_nombre, p.nombre_completo AS cerrado_por,
    CASE WHEN c.reaperturas IS NOT NULL THEN c.reaperturas = coalesce(t.reaperturas, 0)
         ELSE c.registrado_en >= coalesce(t.reabierto_en, '-infinity'::timestamptz) END AS en_ciclo,
    row_number() OVER recientes AS orden,
    lag(c.tipo) OVER recientes AS tipo_siguiente
  FROM public.cierres_efectivo c
  JOIN public.turnos t ON t.id = c.turno_id
  LEFT JOIN public.turnos_horario h ON h.numero = t.numero
  LEFT JOIN public.perfiles p ON p.id = c.registrado_por
  WINDOW recientes AS (PARTITION BY c.turno_id ORDER BY c.registrado_en DESC, c.id DESC)
) x;
REVOKE ALL ON public.cierres_efectivo_orden FROM PUBLIC, anon, authenticated;

-- Movimientos vigentes del turno. Un gasto anulado en Finanzas deja de contar.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_lista_movimientos(p_turno bigint)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'direccion', m.direccion, 'tipo', m.tipo, 'monto', m.monto, 'motivo', m.motivo,
      'de_finanzas', m.finanzas_pago_id IS NOT NULL, 'autor', p.nombre_completo, 'creado_en', m.creado_en
    ) ORDER BY m.creado_en, m.id), '[]'::jsonb)
  FROM public.cierres_efectivo_movimientos m
  LEFT JOIN public.finanzas_pagos f ON f.id = m.finanzas_pago_id
  LEFT JOIN public.perfiles p ON p.id = m.creado_por
  WHERE m.turno_id = p_turno AND m.anulado_en IS NULL AND f.anulado_en IS NULL
$$;

-- Efectivo esperado = ventas + membresías cobradas en efectivo + otras entradas - salidas.
-- Las membresías de recepción ya son ventas: se separan, no se suman otra vez.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_calculo(p_turno bigint)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH cobros AS (
    SELECT v.total, v.metodo_pago, v.anulada_en IS NOT NULL AS anulada,
      EXISTS (SELECT 1 FROM public.renovaciones_recepcion r WHERE r.id = v.id) AS membresia
    FROM public.ventas v WHERE v.turno_id = p_turno
  ), v AS (
    SELECT
      coalesce(sum(total) FILTER (WHERE metodo_pago = 'Efectivo' AND NOT anulada AND NOT membresia), 0)::numeric(12,2) AS ventas,
      coalesce(sum(total) FILTER (WHERE metodo_pago = 'Efectivo' AND NOT anulada AND membresia), 0)::numeric(12,2) AS membresias,
      coalesce(sum(total) FILTER (WHERE metodo_pago = 'Tarjeta' AND NOT anulada), 0)::numeric(12,2) AS tarjeta,
      coalesce(sum(total) FILTER (WHERE metodo_pago = 'Transferencia' AND NOT anulada), 0)::numeric(12,2) AS transferencia,
      coalesce(sum(total) FILTER (WHERE metodo_pago = 'Depósito' AND NOT anulada), 0)::numeric(12,2) AS deposito,
      count(*) FILTER (WHERE anulada) AS anuladas,
      coalesce(sum(total) FILTER (WHERE anulada), 0)::numeric(12,2) AS total_anulado
    FROM cobros
  ), lista AS (
    SELECT public.cierre_efectivo_lista_movimientos(p_turno) AS movimientos
  ), m AS (
    SELECT coalesce(sum((x->>'monto')::numeric) FILTER (WHERE x->>'direccion' = 'entrada'), 0)::numeric(12,2) AS entradas,
           coalesce(sum((x->>'monto')::numeric) FILTER (WHERE x->>'direccion' = 'salida'), 0)::numeric(12,2) AS salidas
    FROM lista CROSS JOIN LATERAL jsonb_array_elements(lista.movimientos) x
  )
  SELECT jsonb_build_object(
    'ventas_efectivo', v.ventas, 'membresias_efectivo', v.membresias,
    'movimientos', lista.movimientos, 'entradas', m.entradas, 'salidas', m.salidas,
    'esperado', v.ventas + v.membresias + m.entradas - m.salidas,
    'otros_metodos', jsonb_build_object('Tarjeta', v.tarjeta, 'Transferencia', v.transferencia, 'Depósito', v.deposito),
    'anuladas', v.anuladas, 'total_anulado', v.total_anulado)
  FROM v, lista, m
$$;

-- Identifica exactamente lo que se mostró: si cambia algo, la confirmación se detiene.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_huella(p_turno bigint, p_conteo uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    public.cierre_efectivo_calculo(p_turno), p_conteo,
    (SELECT t.reaperturas FROM public.turnos t WHERE t.id = p_turno),
    (SELECT jsonb_agg(jsonb_build_array(v.id, v.metodo_pago, v.total, v.anulada_en IS NULL) ORDER BY v.id)
       FROM public.ventas v WHERE v.turno_id = p_turno)
  )::text, 'UTF8')), 'hex')
$$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_lista_conteos(p_revision uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'numero', c.numero, 'contado', c.contado, 'sencillo', c.sencillo, 'denominaciones', c.denominaciones,
      'motivo', c.motivo, 'autor', p.nombre_completo, 'contado_en', c.contado_en) ORDER BY c.numero), '[]'::jsonb)
  FROM public.cierres_efectivo_conteos c LEFT JOIN public.perfiles p ON p.id = c.contado_por
  WHERE c.revision_id = p_revision
$$;

-- Proceso abierto que corresponde al turno tal como está ahora (no al de antes de reabrirlo).
CREATE OR REPLACE FUNCTION public.cierre_efectivo_revision_abierta(p_turno bigint)
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT r.id FROM public.cierres_efectivo_revisiones r JOIN public.turnos t ON t.id = r.turno_id
  WHERE r.turno_id = p_turno AND r.estado = 'abierta' AND r.reaperturas = coalesce(t.reaperturas, 0)
$$;

-- Detalle guardado de un cierre, con todos sus conteos y los demás cierres del turno.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_ficha(p_cierre uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT to_jsonb(o) - 'en_ciclo' || jsonb_build_object(
    'lista_conteos', public.cierre_efectivo_lista_conteos(o.revision_id),
    -- Conteos que quedaron sin confirmar porque el turno se reabrió.
    'conteos_descartados', (
      SELECT coalesce(jsonb_agg(c ORDER BY r.creada_en, (c->>'numero')::int), '[]'::jsonb)
      FROM public.cierres_efectivo_revisiones r
      CROSS JOIN LATERAL jsonb_array_elements(public.cierre_efectivo_lista_conteos(r.id)) c
      WHERE r.turno_id = o.turno_id AND r.id IS DISTINCT FROM o.revision_id AND r.estado <> 'confirmada'
        AND r.creada_en <= o.registrado_en),
    'otros_cierres', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'registrado_en', x.registrado_en,
        'cerrado_por', x.cerrado_por, 'diferencia', x.diferencia, 'situacion', x.situacion) ORDER BY x.registrado_en), '[]'::jsonb)
      FROM public.cierres_efectivo_orden x WHERE x.turno_id = o.turno_id AND x.id <> o.id))
  FROM public.cierres_efectivo_orden o WHERE o.id = p_cierre
$$;

-- Situación del turno. Antes del conteo NO incluye esperado, totales ni huella.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_situacion(p_turno bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  turno record; revision public.cierres_efectivo_revisiones; conteo public.cierres_efectivo_conteos;
  actual uuid; salida jsonb; calculo jsonb;
BEGIN
  SELECT t.*, h.nombre INTO turno FROM public.turnos t
    LEFT JOIN public.turnos_horario h ON h.numero = t.numero WHERE t.id = p_turno;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el turno.'; END IF;
  SELECT * INTO revision FROM public.cierres_efectivo_revisiones WHERE id = public.cierre_efectivo_revision_abierta(p_turno);
  SELECT o.id INTO actual FROM public.cierres_efectivo_orden o WHERE o.turno_id = p_turno AND o.ultimo AND o.en_ciclo;
  salida := jsonb_build_object(
    'turno', jsonb_build_object('id', turno.id, 'fecha', turno.fecha, 'numero', turno.numero,
      'nombre', turno.nombre, 'cerrado_en', turno.cerrado_en, 'reabierto', coalesce(turno.reaperturas, 0) > 0));

  IF turno.estado IS DISTINCT FROM 'cerrado' THEN
    RETURN salida || jsonb_build_object('fase', 'abierto');
  ELSIF revision.id IS NULL AND actual IS NOT NULL THEN
    RETURN salida || jsonb_build_object('fase', 'cerrado', 'cierre', public.cierre_efectivo_ficha(actual));
  END IF;

  salida := salida || jsonb_build_object(
    'correccion', CASE WHEN revision.tipo = 'correccion' THEN jsonb_build_object(
      'motivo', revision.motivo_correccion, 'cierre_anterior', revision.cierre_anterior) END,
    'movimientos', public.cierre_efectivo_lista_movimientos(p_turno));
  SELECT * INTO conteo FROM public.cierres_efectivo_conteos WHERE revision_id = revision.id ORDER BY numero DESC LIMIT 1;

  IF conteo.id IS NULL THEN
    RETURN salida || jsonb_build_object('fase', 'por_contar', 'gastos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'concepto', f.concepto, 'monto', f.monto) ORDER BY f.creado_en), '[]'::jsonb)
      FROM public.finanzas_pagos f
      WHERE f.origen = 'caja' AND f.metodo = 'Efectivo' AND f.anulado_en IS NULL AND f.fecha_pago = turno.fecha
        AND NOT EXISTS (SELECT 1 FROM public.cierres_efectivo_movimientos m
          WHERE m.finanzas_pago_id = f.id AND m.anulado_en IS NULL)));
  END IF;

  calculo := public.cierre_efectivo_calculo(p_turno);
  RETURN salida || jsonb_build_object('fase', 'contado',
    'conteos', public.cierre_efectivo_lista_conteos(revision.id),
    'resultado', calculo || jsonb_build_object('contado', conteo.contado, 'sencillo', conteo.sencillo,
      'diferencia', conteo.contado - (calculo->>'esperado')::numeric,
      'huella', public.cierre_efectivo_huella(p_turno, conteo.id)));
END $$;

-- Decisión del dueño: el cierre de efectivo empieza el 23 dic 2026. Los turnos anteriores no se cuentan,
-- salvo los que ya tengan un proceso abierto (conteo o corrección). Misma regla que FECHA_INICIO_CIERRE
-- y pendientesDesdeCorte en src/montosCierre.js: si cambia aquí, cambia allá.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_fecha_inicio()
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT DATE '2026-12-23'
$$;

-- Bloquea el turno y exige que esté cerrado. Serializa conteos, confirmaciones,
-- reaperturas y anulaciones de ventas del mismo turno.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_tomar_turno(p_turno bigint)
RETURNS public.turnos LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE turno public.turnos;
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  SELECT * INTO turno FROM public.turnos WHERE id = p_turno FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el turno.'; END IF;
  IF turno.estado IS DISTINCT FROM 'cerrado' THEN RAISE EXCEPTION 'Cierra primero el turno en Asistencia.'; END IF;
  RETURN turno;
END $$;

-- Los movimientos solo cambian antes de contar.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_exigir_sin_conteo(p_turno bigint)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE revision uuid := public.cierre_efectivo_revision_abierta(p_turno);
BEGIN
  IF EXISTS (SELECT 1 FROM public.cierres_efectivo_conteos WHERE revision_id = revision) THEN
    RAISE EXCEPTION 'El dinero ya se contó: los movimientos no se cambian para que cuadre.';
  END IF;
  IF revision IS NULL AND EXISTS (SELECT 1 FROM public.cierres_efectivo_orden
      WHERE turno_id = p_turno AND ultimo AND en_ciclo) THEN
    RAISE EXCEPTION 'Este turno ya tiene su cierre de efectivo. Inicia una corrección desde el historial.';
  END IF;
  -- Sin proceso abierto, un turno anterior al corte no recibe movimientos (quedarían sueltos).
  IF revision IS NULL AND (SELECT fecha FROM public.turnos WHERE id = p_turno) < public.cierre_efectivo_fecha_inicio() THEN
    RAISE EXCEPTION 'El cierre de efectivo empieza el 23 dic 2026: este turno es anterior y no se cuenta.';
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Funciones del cierre (solo administración, como hasta ahora)
-- ---------------------------------------------------------------------------

-- Turnos cerrados sin cierre de efectivo, del más antiguo al más reciente. Sin montos.
-- Desde el corte, o antes si ya tienen un proceso abierto: una revisión abierta solo existe con un conteo
-- (nace junto con el primero) o como corrección, igual que «contado || correccion» en la app.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_pendientes()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'fecha', x.fecha, 'numero', x.numero, 'nombre', x.nombre,
      'contado', x.contado, 'correccion', x.correccion) ORDER BY x.fecha, x.numero), '[]'::jsonb)
    FROM (
      SELECT t.id, t.fecha, t.numero, h.nombre, coalesce(r.tipo = 'correccion', false) AS correccion,
        EXISTS (SELECT 1 FROM public.cierres_efectivo_conteos c WHERE c.revision_id = r.id) AS contado
      FROM public.turnos t
      LEFT JOIN public.turnos_horario h ON h.numero = t.numero
      LEFT JOIN public.cierres_efectivo_revisiones r ON r.turno_id = t.id AND r.estado = 'abierta'
        AND r.reaperturas = coalesce(t.reaperturas, 0)
      WHERE t.estado = 'cerrado' AND (t.fecha >= public.cierre_efectivo_fecha_inicio() OR r.id IS NOT NULL)
        AND (r.id IS NOT NULL OR NOT EXISTS (
        SELECT 1 FROM public.cierres_efectivo_orden o WHERE o.turno_id = t.id AND o.ultimo AND o.en_ciclo))
      ORDER BY t.fecha, t.numero LIMIT 200
    ) x);
END $$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_estado(p_turno bigint)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  RETURN public.cierre_efectivo_situacion(p_turno);
END $$;

-- Anota una entrada o salida. Con p_gasto, el monto sale de Finanzas.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_anotar(
  p_operacion uuid, p_turno bigint, p_tipo text, p_monto numeric, p_motivo text, p_gasto uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  turno public.turnos; previo public.cierres_efectivo_movimientos; gasto public.finanzas_pagos;
  v_monto numeric := p_monto; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  turno := public.cierre_efectivo_tomar_turno(p_turno);
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia del movimiento.'; END IF;
  SELECT * INTO previo FROM public.cierres_efectivo_movimientos WHERE id = p_operacion;
  IF FOUND THEN
    IF previo.turno_id IS DISTINCT FROM p_turno OR previo.creado_por IS DISTINCT FROM auth.uid()
      OR previo.tipo IS DISTINCT FROM p_tipo OR previo.finanzas_pago_id IS DISTINCT FROM p_gasto
      OR (p_gasto IS NULL AND (previo.monto IS DISTINCT FROM p_monto OR previo.motivo IS DISTINCT FROM v_motivo)) THEN
      RAISE EXCEPTION 'La referencia corresponde a otro movimiento.';
    END IF;
    RETURN public.cierre_efectivo_situacion(p_turno);
  END IF;
  PERFORM public.cierre_efectivo_exigir_sin_conteo(p_turno);
  IF p_tipo IS NULL OR p_tipo NOT IN ('membresia','otro_ingreso','gasto','retiro','deposito','otra_salida') THEN
    RAISE EXCEPTION 'Elige el tipo de movimiento.';
  END IF;
  IF p_gasto IS NOT NULL THEN
    SELECT * INTO gasto FROM public.finanzas_pagos WHERE id = p_gasto FOR SHARE;
    IF NOT FOUND OR p_tipo <> 'gasto' OR gasto.anulado_en IS NOT NULL OR gasto.origen <> 'caja'
      OR gasto.metodo <> 'Efectivo' OR gasto.fecha_pago <> turno.fecha THEN
      RAISE EXCEPTION 'Ese gasto no se pagó con el efectivo de caja de ese día.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.cierres_efectivo_movimientos WHERE finanzas_pago_id = p_gasto AND anulado_en IS NULL) THEN
      RAISE EXCEPTION 'Ese gasto ya está descontado en un turno.';
    END IF;
    v_monto := gasto.monto;
    v_motivo := left('Finanzas: ' || gasto.concepto, 200);
  END IF;
  IF NOT public.cierre_efectivo_monto_valido(v_monto, 0.01) THEN
    RAISE EXCEPTION 'Escribe un monto mayor que cero, con dos decimales como máximo.';
  END IF;
  IF char_length(v_motivo) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Escribe el motivo del movimiento, de 3 a 200 caracteres.';
  END IF;
  BEGIN
    INSERT INTO public.cierres_efectivo_movimientos(id, turno_id, tipo, monto, motivo, finanzas_pago_id, creado_por)
    VALUES (p_operacion, p_turno, p_tipo, v_monto, v_motivo, p_gasto, auth.uid());
  EXCEPTION WHEN unique_violation THEN
    -- Dos turnos intentaron descontar el mismo gasto a la vez.
    RAISE EXCEPTION 'Ese gasto ya está descontado en un turno.';
  END;
  RETURN public.cierre_efectivo_situacion(p_turno);
END $$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_quitar(p_turno bigint, p_movimiento uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.cierre_efectivo_tomar_turno(p_turno);
  PERFORM public.cierre_efectivo_exigir_sin_conteo(p_turno);
  -- No se borra: queda anulado con autor y hora.
  UPDATE public.cierres_efectivo_movimientos SET anulado_en = clock_timestamp(), anulado_por = auth.uid()
  WHERE id = p_movimiento AND turno_id = p_turno AND anulado_en IS NULL;
  RETURN public.cierre_efectivo_situacion(p_turno);
END $$;

-- Guarda un conteo. El primero crea el proceso de cierre; los siguientes piden motivo.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_contar(
  p_operacion uuid, p_turno bigint, p_contado numeric, p_denominaciones jsonb DEFAULT NULL,
  p_sencillo numeric DEFAULT NULL, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  turno public.turnos; previo record; revision uuid; anterior record; siguiente integer;
  v_total numeric := p_contado; v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  turno := public.cierre_efectivo_tomar_turno(p_turno);
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia del conteo.'; END IF;

  IF p_denominaciones IS NOT NULL THEN
    IF jsonb_typeof(p_denominaciones) <> 'object' OR p_denominaciones = '{}'::jsonb OR EXISTS (
      SELECT 1 FROM jsonb_each(p_denominaciones) d
      WHERE d.key NOT IN ('200','100','50','20','10','5','1','0.50','0.25','0.10','0.05')
        OR CASE WHEN jsonb_typeof(d.value) = 'number'
             THEN (d.value#>>'{}')::numeric NOT BETWEEN 0 AND 99999 OR (d.value#>>'{}')::numeric % 1 <> 0
             ELSE true END) THEN
      RAISE EXCEPTION 'Revisa la cantidad de billetes y monedas.';
    END IF;
    SELECT sum(d.key::numeric * (d.value#>>'{}')::numeric) INTO v_total FROM jsonb_each(p_denominaciones) d;
    IF p_contado IS NOT NULL AND p_contado IS DISTINCT FROM v_total THEN
      RAISE EXCEPTION 'El total no coincide con los billetes y monedas.';
    END IF;
  END IF;
  IF v_total IS NULL THEN RAISE EXCEPTION 'Escribe el efectivo contado. Si no hay dinero, escribe 0.'; END IF;
  IF NOT public.cierre_efectivo_monto_valido(v_total, 0)
    OR (p_sencillo IS NOT NULL AND NOT public.cierre_efectivo_monto_valido(p_sencillo, 0)) THEN
    RAISE EXCEPTION 'Revisa el monto: sin negativos y con dos decimales como máximo.';
  END IF;

  -- Reintento del mismo conteo.
  SELECT c.contado, c.contado_por, r.turno_id INTO previo FROM public.cierres_efectivo_conteos c
    JOIN public.cierres_efectivo_revisiones r ON r.id = c.revision_id WHERE c.id = p_operacion;
  IF FOUND THEN
    IF previo.turno_id IS DISTINCT FROM p_turno OR previo.contado_por IS DISTINCT FROM auth.uid()
      OR previo.contado IS DISTINCT FROM v_total THEN
      RAISE EXCEPTION 'La referencia corresponde a otro conteo.';
    END IF;
    RETURN public.cierre_efectivo_situacion(p_turno);
  END IF;

  revision := public.cierre_efectivo_revision_abierta(p_turno);
  IF revision IS NULL THEN
    -- Empezar un conteo nuevo solo desde el corte. Los procesos ya abiertos y las correcciones siguen.
    IF turno.fecha < public.cierre_efectivo_fecha_inicio() THEN
      RAISE EXCEPTION 'El cierre de efectivo empieza el 23 dic 2026: este turno es anterior y no se cuenta.';
    END IF;
    SELECT id, en_ciclo INTO anterior FROM public.cierres_efectivo_orden WHERE turno_id = p_turno AND ultimo;
    IF anterior.en_ciclo THEN
      RAISE EXCEPTION 'Este turno ya tiene su cierre de efectivo. Inicia una corrección desde el historial.';
    END IF;
    -- Lo que quedó a medias antes de reabrir el turno se conserva, pero ya no se confirma.
    UPDATE public.cierres_efectivo_revisiones SET estado = 'descartada' WHERE turno_id = p_turno AND estado = 'abierta';
    INSERT INTO public.cierres_efectivo_revisiones(turno_id, reaperturas, tipo, cierre_anterior, creada_por)
    VALUES (p_turno, coalesce(turno.reaperturas, 0),
      CASE WHEN anterior.id IS NULL THEN 'original' ELSE 'reapertura' END, anterior.id, auth.uid())
    RETURNING id INTO revision;
  END IF;

  SELECT coalesce(max(numero), 0) + 1 INTO siguiente FROM public.cierres_efectivo_conteos WHERE revision_id = revision;
  IF siguiente > 1 AND char_length(coalesce(v_motivo, '')) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Este turno ya tiene un conteo guardado. Para volver a contar, escribe el motivo, de 3 a 300 caracteres.';
  END IF;
  INSERT INTO public.cierres_efectivo_conteos(id, revision_id, numero, contado, sencillo, denominaciones, motivo, contado_por)
  VALUES (p_operacion, revision, siguiente, v_total, p_sencillo, p_denominaciones,
    CASE WHEN siguiente > 1 THEN v_motivo END, auth.uid());
  RETURN public.cierre_efectivo_situacion(p_turno);
END $$;

-- Confirma el cierre con lo que la persona vio (p_huella). Si algo cambió, no guarda.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_confirmar(
  p_operacion uuid, p_turno bigint, p_huella text, p_explicacion text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  turno public.turnos; previo public.cierres_efectivo; revision public.cierres_efectivo_revisiones;
  conteo public.cierres_efectivo_conteos; calculo jsonb; diferencia numeric;
  v_explicacion text := nullif(btrim(coalesce(p_explicacion, '')), '');
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia del cierre.'; END IF;
  PERFORM 1 FROM public.turnos WHERE id = p_turno FOR UPDATE;

  -- Reintento: devuelve el cierre ya guardado, aunque después se haya reabierto el turno.
  SELECT * INTO previo FROM public.cierres_efectivo WHERE id = p_operacion;
  IF FOUND THEN
    IF previo.turno_id IS DISTINCT FROM p_turno OR previo.registrado_por IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'La referencia corresponde a otro cierre.';
    END IF;
    RETURN jsonb_build_object('fase', 'cerrado', 'cierre', public.cierre_efectivo_ficha(p_operacion));
  END IF;

  turno := public.cierre_efectivo_tomar_turno(p_turno);
  SELECT * INTO revision FROM public.cierres_efectivo_revisiones WHERE id = public.cierre_efectivo_revision_abierta(p_turno);
  IF revision.id IS NULL AND EXISTS (SELECT 1 FROM public.cierres_efectivo_orden WHERE turno_id = p_turno AND ultimo AND en_ciclo) THEN
    RAISE EXCEPTION 'Este turno ya tiene su cierre de efectivo.';
  END IF;
  SELECT * INTO conteo FROM public.cierres_efectivo_conteos WHERE revision_id = revision.id ORDER BY numero DESC LIMIT 1;
  IF conteo.id IS NULL THEN RAISE EXCEPTION 'Registra primero el conteo del efectivo.'; END IF;

  -- Los gastos enlazados no pueden anularse en Finanzas mientras se guarda.
  PERFORM 1 FROM public.finanzas_pagos f JOIN public.cierres_efectivo_movimientos m ON m.finanzas_pago_id = f.id
    WHERE m.turno_id = p_turno AND m.anulado_en IS NULL FOR SHARE OF f;
  IF p_huella IS DISTINCT FROM public.cierre_efectivo_huella(p_turno, conteo.id) THEN
    RETURN public.cierre_efectivo_situacion(p_turno) || jsonb_build_object('cambio', true);
  END IF;

  calculo := public.cierre_efectivo_calculo(p_turno);
  diferencia := conteo.contado - (calculo->>'esperado')::numeric;
  IF diferencia <> 0 AND char_length(coalesce(v_explicacion, '')) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Escribe la explicación de la diferencia, de 3 a 300 caracteres.';
  END IF;

  INSERT INTO public.cierres_efectivo(id, turno_id, registrado_por, registrado_en,
    sencillo, otros_movimientos, efectivo_ventas, contado,
    formula, tipo, revision_id, reaperturas, cierre_anterior, motivo_correccion,
    sencillo_inicial, contado_inicial, conteos, explicacion, desglose)
  VALUES (p_operacion, p_turno, auth.uid(), clock_timestamp(),
    0, (calculo->>'entradas')::numeric - (calculo->>'salidas')::numeric,
    (calculo->>'ventas_efectivo')::numeric + (calculo->>'membresias_efectivo')::numeric, conteo.contado,
    2, revision.tipo, revision.id, revision.reaperturas, revision.cierre_anterior, revision.motivo_correccion,
    conteo.sencillo, (SELECT contado FROM public.cierres_efectivo_conteos WHERE revision_id = revision.id AND numero = 1),
    conteo.numero, CASE WHEN diferencia <> 0 THEN v_explicacion END, calculo);
  UPDATE public.cierres_efectivo_revisiones SET estado = 'confirmada' WHERE id = revision.id;
  RETURN jsonb_build_object('fase', 'cerrado', 'cierre', public.cierre_efectivo_ficha(p_operacion));
END $$;

-- Corregir no toca el cierre original: abre otro proceso que lo referencia.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_corregir(p_operacion uuid, p_cierre uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_turno bigint; turno public.turnos; v_motivo text := btrim(coalesce(p_motivo, ''));
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  SELECT turno_id INTO v_turno FROM public.cierres_efectivo WHERE id = p_cierre;
  IF NOT FOUND OR p_operacion IS NULL THEN RAISE EXCEPTION 'No se encontró el cierre.'; END IF;
  turno := public.cierre_efectivo_tomar_turno(v_turno);
  IF EXISTS (SELECT 1 FROM public.cierres_efectivo_revisiones
      WHERE id = p_operacion AND cierre_anterior = p_cierre AND creada_por = auth.uid()) THEN
    RETURN public.cierre_efectivo_situacion(v_turno);
  END IF;
  IF char_length(v_motivo) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Escribe el motivo de la corrección, de 3 a 300 caracteres.';
  END IF;
  IF public.cierre_efectivo_revision_abierta(v_turno) IS NOT NULL THEN
    RAISE EXCEPTION 'Este turno ya tiene una corrección en curso.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cierres_efectivo_orden WHERE id = p_cierre AND ultimo AND en_ciclo) THEN
    RAISE EXCEPTION 'Solo se corrige el cierre vigente del turno.';
  END IF;
  INSERT INTO public.cierres_efectivo_revisiones(id, turno_id, reaperturas, tipo, cierre_anterior, motivo_correccion, creada_por)
  VALUES (p_operacion, v_turno, coalesce(turno.reaperturas, 0), 'correccion', p_cierre, v_motivo, auth.uid());
  RETURN public.cierre_efectivo_situacion(v_turno);
END $$;

-- Una corrección iniciada por error se cancela si aún no se contó; deshace sus movimientos.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_cancelar_correccion(p_turno bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE revision public.cierres_efectivo_revisiones;
BEGIN
  PERFORM public.cierre_efectivo_tomar_turno(p_turno);
  PERFORM public.cierre_efectivo_exigir_sin_conteo(p_turno);
  SELECT * INTO revision FROM public.cierres_efectivo_revisiones WHERE id = public.cierre_efectivo_revision_abierta(p_turno);
  UPDATE public.cierres_efectivo_movimientos SET anulado_en = clock_timestamp(), anulado_por = auth.uid()
    WHERE turno_id = p_turno AND anulado_en IS NULL AND creado_en >= revision.creada_en;
  BEGIN
    UPDATE public.cierres_efectivo_movimientos SET anulado_en = NULL, anulado_por = NULL
      WHERE turno_id = p_turno AND anulado_en >= revision.creada_en AND creado_en < revision.creada_en;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Un gasto que quitaste ya se descontó en otro turno. Termina la corrección.';
  END;
  UPDATE public.cierres_efectivo_revisiones SET estado = 'descartada' WHERE id = revision.id;
  RETURN public.cierre_efectivo_situacion(p_turno);
END $$;

-- ---------------------------------------------------------------------------
-- 4. Historial
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cierre_efectivo_historial(
  p_pagina integer DEFAULT 1, p_desde date DEFAULT NULL, p_hasta date DEFAULT NULL,
  p_numero smallint DEFAULT NULL, p_persona uuid DEFAULT NULL, p_solo_finales boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE por_pagina constant integer := 15; pagina integer := greatest(1, least(coalesce(p_pagina, 1), 100000));
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede ver los cierres de efectivo.';
  END IF;
  RETURN (
    WITH filtrados AS (
      SELECT * FROM public.cierres_efectivo_orden o
      WHERE (p_desde IS NULL OR o.fecha >= p_desde) AND (p_hasta IS NULL OR o.fecha <= p_hasta)
        AND (p_numero IS NULL OR o.numero = p_numero) AND (p_persona IS NULL OR o.registrado_por = p_persona)
        AND (NOT coalesce(p_solo_finales, false) OR o.ultimo)
    ), visibles AS (
      SELECT * FROM filtrados ORDER BY fecha DESC, numero DESC, registrado_en DESC, id DESC
      LIMIT por_pagina OFFSET (pagina - 1) * por_pagina
    )
    SELECT jsonb_build_object('total', (SELECT count(*) FROM filtrados), 'por_pagina', por_pagina, 'pagina', pagina,
      'cierres', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'fecha', fecha, 'numero', numero,
          'turno_nombre', turno_nombre, 'cerrado_por', cerrado_por, 'registrado_en', registrado_en,
          'diferencia', diferencia, 'conteos', conteos, 'situacion', situacion, 'explicacion', explicacion)
          ORDER BY fecha DESC, numero DESC, registrado_en DESC, id DESC), '[]'::jsonb) FROM visibles)));
END $$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_detalle(p_cierre uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE ficha jsonb;
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede ver los cierres de efectivo.';
  END IF;
  ficha := public.cierre_efectivo_ficha(p_cierre);
  IF ficha IS NULL THEN RAISE EXCEPTION 'No se encontró el cierre.'; END IF;
  RETURN ficha;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Resumen mensual
-- ---------------------------------------------------------------------------
-- Un renglón por turno: solo su último cierre, por la fecha del turno.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_resumen(
  p_mes date DEFAULT NULL, p_numero smallint DEFAULT NULL, p_persona uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE inicio date := date_trunc('month', coalesce(p_mes, (now() AT TIME ZONE 'America/Guatemala')::date)::timestamp)::date;
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede ver el resumen de cierres.';
  END IF;
  RETURN (
    WITH mes AS (
      SELECT o.numero, o.turno_nombre, o.registrado_por, o.cerrado_por, o.diferencia,
        o.conteos > 1 OR o.tipo = 'correccion' AS recontado
      FROM public.cierres_efectivo_orden o
      WHERE o.ultimo AND o.fecha >= inicio AND o.fecha < (inicio + interval '1 month')::date
    ), grupos AS (
      SELECT grouping(numero, registrado_por) AS nivel, numero, registrado_por,
        max(turno_nombre) AS turno_nombre, max(cerrado_por) AS cerrado_por,
        jsonb_build_object(
          'cierres', count(*),
          'cuadraron', count(*) FILTER (WHERE diferencia = 0),
          'con_diferencia', count(*) FILTER (WHERE diferencia <> 0),
          'sobrante', coalesce(sum(diferencia) FILTER (WHERE diferencia > 0), 0)::numeric(12,2),
          'faltante', coalesce(-sum(diferencia) FILTER (WHERE diferencia < 0), 0)::numeric(12,2),
          'neta', coalesce(sum(diferencia), 0)::numeric(12,2),
          'recontados', count(*) FILTER (WHERE recontado)) AS totales
      FROM mes
      WHERE (p_numero IS NULL OR numero = p_numero) AND (p_persona IS NULL OR registrado_por = p_persona)
      GROUP BY GROUPING SETS ((), (numero), (registrado_por))
    )
    SELECT jsonb_build_object('mes', inicio,
      'totales', (SELECT totales FROM grupos WHERE nivel = 3),
      'por_turno', (SELECT coalesce(jsonb_agg(totales || jsonb_build_object('numero', numero, 'nombre', turno_nombre)
        ORDER BY numero), '[]'::jsonb) FROM grupos WHERE nivel = 1),
      'por_persona', (SELECT coalesce(jsonb_agg(totales || jsonb_build_object('id', registrado_por, 'nombre', cerrado_por)
        ORDER BY cerrado_por, registrado_por), '[]'::jsonb) FROM grupos WHERE nivel = 2),
      'turnos', (SELECT coalesce(jsonb_agg(jsonb_build_object('numero', x.numero, 'nombre', x.nombre) ORDER BY x.numero), '[]'::jsonb)
        FROM (SELECT numero, max(turno_nombre) AS nombre FROM mes GROUP BY numero) x),
      'personas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre) ORDER BY x.nombre, x.id), '[]'::jsonb)
        FROM (SELECT registrado_por AS id, max(cerrado_por) AS nombre FROM mes GROUP BY registrado_por) x)));
END $$;

-- ---------------------------------------------------------------------------
-- 7. Permisos
-- ---------------------------------------------------------------------------
-- En este proyecto las funciones nuevas nacen abiertas a todos: se cierran una por una.
REVOKE ALL ON FUNCTION
  public.cierre_efectivo_inmutable(), public.cierre_efectivo_monto_valido(numeric,numeric),
  public.cierre_efectivo_lista_movimientos(bigint), public.cierre_efectivo_calculo(bigint),
  public.cierre_efectivo_huella(bigint,uuid), public.cierre_efectivo_lista_conteos(uuid),
  public.cierre_efectivo_revision_abierta(bigint), public.cierre_efectivo_ficha(uuid),
  public.cierre_efectivo_situacion(bigint), public.cierre_efectivo_tomar_turno(bigint),
  public.cierre_efectivo_exigir_sin_conteo(bigint), public.cierre_efectivo_fecha_inicio(),
  public.cierre_efectivo_pendientes(), public.cierre_efectivo_estado(bigint),
  public.cierre_efectivo_anotar(uuid,bigint,text,numeric,text,uuid), public.cierre_efectivo_quitar(bigint,uuid),
  public.cierre_efectivo_contar(uuid,bigint,numeric,jsonb,numeric,text),
  public.cierre_efectivo_confirmar(uuid,bigint,text,text), public.cierre_efectivo_corregir(uuid,uuid,text),
  public.cierre_efectivo_cancelar_correccion(bigint),
  public.cierre_efectivo_historial(integer,date,date,smallint,uuid,boolean), public.cierre_efectivo_detalle(uuid),
  public.cierre_efectivo_resumen(date,smallint,uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.cierre_efectivo_pendientes(), public.cierre_efectivo_estado(bigint),
  public.cierre_efectivo_anotar(uuid,bigint,text,numeric,text,uuid), public.cierre_efectivo_quitar(bigint,uuid),
  public.cierre_efectivo_contar(uuid,bigint,numeric,jsonb,numeric,text),
  public.cierre_efectivo_confirmar(uuid,bigint,text,text), public.cierre_efectivo_corregir(uuid,uuid,text),
  public.cierre_efectivo_cancelar_correccion(bigint),
  public.cierre_efectivo_historial(integer,date,date,smallint,uuid,boolean), public.cierre_efectivo_detalle(uuid),
  public.cierre_efectivo_resumen(date,smallint,uuid)
TO authenticated;

-- Las funciones anteriores revelaban el esperado o cerraban sin conteo a ciegas.
-- No se borran; solo dejan de poder llamarse desde el navegador.
REVOKE EXECUTE ON FUNCTION public.efectivo_ventas_turno(bigint),
  public.registrar_cierre_efectivo(uuid,bigint,numeric,numeric,numeric) FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
