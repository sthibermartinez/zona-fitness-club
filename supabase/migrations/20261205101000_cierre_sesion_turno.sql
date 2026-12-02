BEGIN;

CREATE OR REPLACE FUNCTION public.turno_actual_instructor(p_turno_sesion bigint DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  turno jsonb;
  fin timestamptz;
BEGIN
  IF NOT coalesce(public.es_empleado_activo(), false) THEN RAISE EXCEPTION 'Sin autorización.'; END IF;
  IF p_turno_sesion IS NOT NULL THEN
    SELECT (t.fecha + h.hora_fin) AT TIME ZONE 'America/Guatemala' INTO fin
      FROM public.turnos t
      CROSS JOIN LATERAL public.horario_turnos_para_fecha(t.fecha) h
      WHERE t.id = p_turno_sesion AND t.numero = h.numero;
    -- La consulta de una sesión vencida no abre ni se incorpora al turno siguiente.
    IF fin IS NULL OR now() >= fin THEN
      RETURN jsonb_build_object('sesion_terminada', true);
    END IF;
  END IF;

  turno := public.turno_actual();
  IF turno->>'turno_id' IS NULL THEN RETURN turno; END IF;
  RETURN turno || jsonb_build_object('fin_sesion',
    (((now() AT TIME ZONE 'America/Guatemala')::date + (turno->>'hora_fin')::time)
      AT TIME ZONE 'America/Guatemala'));
END;
$$;

REVOKE ALL ON FUNCTION public.turno_actual_instructor(bigint) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.turno_actual_instructor(bigint) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
