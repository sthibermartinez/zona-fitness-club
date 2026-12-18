-- Control financiero: personal y sueldos, gastos fijos, pagos y auditoría.
-- Solo administradores pueden leer o escribir (RLS con public.es_admin()).
-- El panel de instructores no tiene acceso a estas tablas.
-- Migración aditiva e idempotente: no borra ni cambia datos existentes.
BEGIN;

-- 1. Personal --------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finanzas_personal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  perfil_id uuid UNIQUE REFERENCES public.perfiles(id) ON DELETE SET NULL,
  nombre text NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 2 AND 120),
  activo boolean NOT NULL DEFAULT true,
  nota text CHECK (nota IS NULL OR char_length(nota) <= 300),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS finanzas_personal_nombre_unico ON public.finanzas_personal (lower(btrim(nombre)));

-- 2. Sueldos: cada cambio es una fila nueva con su fecha de vigencia (historial) ------
CREATE TABLE IF NOT EXISTS public.finanzas_sueldos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_id uuid NOT NULL REFERENCES public.finanzas_personal(id) ON DELETE RESTRICT,
  tipo_pago text NOT NULL CHECK (tipo_pago IN ('mensual','diario')),
  monto numeric(12,2) NOT NULL CHECK (monto >= 0),
  dias_semana smallint[] NOT NULL DEFAULT '{1,2,3,4,5,6}'
    CHECK (dias_semana <@ '{1,2,3,4,5,6,7}'::smallint[] AND cardinality(dias_semana) BETWEEN 1 AND 7),
  activo boolean NOT NULL DEFAULT true,
  vigente_desde date NOT NULL,
  por_confirmar boolean NOT NULL DEFAULT false,
  nota text CHECK (nota IS NULL OR char_length(nota) <= 300),
  creado_en timestamptz NOT NULL DEFAULT now(),
  creado_por uuid DEFAULT auth.uid()
);
CREATE INDEX IF NOT EXISTS finanzas_sueldos_vigencia ON public.finanzas_sueldos (personal_id, vigente_desde, creado_en);

-- 3. Días de pago diario con monto distinto (0 = no trabajó) -------------------------
CREATE TABLE IF NOT EXISTS public.finanzas_dias_excepcion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  personal_id uuid NOT NULL REFERENCES public.finanzas_personal(id) ON DELETE CASCADE,
  fecha date NOT NULL,
  monto numeric(12,2) NOT NULL CHECK (monto >= 0),
  nota text CHECK (nota IS NULL OR char_length(nota) <= 300),
  creado_en timestamptz NOT NULL DEFAULT now(),
  UNIQUE (personal_id, fecha)
);

-- 4. Gastos fijos y créditos --------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finanzas_gastos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL CHECK (char_length(btrim(nombre)) BETWEEN 2 AND 80),
  categoria text NOT NULL DEFAULT 'fijo' CHECK (categoria IN ('fijo','credito')),
  frecuencia text NOT NULL DEFAULT 'mensual'
    CHECK (frecuencia IN ('semanal','quincenal','mensual','bimestral','trimestral','semestral','anual')),
  monto numeric(12,2) NOT NULL CHECK (monto >= 0),
  dia_vencimiento smallint CHECK (dia_vencimiento BETWEEN 1 AND 31),
  inicio date NOT NULL DEFAULT date_trunc('month', (now() AT TIME ZONE 'America/Guatemala'))::date,
  activo boolean NOT NULL DEFAULT true,
  inactivo_desde date,
  nota text CHECK (nota IS NULL OR char_length(nota) <= 300),
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS finanzas_gastos_nombre_unico ON public.finanzas_gastos (lower(btrim(nombre)));

-- 5. Pagos realizados (sueldos, gastos fijos y otros egresos) ----------------------------
-- El id lo genera la app para que un reintento no duplique el pago.
CREATE TABLE IF NOT EXISTS public.finanzas_pagos (
  id uuid PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN ('sueldo','gasto','otro')),
  personal_id uuid REFERENCES public.finanzas_personal(id) ON DELETE RESTRICT,
  gasto_id uuid REFERENCES public.finanzas_gastos(id) ON DELETE RESTRICT,
  periodo date,
  fecha_pago date NOT NULL,
  monto numeric(12,2) NOT NULL CHECK (monto > 0),
  capital numeric(12,2) CHECK (capital >= 0),
  intereses numeric(12,2) CHECK (intereses >= 0),
  comisiones numeric(12,2) CHECK (comisiones >= 0),
  metodo text NOT NULL DEFAULT 'Efectivo' CHECK (metodo IN ('Efectivo','Transferencia','Tarjeta','Depósito','Cheque','Otro')),
  origen text NOT NULL DEFAULT 'fuera_caja' CHECK (origen IN ('caja','banco','fuera_caja')),
  concepto text NOT NULL CHECK (char_length(btrim(concepto)) BETWEEN 2 AND 120),
  nota text CHECK (nota IS NULL OR char_length(nota) <= 300),
  anulado_en timestamptz,
  anulado_motivo text CHECK (anulado_motivo IS NULL OR char_length(anulado_motivo) <= 300),
  creado_en timestamptz NOT NULL DEFAULT now(),
  creado_por uuid DEFAULT auth.uid(),
  CONSTRAINT finanzas_pagos_sueldo CHECK (tipo <> 'sueldo' OR (personal_id IS NOT NULL AND gasto_id IS NULL AND periodo IS NOT NULL)),
  CONSTRAINT finanzas_pagos_gasto CHECK (tipo <> 'gasto' OR (gasto_id IS NOT NULL AND personal_id IS NULL AND periodo IS NOT NULL)),
  CONSTRAINT finanzas_pagos_otro CHECK (tipo <> 'otro' OR (gasto_id IS NULL AND personal_id IS NULL)),
  CONSTRAINT finanzas_pagos_desglose CHECK (
    capital IS NULL AND intereses IS NULL AND comisiones IS NULL
    OR coalesce(capital,0) + coalesce(intereses,0) + coalesce(comisiones,0) = monto)
);
-- Un vencimiento de gasto solo se puede pagar una vez (salvo que el pago se anule).
CREATE UNIQUE INDEX IF NOT EXISTS finanzas_pagos_gasto_periodo_unico
  ON public.finanzas_pagos (gasto_id, periodo) WHERE tipo = 'gasto' AND anulado_en IS NULL;
CREATE INDEX IF NOT EXISTS finanzas_pagos_fecha ON public.finanzas_pagos (fecha_pago);

-- Un pago registrado no se edita: solo se puede anular (queda en el historial).
CREATE OR REPLACE FUNCTION public.finanzas_pagos_solo_anular()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF OLD.anulado_en IS NOT NULL THEN
    RAISE EXCEPTION 'Este pago ya está anulado.';
  END IF;
  IF NEW.anulado_en IS NULL
     OR (to_jsonb(NEW) - ARRAY['anulado_en','anulado_motivo']) IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['anulado_en','anulado_motivo']) THEN
    RAISE EXCEPTION 'Un pago registrado no se puede modificar. Anúlalo y registra uno nuevo.';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS finanzas_pagos_solo_anular ON public.finanzas_pagos;
CREATE TRIGGER finanzas_pagos_solo_anular BEFORE UPDATE ON public.finanzas_pagos
  FOR EACH ROW EXECUTE FUNCTION public.finanzas_pagos_solo_anular();

-- 6. Historial de cambios (auditoría) -----------------------------------------------
CREATE TABLE IF NOT EXISTS public.finanzas_historial (
  id bigserial PRIMARY KEY,
  tabla text NOT NULL,
  registro_id uuid NOT NULL,
  accion text NOT NULL,
  antes jsonb,
  despues jsonb,
  usuario uuid DEFAULT auth.uid(),
  en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finanzas_historial_registro ON public.finanzas_historial (registro_id, en);

CREATE OR REPLACE FUNCTION public.finanzas_auditar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND TG_TABLE_NAME IN ('finanzas_personal','finanzas_gastos') THEN
    NEW.actualizado_en := now();
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'actualizado_en') = (to_jsonb(OLD) - 'actualizado_en') THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.finanzas_historial (tabla, registro_id, accion, antes, despues)
  VALUES (TG_TABLE_NAME, coalesce(NEW.id, OLD.id), lower(TG_OP),
    CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) END);
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;
REVOKE ALL ON FUNCTION public.finanzas_auditar() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['finanzas_personal','finanzas_sueldos','finanzas_dias_excepcion','finanzas_gastos','finanzas_pagos'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS finanzas_auditar ON public.%I', t);
    EXECUTE format('CREATE TRIGGER finanzas_auditar BEFORE INSERT OR UPDATE OR DELETE ON public.%I
      FOR EACH ROW EXECUTE FUNCTION public.finanzas_auditar()', t);
  END LOOP;
END $$;

-- 7. Seguridad: solo administradores ---------------------------------------------------
ALTER TABLE public.finanzas_personal ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finanzas_sueldos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finanzas_dias_excepcion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finanzas_gastos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finanzas_pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finanzas_historial ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.finanzas_personal, public.finanzas_sueldos, public.finanzas_dias_excepcion,
  public.finanzas_gastos, public.finanzas_pagos, public.finanzas_historial FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.finanzas_historial_id_seq FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE ON public.finanzas_personal TO authenticated;
GRANT SELECT, INSERT ON public.finanzas_sueldos TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.finanzas_dias_excepcion TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.finanzas_gastos TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.finanzas_pagos TO authenticated;
GRANT SELECT ON public.finanzas_historial TO authenticated;

DROP POLICY IF EXISTS finanzas_admin ON public.finanzas_personal;
CREATE POLICY finanzas_admin ON public.finanzas_personal FOR ALL TO authenticated
  USING (coalesce(public.es_admin(), false)) WITH CHECK (coalesce(public.es_admin(), false));
DROP POLICY IF EXISTS finanzas_admin ON public.finanzas_sueldos;
CREATE POLICY finanzas_admin ON public.finanzas_sueldos FOR ALL TO authenticated
  USING (coalesce(public.es_admin(), false)) WITH CHECK (coalesce(public.es_admin(), false));
DROP POLICY IF EXISTS finanzas_admin ON public.finanzas_dias_excepcion;
CREATE POLICY finanzas_admin ON public.finanzas_dias_excepcion FOR ALL TO authenticated
  USING (coalesce(public.es_admin(), false)) WITH CHECK (coalesce(public.es_admin(), false));
DROP POLICY IF EXISTS finanzas_admin ON public.finanzas_gastos;
CREATE POLICY finanzas_admin ON public.finanzas_gastos FOR ALL TO authenticated
  USING (coalesce(public.es_admin(), false)) WITH CHECK (coalesce(public.es_admin(), false));
DROP POLICY IF EXISTS finanzas_admin ON public.finanzas_pagos;
CREATE POLICY finanzas_admin ON public.finanzas_pagos FOR ALL TO authenticated
  USING (coalesce(public.es_admin(), false)) WITH CHECK (coalesce(public.es_admin(), false));
DROP POLICY IF EXISTS finanzas_admin ON public.finanzas_historial;
CREATE POLICY finanzas_admin ON public.finanzas_historial FOR SELECT TO authenticated
  USING (coalesce(public.es_admin(), false));

-- 8. Valores iniciales (solo si todavía no existen) ----------------------------------
-- Se relaciona cada persona con su cuenta de instructor cuando hay exactamente una
-- coincidencia por nombre; si no, queda sin relacionar y se vincula desde el panel.
DO $$
DECLARE
  inicio date := '2026-12-01';
  fila record;
  perfil uuid;
  persona uuid;
BEGIN
  FOR fila IN SELECT * FROM (VALUES
    ('Yeni (Jenny)', ARRAY['yeni%','jenny%'], 'mensual', 3000::numeric, false, NULL::text),
    ('Javier', ARRAY['javier%'], 'mensual', 2000, false, NULL),
    ('Osman', ARRAY['osman%'], 'mensual', 1500, true, 'Monto leído de la nota: confirmar antes de darlo por definitivo.'),
    ('Sthiber', ARRAY['sthiber%'], 'diario', 40, false, 'Pago diario de lunes a sábado.')
  ) AS v(nombre, patrones, tipo, monto, confirmar, nota)
  LOOP
    IF EXISTS (SELECT 1 FROM public.finanzas_personal WHERE lower(btrim(nombre)) = lower(fila.nombre)) THEN
      CONTINUE;
    END IF;
    SELECT CASE WHEN count(*) = 1 THEN min(p.id::text)::uuid END INTO perfil
      FROM public.perfiles p
      WHERE EXISTS (SELECT 1 FROM unnest(fila.patrones) patron WHERE lower(coalesce(p.nombre_completo,'')) LIKE patron)
        AND NOT EXISTS (SELECT 1 FROM public.finanzas_personal f WHERE f.perfil_id = p.id);
    INSERT INTO public.finanzas_personal (perfil_id, nombre) VALUES (perfil, fila.nombre) RETURNING id INTO persona;
    INSERT INTO public.finanzas_sueldos (personal_id, tipo_pago, monto, vigente_desde, por_confirmar, nota)
      VALUES (persona, fila.tipo, fila.monto, inicio, fila.confirmar, fila.nota);
  END LOOP;

  INSERT INTO public.finanzas_gastos (nombre, categoria, frecuencia, monto, inicio, nota)
  SELECT v.nombre, v.categoria, 'mensual', v.monto, inicio, 'Valor inicial anotado; revisa el día de vencimiento.'
  FROM (VALUES ('Luz','fijo',800::numeric), ('Internet','fijo',150), ('Renta','fijo',8000), ('Crédito','credito',7500))
    AS v(nombre, categoria, monto)
  WHERE NOT EXISTS (SELECT 1 FROM public.finanzas_gastos g WHERE lower(btrim(g.nombre)) = lower(v.nombre));
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
