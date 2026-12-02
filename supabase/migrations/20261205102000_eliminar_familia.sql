BEGIN;

CREATE OR REPLACE FUNCTION public.eliminar_familia_cliente(
  p_id uuid, p_responsable text, p_telefono text, p_integrantes text[]
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  titular uuid := auth.uid();
  familia public.familias_clientes;
BEGIN
  IF titular IS NULL OR NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo Administración puede eliminar familias.';
  END IF;

  -- Usa el mismo bloqueo que la inscripción y la edición de familias.
  PERFORM 1 FROM public.zona_fitness_datos WHERE user_id = titular FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  SELECT * INTO familia FROM public.familias_clientes WHERE id = p_id AND directorio = titular;
  IF NOT FOUND THEN RETURN; END IF;
  IF familia.responsable IS DISTINCT FROM p_responsable
    OR familia.telefono IS DISTINCT FROM p_telefono
    OR familia.integrantes IS DISTINCT FROM p_integrantes THEN
    RAISE EXCEPTION 'La familia cambió. Cierra el aviso y revisa sus integrantes antes de eliminarla.';
  END IF;

  DELETE FROM public.familias_clientes WHERE id = p_id AND directorio = titular;
END;
$$;

REVOKE ALL ON FUNCTION public.eliminar_familia_cliente(uuid,text,text,text[]) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.eliminar_familia_cliente(uuid,text,text,text[]) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
