-- Cierre de efectivo en dos cortes diarios: «Corte 15:00» (tarde) y «Cierre del día» (dia).
-- Cada corte cubre desde el corte anterior hasta que empieza su conteo (primer conteo).
-- El primer corte empieza el 23/12/2026 a las 00:00 de Guatemala.
-- Mantiene el conteo a ciegas, las correcciones y la huella. Los cierres por turno quedan
-- como historial; sus revisiones y conteos no se tocan.
-- Se aplica junto con la versión de la web del chat 04: las funciones cambian de firma.
-- Hacer un respaldo antes de aplicar.

BEGIN;

-- 1. Columnas, reglas e índices -------------------------------------------------------
ALTER TABLE public.cierres_efectivo_revisiones
  ALTER COLUMN turno_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS corte_fecha date,
  ADD COLUMN IF NOT EXISTS corte_tipo text,
  ADD COLUMN IF NOT EXISTS periodo_desde timestamptz,
  ADD COLUMN IF NOT EXISTS periodo_hasta timestamptz;

ALTER TABLE public.cierres_efectivo
  ALTER COLUMN turno_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS corte_fecha date,
  ADD COLUMN IF NOT EXISTS corte_tipo text,
  ADD COLUMN IF NOT EXISTS periodo_desde timestamptz,
  ADD COLUMN IF NOT EXISTS periodo_hasta timestamptz;

ALTER TABLE public.cierres_efectivo_movimientos
  ALTER COLUMN turno_id DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS corte_fecha date,
  ADD COLUMN IF NOT EXISTS corte_tipo text;

ALTER TABLE public.cierres_efectivo_revisiones DROP CONSTRAINT IF EXISTS cierres_efectivo_revisiones_origen;
ALTER TABLE public.cierres_efectivo_revisiones ADD CONSTRAINT cierres_efectivo_revisiones_origen CHECK (
  (turno_id IS NOT NULL AND corte_fecha IS NULL AND corte_tipo IS NULL AND periodo_desde IS NULL AND periodo_hasta IS NULL)
  OR (turno_id IS NULL AND corte_fecha IS NOT NULL AND corte_tipo IN ('tarde','dia')
      AND periodo_desde IS NOT NULL AND periodo_hasta IS NOT NULL AND periodo_desde <= periodo_hasta));

ALTER TABLE public.cierres_efectivo DROP CONSTRAINT IF EXISTS cierres_efectivo_origen;
ALTER TABLE public.cierres_efectivo ADD CONSTRAINT cierres_efectivo_origen CHECK (
  (turno_id IS NOT NULL AND corte_fecha IS NULL AND corte_tipo IS NULL AND periodo_desde IS NULL AND periodo_hasta IS NULL)
  OR (turno_id IS NULL AND corte_fecha IS NOT NULL AND corte_tipo IN ('tarde','dia')
      AND periodo_desde IS NOT NULL AND periodo_hasta IS NOT NULL AND periodo_desde <= periodo_hasta));

ALTER TABLE public.cierres_efectivo_movimientos DROP CONSTRAINT IF EXISTS cierres_efectivo_movimientos_origen;
ALTER TABLE public.cierres_efectivo_movimientos ADD CONSTRAINT cierres_efectivo_movimientos_origen CHECK (
  (turno_id IS NOT NULL OR corte_fecha IS NOT NULL)
  AND ((corte_fecha IS NULL) = (corte_tipo IS NULL))
  AND (corte_tipo IS NULL OR corte_tipo IN ('tarde','dia')));

-- Un solo proceso abierto y un solo cierre original por corte.
CREATE UNIQUE INDEX IF NOT EXISTS cierres_efectivo_corte_abierta
  ON public.cierres_efectivo_revisiones(corte_fecha, corte_tipo)
  WHERE estado = 'abierta' AND corte_fecha IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS cierres_efectivo_corte_original
  ON public.cierres_efectivo_revisiones(corte_fecha, corte_tipo)
  WHERE tipo = 'original' AND estado <> 'descartada' AND corte_fecha IS NOT NULL;
CREATE INDEX IF NOT EXISTS cierres_efectivo_movimientos_corte
  ON public.cierres_efectivo_movimientos(corte_fecha, corte_tipo) WHERE anulado_en IS NULL;
-- Las ventas de cada corte se buscan por la hora de cobro.
CREATE INDEX IF NOT EXISTS ventas_cobrada_en ON public.ventas(cobrada_en);

-- 2. Orden de los cierres (turnos y cortes) --------------------------------------------
DROP VIEW IF EXISTS public.cierres_efectivo_orden;
CREATE VIEW public.cierres_efectivo_orden WITH (security_invoker = true) AS
SELECT x.id, x.turno_id, x.fecha, x.numero, x.turno_nombre, x.registrado_por, x.cerrado_por, x.registrado_en,
  x.formula, x.tipo, x.revision_id, x.cierre_anterior, x.motivo_correccion,
  x.sencillo, x.sencillo_inicial, x.otros_movimientos, x.efectivo_ventas,
  x.contado, x.contado_inicial, x.conteos, x.esperado, x.diferencia, x.explicacion, x.desglose,
  x.en_ciclo, x.orden = 1 AS ultimo,
  CASE WHEN NOT x.en_ciclo THEN 'antes_reapertura'
       WHEN x.orden = 1 THEN 'vigente'
       WHEN x.tipo_siguiente = 'correccion' THEN 'corregido'
       ELSE 'anterior' END AS situacion,
  x.corte_fecha, x.corte_tipo, x.periodo_desde, x.periodo_hasta
FROM (
  SELECT c.id, c.turno_id, c.registrado_por, c.registrado_en, c.formula, c.tipo, c.revision_id,
    c.cierre_anterior, c.motivo_correccion, c.sencillo, c.sencillo_inicial, c.otros_movimientos,
    c.efectivo_ventas, c.contado, c.contado_inicial, c.conteos, c.esperado, c.diferencia,
    c.explicacion, c.desglose, c.reaperturas,
    c.corte_fecha, c.corte_tipo, c.periodo_desde, c.periodo_hasta,
    coalesce(t.fecha, c.corte_fecha) AS fecha, t.numero,
    coalesce(h.nombre, CASE c.corte_tipo WHEN 'tarde' THEN 'Corte 15:00' WHEN 'dia' THEN 'Cierre del día' END) AS turno_nombre,
    p.nombre_completo AS cerrado_por,
    CASE WHEN c.turno_id IS NULL THEN true
         WHEN c.reaperturas IS NOT NULL THEN c.reaperturas = coalesce(t.reaperturas, 0)
         ELSE c.registrado_en >= coalesce(t.reabierto_en, '-infinity'::timestamptz) END AS en_ciclo,
    row_number() OVER recientes AS orden,
    lag(c.tipo) OVER recientes AS tipo_siguiente
  FROM public.cierres_efectivo c
  LEFT JOIN public.turnos t ON t.id = c.turno_id
  LEFT JOIN public.turnos_horario h ON h.numero = t.numero
  LEFT JOIN public.perfiles p ON p.id = c.registrado_por
  WINDOW recientes AS (PARTITION BY c.turno_id, c.corte_fecha, c.corte_tipo ORDER BY c.registrado_en DESC, c.id DESC)
) x;
REVOKE ALL ON public.cierres_efectivo_orden FROM PUBLIC, anon, authenticated;

-- 3. Funciones auxiliares de los cortes ------------------------------------------------
CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_nombre(p_tipo text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_tipo WHEN 'tarde' THEN 'Corte 15:00' WHEN 'dia' THEN 'Cierre del día' END
$$;

-- Número correlativo de cada corte: dos por día, primero tarde y luego día.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_orden(p_fecha date, p_tipo text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT (p_fecha - DATE '2000-01-01') * 2 + CASE WHEN p_tipo = 'dia' THEN 1 ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_inicio()
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT public.cierre_efectivo_fecha_inicio()::timestamp AT TIME ZONE 'America/Guatemala'
$$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_hoy()
RETURNS date LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT (now() AT TIME ZONE 'America/Guatemala')::date
$$;

-- Último corte ya contado (abierto o confirmado).
CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_ultimo()
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT max(public.cierre_efectivo_corte_orden(r.corte_fecha, r.corte_tipo))
  FROM public.cierres_efectivo_revisiones r
  WHERE r.tipo = 'original' AND r.estado <> 'descartada' AND r.corte_fecha IS NOT NULL
$$;

-- Corte abierto: el siguiente al último contado, o el primero del sistema.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_siguiente()
RETURNS integer LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT greatest(coalesce(public.cierre_efectivo_corte_ultimo(), -1) + 1,
    public.cierre_efectivo_corte_orden(public.cierre_efectivo_fecha_inicio(), 'tarde'))
$$;

-- Inicio del periodo del corte abierto: donde terminó el corte anterior.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_desde()
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce((SELECT max(r.periodo_hasta) FROM public.cierres_efectivo_revisiones r
    WHERE r.tipo = 'original' AND r.estado <> 'descartada' AND r.corte_fecha IS NOT NULL),
    public.cierre_efectivo_corte_inicio())
$$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_revision_abierta(p_fecha date, p_tipo text)
RETURNS uuid LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT r.id FROM public.cierres_efectivo_revisiones r
  WHERE r.corte_fecha = p_fecha AND r.corte_tipo = p_tipo AND r.estado = 'abierta'
$$;

-- Movimientos vigentes del corte. Un gasto anulado en Finanzas deja de contar.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_lista_movimientos_corte(p_fecha date, p_tipo text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'direccion', m.direccion, 'tipo', m.tipo, 'monto', m.monto, 'motivo', m.motivo,
      'de_finanzas', m.finanzas_pago_id IS NOT NULL, 'autor', p.nombre_completo, 'creado_en', m.creado_en
    ) ORDER BY m.creado_en, m.id), '[]'::jsonb)
  FROM public.cierres_efectivo_movimientos m
  LEFT JOIN public.finanzas_pagos f ON f.id = m.finanzas_pago_id
  LEFT JOIN public.perfiles p ON p.id = m.creado_por
  WHERE m.corte_fecha = p_fecha AND m.corte_tipo = p_tipo AND m.anulado_en IS NULL AND f.anulado_en IS NULL
$$;

-- Efectivo esperado del periodo de la revisión: ventas cobradas (ventas.cobrada_en) desde el
-- corte anterior hasta el conteo + membresías en efectivo + otras entradas - salidas.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_calculo_corte(p_revision uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  WITH r AS (
    SELECT rv.corte_fecha, rv.corte_tipo, rv.periodo_desde, rv.periodo_hasta
    FROM public.cierres_efectivo_revisiones rv WHERE rv.id = p_revision
  ), cobros AS (
    SELECT vt.total, vt.metodo_pago, vt.anulada_en IS NOT NULL AS anulada,
      EXISTS (SELECT 1 FROM public.renovaciones_recepcion rr WHERE rr.id = vt.id) AS membresia
    FROM public.ventas vt, r
    WHERE vt.cobrada_en >= r.periodo_desde AND vt.cobrada_en < r.periodo_hasta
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
    SELECT public.cierre_efectivo_lista_movimientos_corte(r.corte_fecha, r.corte_tipo) AS movimientos FROM r
  ), m AS (
    SELECT coalesce(sum((x->>'monto')::numeric) FILTER (WHERE x->>'direccion' = 'entrada'), 0)::numeric(12,2) AS entradas,
           coalesce(sum((x->>'monto')::numeric) FILTER (WHERE x->>'direccion' = 'salida'), 0)::numeric(12,2) AS salidas
    FROM lista LEFT JOIN LATERAL jsonb_array_elements(lista.movimientos) x ON true
  )
  SELECT jsonb_build_object(
    'ventas_efectivo', v.ventas, 'membresias_efectivo', v.membresias,
    'movimientos', lista.movimientos, 'entradas', m.entradas, 'salidas', m.salidas,
    'esperado', v.ventas + v.membresias + m.entradas - m.salidas,
    'otros_metodos', jsonb_build_object('Tarjeta', v.tarjeta, 'Transferencia', v.transferencia, 'Depósito', v.deposito),
    'anuladas', v.anuladas, 'total_anulado', v.total_anulado,
    'desde', r.periodo_desde, 'hasta', r.periodo_hasta)
  FROM v, lista, m, r
$$;

-- Identifica exactamente lo que se mostró: si cambia algo, la confirmación se detiene.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_huella_corte(p_revision uuid, p_conteo uuid)
RETURNS text LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    public.cierre_efectivo_calculo_corte(p_revision), p_conteo, p_revision,
    (SELECT jsonb_agg(jsonb_build_array(vt.id, vt.metodo_pago, vt.total, vt.anulada_en IS NULL) ORDER BY vt.id)
       FROM public.ventas vt, public.cierres_efectivo_revisiones r
       WHERE r.id = p_revision AND vt.cobrada_en >= r.periodo_desde AND vt.cobrada_en < r.periodo_hasta)
  )::text, 'UTF8')), 'hex')
$$;

-- Exige administración y un corte válido; serializa las operaciones de cortes.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_tomar_corte(p_fecha date, p_tipo text)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  IF p_fecha IS NULL OR p_tipo IS NULL OR p_tipo NOT IN ('tarde','dia') THEN
    RAISE EXCEPTION 'Elige el corte: Corte 15:00 o Cierre del día.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('cierre_efectivo_cortes'));
END;
$$;

-- Motivo por el que no se puede contar o anotar en un corte (NULL si se puede).
CREATE OR REPLACE FUNCTION public.cierre_efectivo_corte_bloqueo(p_fecha date, p_tipo text, p_accion text)
RETURNS text LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  v_orden integer := public.cierre_efectivo_corte_orden(p_fecha, p_tipo);
  v_siguiente integer := public.cierre_efectivo_corte_siguiente();
  v_rev uuid := public.cierre_efectivo_corte_revision_abierta(p_fecha, p_tipo);
  v_fecha date;
  v_tipo text;
  v_ultimo record;
BEGIN
  IF p_fecha < public.cierre_efectivo_fecha_inicio() THEN
    RETURN 'El cierre de efectivo por cortes empieza el 23 dic 2026: ese corte es anterior y no se cuenta.';
  END IF;
  IF v_orden > public.cierre_efectivo_corte_orden(public.cierre_efectivo_corte_hoy(), 'dia') THEN
    RETURN 'Ese corte todavía no llega.';
  END IF;
  IF v_rev IS NOT NULL THEN
    IF p_accion = 'anotar' AND EXISTS (SELECT 1 FROM public.cierres_efectivo_conteos c WHERE c.revision_id = v_rev) THEN
      RETURN 'El dinero ya se contó: los movimientos no se cambian para que cuadre.';
    END IF;
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.cierres_efectivo_revisiones r
             WHERE r.corte_fecha = p_fecha AND r.corte_tipo = p_tipo AND r.tipo = 'original' AND r.estado = 'confirmada') THEN
    RETURN 'Este corte ya tiene su cierre de efectivo. Inicia una corrección desde el historial.';
  END IF;
  IF v_orden < v_siguiente THEN
    RETURN 'Ese corte se saltó: lo que pasó en él ya quedó en el corte siguiente.';
  END IF;
  IF p_accion = 'anotar' AND v_orden > v_siguiente THEN
    v_fecha := DATE '2000-01-01' + (v_siguiente / 2);
    v_tipo := CASE WHEN v_siguiente % 2 = 1 THEN 'dia' ELSE 'tarde' END;
    RETURN 'Los movimientos van al corte abierto: anótalos en el ' || public.cierre_efectivo_corte_nombre(v_tipo)
      || ' del ' || to_char(v_fecha, 'DD/MM') || '.';
  END IF;
  IF p_accion = 'contar' THEN
    SELECT r.corte_fecha, r.corte_tipo INTO v_fecha, v_tipo FROM public.cierres_efectivo_revisiones r
    WHERE r.estado = 'abierta' AND r.tipo = 'original' AND r.corte_fecha IS NOT NULL
    ORDER BY r.corte_fecha, r.corte_tipo LIMIT 1;
    IF FOUND THEN
      RETURN 'Confirma primero el ' || public.cierre_efectivo_corte_nombre(v_tipo) || ' del '
        || to_char(v_fecha, 'DD/MM') || ': ya se contó.';
    END IF;
    -- El Corte 15:00 se cuenta desde las 15:00 de Guatemala de su día.
    IF p_tipo = 'tarde' AND now() < ((p_fecha + TIME '15:00') AT TIME ZONE 'America/Guatemala') THEN
      RETURN 'El Corte 15:00 se cuenta desde las 15:00.';
    END IF;
    -- El Cierre del día se cuenta cuando ningún turno del día sigue abierto y el último ya cerró
    -- (si el último no llegó a abrirse, cuando pasa su hora de fin).
    IF p_tipo = 'dia' THEN
      IF EXISTS (SELECT 1 FROM public.turnos t WHERE t.fecha = p_fecha AND t.estado = 'abierto') THEN
        RETURN 'El Cierre del día se cuenta cuando el último turno esté cerrado.';
      END IF;
      SELECT h.numero, h.hora_fin INTO v_ultimo FROM public.horario_turnos_para_fecha(p_fecha) h
      ORDER BY h.hora_fin DESC, h.numero DESC LIMIT 1;
      IF FOUND
         AND NOT EXISTS (SELECT 1 FROM public.turnos t
                         WHERE t.fecha = p_fecha AND t.numero = v_ultimo.numero AND t.estado = 'cerrado')
         AND now() < ((p_fecha + v_ultimo.hora_fin) AT TIME ZONE 'America/Guatemala') THEN
        RETURN 'El Cierre del día se cuenta cuando el último turno esté cerrado.';
      END IF;
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

-- 4. Ficha y situación --------------------------------------------------------------
-- Detalle guardado de un cierre, con todos sus conteos y los demás cierres del turno o corte.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_ficha(p_cierre uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT to_jsonb(o) - 'en_ciclo' || jsonb_build_object(
    'lista_conteos', public.cierre_efectivo_lista_conteos(o.revision_id),
    -- Conteos que quedaron sin confirmar (turno reabierto o corrección cancelada).
    'conteos_descartados', (
      SELECT coalesce(jsonb_agg(c ORDER BY r.creada_en, (c->>'numero')::int), '[]'::jsonb)
      FROM public.cierres_efectivo_revisiones r
      CROSS JOIN LATERAL jsonb_array_elements(public.cierre_efectivo_lista_conteos(r.id)) c
      WHERE r.turno_id IS NOT DISTINCT FROM o.turno_id
        AND r.corte_fecha IS NOT DISTINCT FROM o.corte_fecha AND r.corte_tipo IS NOT DISTINCT FROM o.corte_tipo
        AND r.id IS DISTINCT FROM o.revision_id AND r.estado <> 'confirmada'
        AND r.creada_en <= o.registrado_en),
    'otros_cierres', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'registrado_en', x.registrado_en,
        'cerrado_por', x.cerrado_por, 'diferencia', x.diferencia, 'situacion', x.situacion) ORDER BY x.registrado_en), '[]'::jsonb)
      FROM public.cierres_efectivo_orden x
      WHERE x.turno_id IS NOT DISTINCT FROM o.turno_id
        AND x.corte_fecha IS NOT DISTINCT FROM o.corte_fecha AND x.corte_tipo IS NOT DISTINCT FROM o.corte_tipo
        AND x.id <> o.id))
  FROM public.cierres_efectivo_orden o WHERE o.id = p_cierre
$$;

-- Situación del corte. Antes del conteo NO incluye ventas, esperado, totales ni huella.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_situacion_corte(p_fecha date, p_tipo text)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path = '' AS $$
DECLARE
  v_rev public.cierres_efectivo_revisiones;
  v_conteo public.cierres_efectivo_conteos;
  v_cierre uuid;
  v_desde timestamptz;
  v_hasta timestamptz;
  v_bloq_contar text;
  v_bloq_anotar text;
  v_base jsonb;
  v_calculo jsonb;
BEGIN
  SELECT * INTO v_rev FROM public.cierres_efectivo_revisiones
  WHERE id = public.cierre_efectivo_corte_revision_abierta(p_fecha, p_tipo);

  IF v_rev.id IS NULL THEN
    SELECT o.id, o.periodo_desde, o.periodo_hasta INTO v_cierre, v_desde, v_hasta
    FROM public.cierres_efectivo_orden o
    WHERE o.corte_fecha = p_fecha AND o.corte_tipo = p_tipo AND o.ultimo;
    IF v_cierre IS NOT NULL THEN
      RETURN jsonb_build_object(
        'corte', jsonb_build_object('fecha', p_fecha, 'tipo', p_tipo,
          'nombre', public.cierre_efectivo_corte_nombre(p_tipo), 'desde', v_desde, 'hasta', v_hasta),
        'fase', 'cerrado', 'cierre', public.cierre_efectivo_ficha(v_cierre));
    END IF;
    IF public.cierre_efectivo_corte_orden(p_fecha, p_tipo) < public.cierre_efectivo_corte_siguiente() THEN
      RETURN jsonb_build_object(
        'corte', jsonb_build_object('fecha', p_fecha, 'tipo', p_tipo,
          'nombre', public.cierre_efectivo_corte_nombre(p_tipo), 'desde', NULL, 'hasta', NULL),
        'fase', 'omitido', 'bloqueo', public.cierre_efectivo_corte_bloqueo(p_fecha, p_tipo, 'contar'));
    END IF;
  END IF;

  v_bloq_contar := public.cierre_efectivo_corte_bloqueo(p_fecha, p_tipo, 'contar');
  v_bloq_anotar := public.cierre_efectivo_corte_bloqueo(p_fecha, p_tipo, 'anotar');
  v_base := jsonb_build_object(
    'corte', jsonb_build_object('fecha', p_fecha, 'tipo', p_tipo,
      'nombre', public.cierre_efectivo_corte_nombre(p_tipo),
      'desde', coalesce(v_rev.periodo_desde, public.cierre_efectivo_corte_desde()),
      'hasta', v_rev.periodo_hasta),
    'puede_contar', v_bloq_contar IS NULL,
    'puede_anotar', v_bloq_anotar IS NULL,
    'bloqueo', coalesce(v_bloq_contar, v_bloq_anotar),
    'correccion', CASE WHEN v_rev.tipo = 'correccion' THEN jsonb_build_object(
      'cierre_anterior', v_rev.cierre_anterior, 'motivo', v_rev.motivo_correccion) END,
    'movimientos', public.cierre_efectivo_lista_movimientos_corte(p_fecha, p_tipo));

  SELECT * INTO v_conteo FROM public.cierres_efectivo_conteos
  WHERE revision_id = v_rev.id ORDER BY numero DESC LIMIT 1;

  IF v_conteo.id IS NULL THEN
    RETURN v_base || jsonb_build_object('fase', 'por_contar', 'gastos', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'concepto', f.concepto, 'monto', f.monto,
        'fecha', f.fecha_pago) ORDER BY f.fecha_pago, f.creado_en), '[]'::jsonb)
      FROM public.finanzas_pagos f
      WHERE f.origen = 'caja' AND f.metodo = 'Efectivo' AND f.anulado_en IS NULL
        AND f.fecha_pago BETWEEN public.cierre_efectivo_fecha_inicio() AND public.cierre_efectivo_corte_hoy()
        AND NOT EXISTS (SELECT 1 FROM public.cierres_efectivo_movimientos m
                        WHERE m.finanzas_pago_id = f.id AND m.anulado_en IS NULL)));
  END IF;

  v_calculo := public.cierre_efectivo_calculo_corte(v_rev.id);
  RETURN v_base || jsonb_build_object(
    'fase', 'contado',
    'conteos', public.cierre_efectivo_lista_conteos(v_rev.id),
    'resultado', v_calculo || jsonb_build_object(
      'contado', v_conteo.contado, 'sencillo', v_conteo.sencillo,
      'diferencia', (v_conteo.contado - (v_calculo->>'esperado')::numeric)::numeric(12,2),
      'huella', public.cierre_efectivo_huella_corte(v_rev.id, v_conteo.id)));
END;
$$;

-- 5. Funciones públicas ----------------------------------------------------------------
DROP FUNCTION IF EXISTS public.cierre_efectivo_pendientes();
DROP FUNCTION IF EXISTS public.cierre_efectivo_corregir(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.cierre_efectivo_historial(integer, date, date, smallint, uuid, boolean);
DROP FUNCTION IF EXISTS public.cierre_efectivo_resumen(date, smallint, uuid);

-- Cortes por contar o en proceso: los abiertos y los del corte abierto hasta el de hoy.
CREATE FUNCTION public.cierre_efectivo_pendientes()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_salida jsonb;
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'fecha', x.fecha, 'tipo', x.tipo, 'nombre', public.cierre_efectivo_corte_nombre(x.tipo),
      'contado', x.contado, 'correccion', x.correccion,
      'puede_contar', public.cierre_efectivo_corte_bloqueo(x.fecha, x.tipo, 'contar') IS NULL
    ) ORDER BY x.orden), '[]'::jsonb)
  INTO v_salida
  FROM (
    SELECT u.* FROM (
      SELECT r.corte_fecha AS fecha, r.corte_tipo AS tipo,
        public.cierre_efectivo_corte_orden(r.corte_fecha, r.corte_tipo) AS orden,
        EXISTS (SELECT 1 FROM public.cierres_efectivo_conteos c WHERE c.revision_id = r.id) AS contado,
        r.tipo = 'correccion' AS correccion
      FROM public.cierres_efectivo_revisiones r
      WHERE r.estado = 'abierta' AND r.corte_fecha IS NOT NULL
      UNION ALL
      SELECT DATE '2000-01-01' + (g / 2), CASE WHEN g % 2 = 1 THEN 'dia' ELSE 'tarde' END, g, false, false
      FROM generate_series(public.cierre_efectivo_corte_siguiente(),
        public.cierre_efectivo_corte_orden(public.cierre_efectivo_corte_hoy(), 'dia')) g
    ) u ORDER BY u.orden LIMIT 200
  ) x;
  RETURN v_salida;
END;
$$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_estado(p_fecha date, p_tipo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.cierre_efectivo_tomar_corte(p_fecha, p_tipo);
  RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo);
END;
$$;

-- Conteo a ciegas. El primer conteo fija el fin del periodo del corte.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_contar(
  p_operacion uuid, p_fecha date, p_tipo text, p_contado numeric,
  p_denominaciones jsonb DEFAULT NULL, p_sencillo numeric DEFAULT NULL, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_rev public.cierres_efectivo_revisiones;
  v_prev public.cierres_efectivo_conteos;
  v_prev_rev public.cierres_efectivo_revisiones;
  v_bloqueo text;
  v_total numeric := 0;
  v_clave text;
  v_valor jsonb;
  v_numero integer;
  v_desde timestamptz;
  v_motivo text := nullif(btrim(p_motivo), '');
BEGIN
  PERFORM public.cierre_efectivo_tomar_corte(p_fecha, p_tipo);
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia del conteo.'; END IF;
  IF p_contado IS NULL THEN RAISE EXCEPTION 'Escribe el efectivo contado. Si no hay dinero, escribe 0.'; END IF;
  IF NOT public.cierre_efectivo_monto_valido(p_contado, 0)
     OR (p_sencillo IS NOT NULL AND NOT public.cierre_efectivo_monto_valido(p_sencillo, 0)) THEN
    RAISE EXCEPTION 'Revisa el monto: sin negativos y con dos decimales como máximo.';
  END IF;

  IF p_denominaciones IS NOT NULL THEN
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
    IF v_total <> p_contado THEN
      RAISE EXCEPTION 'El total no coincide con los billetes y monedas.';
    END IF;
  END IF;

  -- Reintento de la misma operación: devuelve la situación sin duplicar.
  SELECT * INTO v_prev FROM public.cierres_efectivo_conteos WHERE id = p_operacion;
  IF FOUND THEN
    SELECT * INTO v_prev_rev FROM public.cierres_efectivo_revisiones WHERE id = v_prev.revision_id;
    IF v_prev_rev.corte_fecha IS DISTINCT FROM p_fecha OR v_prev_rev.corte_tipo IS DISTINCT FROM p_tipo
       OR v_prev.contado_por IS DISTINCT FROM auth.uid() OR v_prev.contado <> p_contado THEN
      RAISE EXCEPTION 'La referencia corresponde a otro conteo.';
    END IF;
    RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo);
  END IF;

  v_bloqueo := public.cierre_efectivo_corte_bloqueo(p_fecha, p_tipo, 'contar');
  IF v_bloqueo IS NOT NULL THEN RAISE EXCEPTION '%', v_bloqueo; END IF;

  SELECT * INTO v_rev FROM public.cierres_efectivo_revisiones
  WHERE id = public.cierre_efectivo_corte_revision_abierta(p_fecha, p_tipo) FOR UPDATE;

  IF v_rev.id IS NULL THEN
    v_desde := public.cierre_efectivo_corte_desde();
    INSERT INTO public.cierres_efectivo_revisiones
      (turno_id, reaperturas, tipo, creada_por, corte_fecha, corte_tipo, periodo_desde, periodo_hasta)
    VALUES (NULL, 0, 'original', auth.uid(), p_fecha, p_tipo, v_desde, greatest(clock_timestamp(), v_desde))
    RETURNING * INTO v_rev;
    -- Lo anotado en cortes que se saltaron pasa a este corte.
    UPDATE public.cierres_efectivo_movimientos m
    SET corte_fecha = p_fecha, corte_tipo = p_tipo
    WHERE m.anulado_en IS NULL AND m.corte_fecha IS NOT NULL
      AND public.cierre_efectivo_corte_orden(m.corte_fecha, m.corte_tipo) < public.cierre_efectivo_corte_orden(p_fecha, p_tipo)
      AND NOT EXISTS (SELECT 1 FROM public.cierres_efectivo_revisiones r
                      WHERE r.corte_fecha = m.corte_fecha AND r.corte_tipo = m.corte_tipo AND r.estado <> 'descartada');
  END IF;

  SELECT coalesce(max(c.numero), 0) + 1 INTO v_numero
  FROM public.cierres_efectivo_conteos c WHERE c.revision_id = v_rev.id;
  IF v_numero > 1 AND (v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 3 AND 300) THEN
    RAISE EXCEPTION 'Este corte ya tiene un conteo guardado. Para volver a contar, escribe el motivo, de 3 a 300 caracteres.';
  END IF;

  INSERT INTO public.cierres_efectivo_conteos
    (id, revision_id, numero, contado, sencillo, denominaciones, motivo, contado_por)
  VALUES (p_operacion, v_rev.id, v_numero, p_contado, p_sencillo, p_denominaciones,
    CASE WHEN v_numero > 1 THEN v_motivo END, auth.uid());

  RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo);
END;
$$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_confirmar(
  p_operacion uuid, p_fecha date, p_tipo text, p_huella text, p_explicacion text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_rev public.cierres_efectivo_revisiones;
  v_conteo public.cierres_efectivo_conteos;
  v_primero public.cierres_efectivo_conteos;
  v_prev public.cierres_efectivo;
  v_calculo jsonb;
  v_diferencia numeric;
  v_explicacion text := nullif(btrim(p_explicacion), '');
BEGIN
  PERFORM public.cierre_efectivo_tomar_corte(p_fecha, p_tipo);
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia del cierre.'; END IF;

  SELECT * INTO v_prev FROM public.cierres_efectivo WHERE id = p_operacion;
  IF FOUND THEN
    IF v_prev.corte_fecha IS DISTINCT FROM p_fecha OR v_prev.corte_tipo IS DISTINCT FROM p_tipo
       OR v_prev.registrado_por IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'La referencia corresponde a otro cierre.';
    END IF;
    RETURN jsonb_build_object('fase', 'cerrado', 'cierre', public.cierre_efectivo_ficha(p_operacion));
  END IF;

  SELECT * INTO v_rev FROM public.cierres_efectivo_revisiones
  WHERE id = public.cierre_efectivo_corte_revision_abierta(p_fecha, p_tipo) FOR UPDATE;
  IF v_rev.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.cierres_efectivo c WHERE c.corte_fecha = p_fecha AND c.corte_tipo = p_tipo) THEN
      RAISE EXCEPTION 'Este corte ya tiene su cierre de efectivo.';
    END IF;
    RAISE EXCEPTION 'Registra primero el conteo del efectivo.';
  END IF;

  SELECT * INTO v_conteo FROM public.cierres_efectivo_conteos
  WHERE revision_id = v_rev.id ORDER BY numero DESC LIMIT 1;
  IF v_conteo.id IS NULL THEN RAISE EXCEPTION 'Registra primero el conteo del efectivo.'; END IF;
  SELECT * INTO v_primero FROM public.cierres_efectivo_conteos WHERE revision_id = v_rev.id AND numero = 1;

  -- Que nadie anule en Finanzas un gasto descontado mientras se confirma.
  PERFORM 1 FROM public.finanzas_pagos f
  JOIN public.cierres_efectivo_movimientos m ON m.finanzas_pago_id = f.id
  WHERE m.corte_fecha = p_fecha AND m.corte_tipo = p_tipo AND m.anulado_en IS NULL
  FOR SHARE OF f;

  IF public.cierre_efectivo_huella_corte(v_rev.id, v_conteo.id) IS DISTINCT FROM p_huella THEN
    RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo) || jsonb_build_object('cambio', true);
  END IF;

  v_calculo := public.cierre_efectivo_calculo_corte(v_rev.id);
  v_diferencia := v_conteo.contado - (v_calculo->>'esperado')::numeric;
  IF v_diferencia <> 0 AND (v_explicacion IS NULL OR char_length(v_explicacion) NOT BETWEEN 3 AND 300) THEN
    RAISE EXCEPTION 'Escribe la explicación de la diferencia, de 3 a 300 caracteres.';
  END IF;

  INSERT INTO public.cierres_efectivo (
    id, turno_id, registrado_por, registrado_en, sencillo, otros_movimientos, efectivo_ventas, contado,
    formula, tipo, revision_id, reaperturas, cierre_anterior, motivo_correccion,
    sencillo_inicial, contado_inicial, conteos, explicacion, desglose,
    corte_fecha, corte_tipo, periodo_desde, periodo_hasta)
  VALUES (
    p_operacion, NULL, auth.uid(), clock_timestamp(), 0,
    (v_calculo->>'entradas')::numeric - (v_calculo->>'salidas')::numeric,
    (v_calculo->>'ventas_efectivo')::numeric + (v_calculo->>'membresias_efectivo')::numeric,
    v_conteo.contado, 2, v_rev.tipo, v_rev.id, 0, v_rev.cierre_anterior, v_rev.motivo_correccion,
    v_conteo.sencillo, v_primero.contado, v_conteo.numero,
    CASE WHEN v_diferencia <> 0 THEN v_explicacion END, v_calculo,
    p_fecha, p_tipo, v_rev.periodo_desde, v_rev.periodo_hasta);

  UPDATE public.cierres_efectivo_revisiones SET estado = 'confirmada' WHERE id = v_rev.id;
  RETURN jsonb_build_object('fase', 'cerrado', 'cierre', public.cierre_efectivo_ficha(p_operacion));
END;
$$;

-- «Mover» dinero: entradas y salidas que no vienen de una venta. Van al corte abierto.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_anotar(
  p_operacion uuid, p_fecha date, p_tipo text, p_tipo_movimiento text, p_monto numeric, p_motivo text,
  p_gasto uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_mov public.cierres_efectivo_movimientos;
  v_gasto public.finanzas_pagos;
  v_bloqueo text;
  v_monto numeric := p_monto;
  v_motivo text := nullif(btrim(p_motivo), '');
BEGIN
  PERFORM public.cierre_efectivo_tomar_corte(p_fecha, p_tipo);
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia del movimiento.'; END IF;

  SELECT * INTO v_mov FROM public.cierres_efectivo_movimientos WHERE id = p_operacion;
  IF FOUND THEN
    IF v_mov.corte_fecha IS DISTINCT FROM p_fecha OR v_mov.corte_tipo IS DISTINCT FROM p_tipo
       OR v_mov.tipo IS DISTINCT FROM p_tipo_movimiento OR v_mov.creado_por IS DISTINCT FROM auth.uid()
       OR v_mov.finanzas_pago_id IS DISTINCT FROM p_gasto THEN
      RAISE EXCEPTION 'La referencia corresponde a otro movimiento.';
    END IF;
    RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo);
  END IF;

  IF p_tipo_movimiento IS NULL
     OR p_tipo_movimiento NOT IN ('membresia','otro_ingreso','gasto','retiro','deposito','otra_salida') THEN
    RAISE EXCEPTION 'Elige el tipo de movimiento.';
  END IF;
  v_bloqueo := public.cierre_efectivo_corte_bloqueo(p_fecha, p_tipo, 'anotar');
  IF v_bloqueo IS NOT NULL THEN RAISE EXCEPTION '%', v_bloqueo; END IF;

  IF p_gasto IS NOT NULL THEN
    IF p_tipo_movimiento <> 'gasto' THEN RAISE EXCEPTION 'Un gasto de Finanzas solo se anota como gasto.'; END IF;
    SELECT * INTO v_gasto FROM public.finanzas_pagos WHERE id = p_gasto FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el gasto.'; END IF;
    IF v_gasto.anulado_en IS NOT NULL THEN RAISE EXCEPTION 'Ese gasto está anulado en Finanzas.'; END IF;
    IF v_gasto.origen IS DISTINCT FROM 'caja' OR v_gasto.metodo IS DISTINCT FROM 'Efectivo'
       OR v_gasto.fecha_pago < public.cierre_efectivo_fecha_inicio() THEN
      RAISE EXCEPTION 'Ese gasto no se pagó con el efectivo de caja de este corte.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.cierres_efectivo_movimientos m
               WHERE m.finanzas_pago_id = p_gasto AND m.anulado_en IS NULL) THEN
      RAISE EXCEPTION 'Ese gasto ya está descontado en un corte.';
    END IF;
    v_monto := v_gasto.monto;
    v_motivo := left('Finanzas: ' || v_gasto.concepto, 200);
  END IF;

  IF v_monto IS NULL OR NOT public.cierre_efectivo_monto_valido(v_monto, 0.01) THEN
    RAISE EXCEPTION 'Escribe un monto mayor que cero, con dos decimales como máximo.';
  END IF;
  IF v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 3 AND 200 THEN
    RAISE EXCEPTION 'Escribe el motivo del movimiento, de 3 a 200 caracteres.';
  END IF;

  BEGIN
    INSERT INTO public.cierres_efectivo_movimientos
      (id, turno_id, corte_fecha, corte_tipo, tipo, monto, motivo, finanzas_pago_id, creado_por)
    VALUES (p_operacion, NULL, p_fecha, p_tipo, p_tipo_movimiento, v_monto, v_motivo, p_gasto, auth.uid());
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION '%', CASE WHEN p_gasto IS NULL THEN 'La referencia corresponde a otro movimiento.'
                              ELSE 'Ese gasto ya está descontado en un corte.' END;
  END;

  RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo);
END;
$$;

CREATE OR REPLACE FUNCTION public.cierre_efectivo_quitar(p_fecha date, p_tipo text, p_movimiento uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_bloqueo text;
BEGIN
  PERFORM public.cierre_efectivo_tomar_corte(p_fecha, p_tipo);
  v_bloqueo := public.cierre_efectivo_corte_bloqueo(p_fecha, p_tipo, 'anotar');
  IF v_bloqueo IS NOT NULL THEN RAISE EXCEPTION '%', v_bloqueo; END IF;
  UPDATE public.cierres_efectivo_movimientos
  SET anulado_en = clock_timestamp(), anulado_por = auth.uid()
  WHERE id = p_movimiento AND corte_fecha = p_fecha AND corte_tipo = p_tipo AND anulado_en IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el movimiento.'; END IF;
  RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo);
END;
$$;

-- Corrección de un cierre de corte: reabre el mismo periodo para contar otra vez.
CREATE FUNCTION public.cierre_efectivo_corregir(p_operacion uuid, p_cierre uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_cierre record;
  v_prev public.cierres_efectivo_revisiones;
  v_motivo text := nullif(btrim(p_motivo), '');
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede registrar el cierre de efectivo.';
  END IF;
  IF p_operacion IS NULL THEN RAISE EXCEPTION 'Falta la referencia de la corrección.'; END IF;
  SELECT o.id, o.turno_id, o.corte_fecha, o.corte_tipo, o.periodo_desde, o.periodo_hasta, o.ultimo
  INTO v_cierre FROM public.cierres_efectivo_orden o WHERE o.id = p_cierre;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el cierre.'; END IF;
  IF v_cierre.turno_id IS NOT NULL THEN
    RAISE EXCEPTION 'Este cierre es del sistema por turnos y ya no se corrige.';
  END IF;
  PERFORM public.cierre_efectivo_tomar_corte(v_cierre.corte_fecha, v_cierre.corte_tipo);

  SELECT * INTO v_prev FROM public.cierres_efectivo_revisiones WHERE id = p_operacion;
  IF FOUND THEN
    IF v_prev.tipo <> 'correccion' OR v_prev.cierre_anterior IS DISTINCT FROM p_cierre
       OR v_prev.creada_por IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'La referencia corresponde a otra corrección.';
    END IF;
    RETURN public.cierre_efectivo_situacion_corte(v_cierre.corte_fecha, v_cierre.corte_tipo);
  END IF;

  IF v_motivo IS NULL OR char_length(v_motivo) NOT BETWEEN 3 AND 300 THEN
    RAISE EXCEPTION 'Escribe el motivo de la corrección, de 3 a 300 caracteres.';
  END IF;
  IF public.cierre_efectivo_corte_revision_abierta(v_cierre.corte_fecha, v_cierre.corte_tipo) IS NOT NULL THEN
    RAISE EXCEPTION 'Este corte ya tiene una corrección en curso.';
  END IF;
  IF NOT v_cierre.ultimo THEN RAISE EXCEPTION 'Solo se corrige el cierre vigente del corte.'; END IF;

  INSERT INTO public.cierres_efectivo_revisiones
    (id, turno_id, reaperturas, tipo, cierre_anterior, motivo_correccion, creada_por,
     corte_fecha, corte_tipo, periodo_desde, periodo_hasta)
  VALUES (p_operacion, NULL, 0, 'correccion', p_cierre, v_motivo, auth.uid(),
    v_cierre.corte_fecha, v_cierre.corte_tipo, v_cierre.periodo_desde, v_cierre.periodo_hasta);

  RETURN public.cierre_efectivo_situacion_corte(v_cierre.corte_fecha, v_cierre.corte_tipo);
END;
$$;

-- Cancela una corrección sin conteo y deja los movimientos como estaban.
CREATE OR REPLACE FUNCTION public.cierre_efectivo_cancelar_correccion(p_fecha date, p_tipo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_rev public.cierres_efectivo_revisiones;
BEGIN
  PERFORM public.cierre_efectivo_tomar_corte(p_fecha, p_tipo);
  SELECT * INTO v_rev FROM public.cierres_efectivo_revisiones
  WHERE id = public.cierre_efectivo_corte_revision_abierta(p_fecha, p_tipo) FOR UPDATE;
  IF v_rev.id IS NULL OR v_rev.tipo <> 'correccion' THEN
    RAISE EXCEPTION 'Solo se cancela una corrección.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cierres_efectivo_conteos c WHERE c.revision_id = v_rev.id) THEN
    RAISE EXCEPTION 'La corrección ya tiene un conteo: confírmala para terminarla.';
  END IF;

  UPDATE public.cierres_efectivo_movimientos
  SET anulado_en = clock_timestamp(), anulado_por = auth.uid()
  WHERE corte_fecha = p_fecha AND corte_tipo = p_tipo AND anulado_en IS NULL AND creado_en >= v_rev.creada_en;
  BEGIN
    UPDATE public.cierres_efectivo_movimientos
    SET anulado_en = NULL, anulado_por = NULL
    WHERE corte_fecha = p_fecha AND corte_tipo = p_tipo
      AND anulado_en >= v_rev.creada_en AND creado_en < v_rev.creada_en;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'Un gasto que quitaste ya se descontó en otro corte. Termina la corrección.';
  END;

  UPDATE public.cierres_efectivo_revisiones SET estado = 'descartada' WHERE id = v_rev.id;
  RETURN public.cierre_efectivo_situacion_corte(p_fecha, p_tipo);
END;
$$;

-- Historial de cierres (cortes y turnos anteriores), 15 por página.
CREATE FUNCTION public.cierre_efectivo_historial(
  p_pagina integer DEFAULT 1, p_desde date DEFAULT NULL, p_hasta date DEFAULT NULL,
  p_tipo text DEFAULT NULL, p_persona uuid DEFAULT NULL, p_solo_finales boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_pagina integer := least(greatest(coalesce(p_pagina, 1), 1), 100000);
  v_total integer;
  v_lista jsonb;
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede ver los cierres de efectivo.';
  END IF;
  IF p_tipo IS NOT NULL AND p_tipo NOT IN ('tarde','dia','turno') THEN
    RAISE EXCEPTION 'Elige un tipo de corte válido.';
  END IF;
  WITH f AS (
    SELECT o.*, row_number() OVER (ORDER BY o.fecha DESC,
      CASE o.corte_tipo WHEN 'dia' THEN 2 WHEN 'tarde' THEN 1 ELSE 0 END DESC,
      o.numero DESC NULLS LAST, o.registrado_en DESC, o.id DESC) AS pos
    FROM public.cierres_efectivo_orden o
    WHERE (p_desde IS NULL OR o.fecha >= p_desde)
      AND (p_hasta IS NULL OR o.fecha <= p_hasta)
      AND (p_tipo IS NULL OR coalesce(o.corte_tipo, 'turno') = p_tipo)
      AND (p_persona IS NULL OR o.registrado_por = p_persona)
      AND (NOT coalesce(p_solo_finales, false) OR o.ultimo)
  )
  SELECT count(*)::integer,
    coalesce(jsonb_agg(jsonb_build_object(
      'id', f.id, 'fecha', f.fecha, 'numero', f.numero, 'turno_nombre', f.turno_nombre,
      'cerrado_por', f.cerrado_por, 'registrado_en', f.registrado_en, 'diferencia', f.diferencia,
      'conteos', f.conteos, 'situacion', f.situacion, 'explicacion', f.explicacion,
      'corte_tipo', f.corte_tipo, 'periodo_desde', f.periodo_desde, 'periodo_hasta', f.periodo_hasta
    ) ORDER BY f.pos) FILTER (WHERE f.pos > (v_pagina - 1) * 15 AND f.pos <= v_pagina * 15), '[]'::jsonb)
  INTO v_total, v_lista
  FROM f;
  RETURN jsonb_build_object('total', v_total, 'por_pagina', 15, 'pagina', v_pagina, 'cierres', v_lista);
END;
$$;

-- Resumen del mes: cierres vigentes por tipo de corte y por persona.
CREATE FUNCTION public.cierre_efectivo_resumen(
  p_mes date DEFAULT NULL, p_tipo text DEFAULT NULL, p_persona uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_mes date := date_trunc('month', coalesce(p_mes, public.cierre_efectivo_corte_hoy()))::date;
  v_vacio jsonb := jsonb_build_object('cierres', 0, 'cuadraron', 0, 'recontados', 0, 'con_diferencia', 0,
    'sobrante', 0, 'faltante', 0, 'neta', 0);
  v_salida jsonb;
BEGIN
  IF NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo administración puede ver el resumen de cierres.';
  END IF;
  IF p_tipo IS NOT NULL AND p_tipo NOT IN ('tarde','dia','turno') THEN
    RAISE EXCEPTION 'Elige un tipo de corte válido.';
  END IF;
  WITH mes AS (
    SELECT o.id, o.registrado_por, o.cerrado_por, o.diferencia,
      coalesce(o.corte_tipo, 'turno') AS tipo_corte,
      (o.conteos > 1 OR o.tipo = 'correccion') AS recontado
    FROM public.cierres_efectivo_orden o
    WHERE o.ultimo AND o.fecha >= v_mes AND o.fecha < (v_mes + interval '1 month')::date
  ), filtrado AS (
    SELECT * FROM mes
    WHERE (p_tipo IS NULL OR tipo_corte = p_tipo) AND (p_persona IS NULL OR registrado_por = p_persona)
  ), grupos AS (
    SELECT grouping(tipo_corte, registrado_por) AS g, tipo_corte, registrado_por, max(cerrado_por) AS nombre,
      jsonb_build_object(
        'cierres', count(*),
        'cuadraron', count(*) FILTER (WHERE diferencia = 0),
        'recontados', count(*) FILTER (WHERE recontado),
        'con_diferencia', count(*) FILTER (WHERE diferencia <> 0),
        'sobrante', coalesce(sum(diferencia) FILTER (WHERE diferencia > 0), 0)::numeric(12,2),
        'faltante', coalesce(-sum(diferencia) FILTER (WHERE diferencia < 0), 0)::numeric(12,2),
        'neta', coalesce(sum(diferencia), 0)::numeric(12,2)) AS totales
    FROM filtrado
    GROUP BY GROUPING SETS ((tipo_corte), (registrado_por), ())
  )
  SELECT jsonb_build_object(
    'mes', v_mes,
    'totales', coalesce((SELECT gr.totales FROM grupos gr WHERE gr.g = 3), v_vacio),
    'por_tipo', coalesce((SELECT jsonb_agg(jsonb_build_object('tipo', gr.tipo_corte,
        'nombre', coalesce(public.cierre_efectivo_corte_nombre(gr.tipo_corte), 'Turnos (sistema anterior)'),
        'totales', gr.totales)
      ORDER BY CASE gr.tipo_corte WHEN 'tarde' THEN 1 WHEN 'dia' THEN 2 ELSE 3 END)
      FROM grupos gr WHERE gr.g = 1), '[]'::jsonb),
    'por_persona', coalesce((SELECT jsonb_agg(jsonb_build_object('persona', gr.registrado_por,
        'nombre', gr.nombre, 'totales', gr.totales) ORDER BY gr.nombre NULLS LAST)
      FROM grupos gr WHERE gr.g = 2), '[]'::jsonb),
    'tipos', (SELECT jsonb_agg(jsonb_build_object('valor', t.valor, 'nombre', t.nombre) ORDER BY t.n)
      FROM (VALUES ('tarde', 'Corte 15:00', 1), ('dia', 'Cierre del día', 2),
                   ('turno', 'Turnos (sistema anterior)', 3)) t(valor, nombre, n)
      WHERE t.n < 3 OR EXISTS (SELECT 1 FROM mes WHERE mes.tipo_corte = 'turno')),
    'personas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.registrado_por, 'nombre', x.nombre)
        ORDER BY x.nombre NULLS LAST)
      FROM (SELECT mes.registrado_por, max(mes.cerrado_por) AS nombre FROM mes GROUP BY mes.registrado_por) x),
      '[]'::jsonb))
  INTO v_salida;
  RETURN v_salida;
END;
$$;

-- 6. Datos: lo anotado en turnos desde el 23/12 que no tienen cierre pasa al primer corte.
-- Los turnos del 23/12 dejan de estar pendientes; sus revisiones y conteos se conservan.
UPDATE public.cierres_efectivo_movimientos m
SET corte_fecha = public.cierre_efectivo_fecha_inicio(), corte_tipo = 'tarde'
FROM public.turnos t
WHERE t.id = m.turno_id AND m.corte_fecha IS NULL AND m.anulado_en IS NULL
  AND t.fecha >= public.cierre_efectivo_fecha_inicio()
  AND NOT EXISTS (SELECT 1 FROM public.cierres_efectivo c WHERE c.turno_id = m.turno_id);

-- 7. Permisos por rol -------------------------------------------------------------------
-- Auxiliares: solo se usan dentro de las funciones públicas.
REVOKE ALL ON FUNCTION
  public.cierre_efectivo_corte_nombre(text),
  public.cierre_efectivo_corte_orden(date, text),
  public.cierre_efectivo_corte_inicio(),
  public.cierre_efectivo_corte_hoy(),
  public.cierre_efectivo_corte_ultimo(),
  public.cierre_efectivo_corte_siguiente(),
  public.cierre_efectivo_corte_desde(),
  public.cierre_efectivo_corte_revision_abierta(date, text),
  public.cierre_efectivo_lista_movimientos_corte(date, text),
  public.cierre_efectivo_calculo_corte(uuid),
  public.cierre_efectivo_huella_corte(uuid, uuid),
  public.cierre_efectivo_tomar_corte(date, text),
  public.cierre_efectivo_corte_bloqueo(date, text, text),
  public.cierre_efectivo_situacion_corte(date, text),
  public.cierre_efectivo_ficha(uuid)
FROM PUBLIC, anon, authenticated;

-- Públicas: solo usuarios con sesión; dentro exigen administración.
REVOKE ALL ON FUNCTION
  public.cierre_efectivo_pendientes(),
  public.cierre_efectivo_estado(date, text),
  public.cierre_efectivo_anotar(uuid, date, text, text, numeric, text, uuid),
  public.cierre_efectivo_quitar(date, text, uuid),
  public.cierre_efectivo_contar(uuid, date, text, numeric, jsonb, numeric, text),
  public.cierre_efectivo_confirmar(uuid, date, text, text, text),
  public.cierre_efectivo_corregir(uuid, uuid, text),
  public.cierre_efectivo_cancelar_correccion(date, text),
  public.cierre_efectivo_historial(integer, date, date, text, uuid, boolean),
  public.cierre_efectivo_detalle(uuid),
  public.cierre_efectivo_resumen(date, text, uuid)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.cierre_efectivo_pendientes(),
  public.cierre_efectivo_estado(date, text),
  public.cierre_efectivo_anotar(uuid, date, text, text, numeric, text, uuid),
  public.cierre_efectivo_quitar(date, text, uuid),
  public.cierre_efectivo_contar(uuid, date, text, numeric, jsonb, numeric, text),
  public.cierre_efectivo_confirmar(uuid, date, text, text, text),
  public.cierre_efectivo_corregir(uuid, uuid, text),
  public.cierre_efectivo_cancelar_correccion(date, text),
  public.cierre_efectivo_historial(integer, date, date, text, uuid, boolean),
  public.cierre_efectivo_detalle(uuid),
  public.cierre_efectivo_resumen(date, text, uuid)
TO authenticated;

-- Firmas por turno: quedan sin uso desde la web.
REVOKE EXECUTE ON FUNCTION
  public.cierre_efectivo_estado(bigint),
  public.cierre_efectivo_anotar(uuid, bigint, text, numeric, text, uuid),
  public.cierre_efectivo_quitar(bigint, uuid),
  public.cierre_efectivo_contar(uuid, bigint, numeric, jsonb, numeric, text),
  public.cierre_efectivo_confirmar(uuid, bigint, text, text),
  public.cierre_efectivo_cancelar_correccion(bigint)
FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
