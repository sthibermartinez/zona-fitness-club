-- Acceso de instructores por nombre de usuario. Es independiente de la caja.
BEGIN;

ALTER TABLE public.perfiles
  ADD COLUMN IF NOT EXISTS usuario text,
  ALTER COLUMN correo DROP NOT NULL,
  ALTER COLUMN telefono DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS perfiles_usuario_unico
  ON public.perfiles (lower(usuario)) WHERE usuario IS NOT NULL;

-- Supabase Auth escribe la identidad y el perfil en la misma transacción.
-- La marca de alta proviene de app_metadata, que solo puede establecer el servidor.
CREATE OR REPLACE FUNCTION public.sincronizar_usuario_instructor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  dominio CONSTANT text := 'instructores.zonafitness.app';
  patron_interno CONSTANT text := '^(502[0-9]{8}|u-[a-z0-9._-]+)@instructores[.]zonafitness[.]app$';
  usuario_nuevo text;
  correo_auth text := lower(coalesce(NEW.email, ''));
  datos jsonb;
  correo_anterior text;
BEGIN
  IF split_part(correo_auth, '@', 2) = dominio AND left(correo_auth, 2) = 'u-' THEN
    usuario_nuevo := substr(split_part(correo_auth, '@', 1), 3);
    IF length(usuario_nuevo) NOT BETWEEN 3 AND 32
       OR usuario_nuevo !~ '^[a-z][a-z0-9]*([._-][a-z0-9]+)*$' THEN
      RAISE EXCEPTION 'Nombre de usuario no válido.';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.email IS DISTINCT FROM OLD.email THEN
      -- Si una cuenta antigua usaba un correo real en Auth, se conserva para contacto.
      IF usuario_nuevo IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM public.perfiles WHERE id = NEW.id AND rol <> 'empleado') THEN
          RAISE EXCEPTION 'Este acceso está reservado para instructores.';
        END IF;
        IF nullif(OLD.email, '') IS NOT NULL AND lower(OLD.email) !~ patron_interno THEN
          correo_anterior := OLD.email;
        END IF;
        UPDATE public.perfiles
           SET usuario = usuario_nuevo,
               correo = CASE
                 WHEN correo_anterior IS NOT NULL AND (nullif(btrim(correo), '') IS NULL OR lower(correo) ~ patron_interno)
                   THEN correo_anterior ELSE correo END
         WHERE id = NEW.id AND rol = 'empleado';
      ELSIF lower(coalesce(OLD.email, '')) ~ '^u-.*@instructores[.]zonafitness[.]app$' THEN
        UPDATE public.perfiles SET usuario = NULL WHERE id = NEW.id AND rol = 'empleado';
      END IF;
    END IF;
    IF OLD.raw_app_meta_data->>'zfc_alta' = 'instructor_v1' THEN RETURN NEW; END IF;
  END IF;

  IF NEW.raw_app_meta_data->>'zfc_alta' IS DISTINCT FROM 'instructor_v1' THEN RETURN NEW; END IF;
  IF correo_auth !~ patron_interno THEN RAISE EXCEPTION 'Identificador de instructor no válido.'; END IF;

  datos := NEW.raw_user_meta_data;
  INSERT INTO public.perfiles(id, rol, activo, nombre_completo, usuario, telefono, correo)
  VALUES (
    NEW.id, 'empleado', true, coalesce(nullif(btrim(datos->>'nombre_completo'), ''), usuario_nuevo),
    usuario_nuevo, nullif(datos->>'telefono', ''),
    coalesce(nullif(datos->>'correo_contacto', ''), CASE WHEN usuario_nuevo IS NULL THEN NEW.email END)
  );
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sincronizar_usuario_instructor() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS zfc_sincronizar_usuario_instructor ON auth.users;
CREATE TRIGGER zfc_sincronizar_usuario_instructor
AFTER INSERT OR UPDATE OF email, raw_app_meta_data ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.sincronizar_usuario_instructor();

COMMIT;
SELECT 'Acceso por usuario preparado' AS resultado;
