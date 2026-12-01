BEGIN;
ALTER TABLE public.mediciones_corporales ADD COLUMN IF NOT EXISTS eliminada_en timestamptz;

CREATE OR REPLACE FUNCTION public.administrar_medicion(
  p_id uuid,p_accion text,p_fecha_anterior date,p_datos_anteriores jsonb,
  p_fecha date DEFAULT NULL,p_datos jsonb DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE ficha public.mediciones_corporales%rowtype;
BEGIN
  IF NOT coalesce(public.es_admin(),false) THEN RAISE EXCEPTION 'Solo Administración puede editar o eliminar mediciones.'; END IF;
  SELECT * INTO ficha FROM public.mediciones_corporales WHERE id=p_id AND eliminada_en IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'La medición ya no está disponible.'; END IF;
  IF ficha.fecha IS DISTINCT FROM p_fecha_anterior OR ficha.datos IS DISTINCT FROM p_datos_anteriores THEN
    RAISE EXCEPTION 'La medición cambió en otra sesión. Vuelve a abrir la carpeta.';
  END IF;
  IF p_accion = 'editar' THEN
    IF p_fecha IS NULL OR p_fecha > (now() AT TIME ZONE 'America/Guatemala')::date OR
       jsonb_typeof(p_datos) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'Revisa la fecha y los datos de la medición.'; END IF;
    UPDATE public.mediciones_corporales SET fecha=p_fecha,datos=p_datos WHERE id=p_id RETURNING * INTO ficha;
  ELSIF p_accion = 'eliminar' THEN
    UPDATE public.mediciones_corporales SET eliminada_en=now() WHERE id=p_id;
  ELSE
    RAISE EXCEPTION 'Acción no reconocida.';
  END IF;
  RETURN jsonb_build_object('id',ficha.id,'fecha',ficha.fecha,'datos',ficha.datos);
END;
$$;
REVOKE ALL ON FUNCTION public.administrar_medicion(uuid,text,date,jsonb,date,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.administrar_medicion(uuid,text,date,jsonb,date,jsonb) TO authenticated;
COMMIT;
