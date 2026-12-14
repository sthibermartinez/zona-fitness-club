-- El trabajador de WhatsApp necesita saber si el pedido es envío o retiro
-- para usar la plantilla con botón de rastreo solo en envíos de Cargo Expreso.
-- Requiere 20261213190000_felynx_pedidos_guias.sql.
BEGIN;

-- Cambiar las columnas devueltas obliga a recrear la función.
DROP FUNCTION public.felynx_tomar_guia_whatsapp(text);

CREATE FUNCTION public.felynx_tomar_guia_whatsapp(p_destino_prueba text DEFAULT NULL)
RETURNS TABLE (id uuid, numero_pedido text, guia text, destinatario text, envio text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- Ante una caída tras contactar al proveedor, no se reenvía sin verificar el resultado.
  UPDATE public.felynx_whatsapp_guias SET estado = 'incierto', resultado = 'Proceso interrumpido'
  WHERE estado = 'procesando' AND tomado_en < now() - interval '10 minutes';
  UPDATE public.felynx_whatsapp_guias q
  SET estado = 'omitido', resultado = 'El pedido se canceló o cambió la guía'
  FROM public.felynx_pedidos p WHERE p.id = q.pedido_id AND q.estado = 'pendiente'
    AND (p.estado = 'Cancelado' OR NOT p.whatsapp_consentido
      OR upper(btrim(p.guia)) IS DISTINCT FROM q.guia_clave OR p.telefono !~ '^[0-9]{8}$');
  RETURN QUERY
    WITH siguiente AS (
      SELECT q.id, p.numero, '502' || p.telefono AS telefono, p.envio AS tipo_envio
      FROM public.felynx_whatsapp_guias q JOIN public.felynx_pedidos p ON p.id = q.pedido_id
      WHERE q.estado = 'pendiente' AND p.estado <> 'Cancelado' AND p.whatsapp_consentido
        AND q.guia_clave = upper(btrim(p.guia)) AND p.telefono ~ '^[0-9]{8}$'
        AND (p_destino_prueba IS NULL OR '502' || p.telefono = p_destino_prueba)
      ORDER BY q.creado_en, q.id LIMIT 1 FOR UPDATE OF q SKIP LOCKED
    )
    UPDATE public.felynx_whatsapp_guias q SET estado = 'procesando', tomado_en = now()
    FROM siguiente s WHERE q.id = s.id
    RETURNING q.id, s.numero, q.guia, s.telefono, s.tipo_envio;
END $$;

REVOKE ALL ON FUNCTION public.felynx_tomar_guia_whatsapp(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.felynx_tomar_guia_whatsapp(text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
