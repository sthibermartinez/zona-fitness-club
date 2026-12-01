BEGIN;

CREATE OR REPLACE FUNCTION public.cobrar_visita_cliente_vencido(
  p_operacion uuid, p_turno_id bigint, p_cliente_id text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  operador uuid := auth.uid();
  hoy date := (now() AT TIME ZONE 'America/Guatemala')::date;
  ficha jsonb;
  vencimiento date;
  clave text := 'visita-membresia/' || p_operacion::text;
  anterior public.asistencias%rowtype;
  lineas jsonb := '[{"nombre":"Visita · membresía vencida","cantidad":1,"precio_unitario":15}]';
  comprador jsonb := jsonb_build_object('cliente_id',p_cliente_id);
  detalle text := 'Visita con membresía vencida';
  resultado jsonb;
BEGIN
  IF NOT coalesce(public.es_empleado_activo(),false) THEN
    RAISE EXCEPTION 'Solo un instructor activo puede registrar este cobro.';
  END IF;
  IF p_operacion IS NULL OR p_turno_id IS NULL OR nullif(btrim(p_cliente_id),'') IS NULL THEN
    RAISE EXCEPTION 'Selecciona un cliente y un turno abierto.';
  END IF;

  -- La referencia se comparte con caja para que un reintento recupere el mismo cobro.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_operacion::text,0));
  SELECT a.* INTO anterior FROM public.asistencias a WHERE a.clave_operacion = clave;
  IF FOUND THEN
    IF anterior.instructor_id IS DISTINCT FROM operador OR anterior.turno_id IS DISTINCT FROM p_turno_id
        OR anterior.cliente_id IS DISTINCT FROM p_cliente_id THEN
      RAISE EXCEPTION 'La referencia corresponde a otro cobro.';
    END IF;
    PERFORM 1 FROM public.ventas v WHERE v.id = p_operacion AND v.cliente_id = p_cliente_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'El cobro asociado ya no está disponible. Consulta a Administración.'; END IF;
    RETURN public.cobrar_cuenta(p_operacion,p_turno_id,'Efectivo',lineas,comprador,detalle);
  END IF;
  IF EXISTS (SELECT 1 FROM public.ventas WHERE id = p_operacion) THEN
    RAISE EXCEPTION 'La referencia corresponde a otro cobro.';
  END IF;

  WITH directorio AS (
    SELECT z.clientes FROM public.zona_fitness_datos z JOIN public.perfiles p ON p.id = z.user_id
    WHERE p.rol = 'admin' ORDER BY p.creado_en,p.id LIMIT 1 FOR SHARE OF z
  )
  SELECT c.value INTO ficha FROM directorio
    CROSS JOIN LATERAL jsonb_array_elements(directorio.clientes) c
    WHERE c.value->>'id' = p_cliente_id;
  IF NOT FOUND OR ficha->>'archivado' = 'true' OR NOT coalesce((ficha->>'activo')::boolean,true) THEN
    RAISE EXCEPTION 'Esta ficha requiere revisión de Administración.';
  END IF;

  vencimiento := public.vencimiento_para_asistencia(ficha,hoy);
  IF vencimiento IS NULL OR vencimiento >= hoy THEN
    RAISE EXCEPTION 'La membresía no está vencida. Actualiza la búsqueda.';
  END IF;

  -- Serializa cobros de distintas cuentas dentro del mismo turno.
  PERFORM 1 FROM public.turnos WHERE id = p_turno_id AND estado = 'abierto' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Selecciona un turno abierto.'; END IF;
  IF EXISTS (SELECT 1 FROM public.asistencias WHERE turno_id = p_turno_id AND cliente_id = p_cliente_id) THEN
    RAISE EXCEPTION 'Este cliente ya registró una asistencia en el turno.';
  END IF;

  resultado := public.cobrar_cuenta(p_operacion,p_turno_id,'Efectivo',lineas,comprador,detalle);
  INSERT INTO public.asistencias (cliente_id,cliente_nombre,turno_id,instructor_id,fecha,tipo,clave_operacion,nota)
  VALUES (p_cliente_id,ficha->>'nombre',p_turno_id,operador,hoy,'visita',clave,detalle);
  RETURN resultado;
END;
$$;

REVOKE ALL ON FUNCTION public.cobrar_visita_cliente_vencido(uuid,bigint,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.cobrar_visita_cliente_vencido(uuid,bigint,text) TO authenticated;

COMMIT;
SELECT 'Cobro de visita para membresías vencidas habilitado' AS resultado;
