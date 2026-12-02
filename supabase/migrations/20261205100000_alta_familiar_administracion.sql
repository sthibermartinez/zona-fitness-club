BEGIN;

CREATE OR REPLACE FUNCTION public.inscribir_familiar_administracion(p_familia uuid, p_cliente jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  titular uuid := auth.uid();
  clientes_actuales jsonb;
  familia public.familias_clientes;
  cliente jsonb;
  registro jsonb;
  id_cliente text := p_cliente->>'id';
  folio bigint;
BEGIN
  IF titular IS NULL OR NOT coalesce(public.es_admin(), false) THEN
    RAISE EXCEPTION 'Solo Administración puede inscribir desde este formulario.';
  END IF;
  IF NOT coalesce(id_cliente ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$', false)
    OR char_length(btrim(coalesce(p_cliente->>'nombre', ''))) < 2
    OR jsonb_typeof(p_cliente->'historialMembresias') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Revisa la ficha del nuevo cliente.';
  END IF;
  registro := p_cliente->'historialMembresias'->0;
  IF jsonb_array_length(p_cliente->'historialMembresias') <> 1
    OR registro->>'modalidad' IS DISTINCT FROM 'Inscripción inicial'
    OR coalesce(registro->>'numeroRecibo', '') !~ '^[1-9][0-9]{0,14}$'
    OR registro ? 'ventaId' THEN
    RAISE EXCEPTION 'Revisa los datos del recibo de inscripción.';
  END IF;

  -- La inscripción y el vínculo se guardan bajo el mismo bloqueo que usa recepción.
  SELECT coalesce(clientes, '[]'::jsonb) INTO clientes_actuales
    FROM public.zona_fitness_datos WHERE user_id = titular FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró tu directorio de clientes.'; END IF;

  SELECT * INTO familia FROM public.familias_clientes
    WHERE id = p_familia AND directorio = titular;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró esa familia. Selecciona una de tu directorio.'; END IF;

  SELECT c INTO cliente FROM jsonb_array_elements(clientes_actuales) c WHERE c->>'id' = id_cliente;
  IF FOUND THEN
    IF id_cliente = ANY(familia.integrantes) AND cliente->>'altaFamiliarAdmin' = 'true'
      AND cliente->>'nombre' = p_cliente->>'nombre' AND cliente->>'archivado' IS DISTINCT FROM 'true' THEN
      RETURN jsonb_build_object('cliente', cliente, 'familia', to_jsonb(familia));
    END IF;
    RAISE EXCEPTION 'Esta inscripción ya se registró. Busca la ficha en el directorio.';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(clientes_actuales) c
    WHERE c->>'id' = ANY(familia.integrantes) AND c->>'archivado' IS DISTINCT FROM 'true'
      AND lower(btrim(c->>'nombre')) = lower(btrim(p_cliente->>'nombre'))
  ) THEN RAISE EXCEPTION 'Ya hay un integrante con ese nombre. Busca su ficha en el directorio.'; END IF;

  SELECT greatest(coalesce(max((r->>'numeroRecibo')::bigint), 0) + 1, (registro->>'numeroRecibo')::bigint)
    INTO folio FROM jsonb_array_elements(clientes_actuales) c
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(c->'historialMembresias', '[]'::jsonb)) r
    WHERE r->>'numeroRecibo' ~ '^[0-9]{1,15}$';
  registro := registro || jsonb_build_object('numeroRecibo', folio, 'clienteId', id_cliente);
  cliente := p_cliente || jsonb_build_object('telefono', '', 'activo', true, 'archivado', false, 'eliminado', false,
    'altaFamiliarAdmin', true, 'historialMembresias', jsonb_build_array(registro));

  UPDATE public.zona_fitness_datos
    SET clientes = clientes_actuales || jsonb_build_array(cliente), updated_at = now()
    WHERE user_id = titular;
  UPDATE public.familias_clientes
    SET integrantes = array_append(integrantes, id_cliente) WHERE id = p_familia RETURNING * INTO familia;
  RETURN jsonb_build_object('cliente', cliente, 'familia', to_jsonb(familia));
END;
$$;

-- Una pestaña abierta antes del alta puede guardar una copia que todavía no la incluye.
CREATE OR REPLACE FUNCTION public.conservar_altas_familiares_admin()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
BEGIN
  IF NEW.clientes IS NOT DISTINCT FROM OLD.clientes OR jsonb_typeof(NEW.clientes) IS DISTINCT FROM 'array' THEN
    RETURN NEW;
  END IF;
  NEW.clientes := NEW.clientes || coalesce((
    SELECT jsonb_agg(c)
    FROM jsonb_array_elements(OLD.clientes) c
    WHERE c->>'altaFamiliarAdmin' = 'true' AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(NEW.clientes) ingresado WHERE ingresado->>'id' = c->>'id'
    )
  ), '[]'::jsonb);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS conservar_altas_familiares_admin ON public.zona_fitness_datos;
CREATE TRIGGER conservar_altas_familiares_admin BEFORE UPDATE OF clientes ON public.zona_fitness_datos
FOR EACH ROW EXECUTE FUNCTION public.conservar_altas_familiares_admin();

REVOKE ALL ON FUNCTION public.inscribir_familiar_administracion(uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.inscribir_familiar_administracion(uuid,jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
