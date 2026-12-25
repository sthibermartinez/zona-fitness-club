-- Contraseña del corte guardada con bcrypt en una tabla privada.
--
-- Antes: modificar_corte_privado comparaba el PIN con un SHA-256 sin sal escrito
-- en la función (un PIN de 9 dígitos así se descifra en segundos).
-- Ahora:
--   * public.corte_contrasena guarda el hash (sin acceso para anon/authenticated).
--   * La migración copia el hash actual desde la función, sin escribirlo en el repo,
--     así la contraseña de hoy sigue funcionando.
--   * Al primer uso correcto, el hash viejo se reemplaza por bcrypt automáticamente.
--   * cambiar_contrasena_corte(actual, nueva): el admin con acceso al corte la cambia.
--   * restablecer_contrasena_corte(nueva): solo desde el SQL Editor (rol postgres),
--     para cuando nadie recuerda la actual.
-- El resto de modificar_corte_privado (permisos, validación de montos, titular) no cambia.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pgcrypto' AND n.nspname = 'extensions'
  ) THEN
    RAISE EXCEPTION 'pgcrypto no está en el esquema extensions; revisa antes de continuar.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.corte_contrasena (
  unico boolean PRIMARY KEY DEFAULT true CHECK (unico),
  algoritmo text NOT NULL CHECK (algoritmo IN ('sha256', 'bf')),
  hash text NOT NULL,
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.corte_contrasena ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corte_contrasena FROM PUBLIC, anon, authenticated;

-- Copiar el hash vigente desde la definición actual de la función.
DO $$
DECLARE
  definicion text;
  hash_actual text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.corte_contrasena) THEN
    RETURN;
  END IF;
  SELECT pg_get_functiondef(p.oid) INTO definicion
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.proname = 'modificar_corte_privado';

  hash_actual := substring(definicion FROM 'IS DISTINCT FROM ''([0-9a-f]{64})''');
  IF hash_actual IS NULL THEN
    RAISE EXCEPTION 'No se encontró el hash actual en modificar_corte_privado; no se cambió nada.';
  END IF;
  INSERT INTO public.corte_contrasena (algoritmo, hash) VALUES ('sha256', hash_actual);
END $$;

-- Verifica el PIN y, si era el hash viejo, lo pasa a bcrypt.
CREATE OR REPLACE FUNCTION public.verificar_contrasena_corte(p_pin text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  registro public.corte_contrasena;
BEGIN
  SELECT * INTO registro FROM public.corte_contrasena WHERE unico FOR UPDATE;
  IF NOT FOUND OR p_pin IS NULL THEN
    RETURN false;
  END IF;

  IF registro.algoritmo = 'bf' THEN
    RETURN extensions.crypt(p_pin, registro.hash) = registro.hash;
  END IF;

  IF pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_pin, 'UTF8')), 'hex') = registro.hash THEN
    UPDATE public.corte_contrasena
      SET algoritmo = 'bf', hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)), actualizado_en = now()
      WHERE unico;
    RETURN true;
  END IF;
  RETURN false;
END;
$function$;

REVOKE ALL ON FUNCTION public.verificar_contrasena_corte(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.modificar_corte_privado(p_id uuid, p_accion text, p_pin text, p_sencillo numeric DEFAULT NULL::numeric, p_retirado numeric DEFAULT NULL::numeric, p_guardado numeric DEFAULT NULL::numeric)
 RETURNS public.cortes_caja
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  corte public.cortes_caja;
BEGIN
  IF NOT public.puede_usar_corte() THEN
    RAISE EXCEPTION 'Tu cuenta no tiene acceso a los cortes.';
  END IF;
  IF NOT public.verificar_contrasena_corte(p_pin) THEN
    RAISE EXCEPTION 'La contraseña es incorrecta.';
  END IF;

  IF p_accion = 'editar' THEN
    IF NOT coalesce(p_sencillo BETWEEN 0 AND 9999999999.99 AND p_sencillo = round(p_sencillo, 2)
      AND p_retirado BETWEEN 0 AND 9999999999.99 AND p_retirado = round(p_retirado, 2)
      AND p_guardado BETWEEN 0 AND 9999999999.99 AND p_guardado = round(p_guardado, 2), false) THEN
      RAISE EXCEPTION 'Revisa los tres montos del corte.';
    END IF;
    UPDATE public.cortes_caja
      SET sencillo = p_sencillo, retirado = p_retirado, guardado = p_guardado
      WHERE id = p_id AND titular = auth.uid()
      RETURNING * INTO corte;
  ELSIF p_accion = 'eliminar' THEN
    DELETE FROM public.cortes_caja WHERE id = p_id AND titular = auth.uid()
      RETURNING * INTO corte;
  ELSE
    RAISE EXCEPTION 'Acción no válida.';
  END IF;

  IF NOT FOUND THEN RAISE EXCEPTION 'El corte ya no está disponible.'; END IF;
  RETURN corte;
END;
$function$;

-- El admin con acceso al corte cambia la contraseña conociendo la actual.
CREATE OR REPLACE FUNCTION public.cambiar_contrasena_corte(p_actual text, p_nueva text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF NOT public.puede_usar_corte() THEN
    RAISE EXCEPTION 'Tu cuenta no tiene acceso a los cortes.';
  END IF;
  IF NOT public.verificar_contrasena_corte(p_actual) THEN
    RAISE EXCEPTION 'La contraseña actual es incorrecta.';
  END IF;
  IF p_nueva IS NULL OR p_nueva !~ '^[0-9]{9}$' THEN
    RAISE EXCEPTION 'La nueva contraseña debe tener 9 dígitos.';
  END IF;
  UPDATE public.corte_contrasena
    SET algoritmo = 'bf', hash = extensions.crypt(p_nueva, extensions.gen_salt('bf', 10)), actualizado_en = now()
    WHERE unico;
END;
$function$;

REVOKE ALL ON FUNCTION public.cambiar_contrasena_corte(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cambiar_contrasena_corte(text, text) TO authenticated;

-- Restablecer sin conocer la actual: solo el rol postgres (SQL Editor).
CREATE OR REPLACE FUNCTION public.restablecer_contrasena_corte(p_nueva text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF p_nueva IS NULL OR p_nueva !~ '^[0-9]{9}$' THEN
    RAISE EXCEPTION 'La nueva contraseña debe tener 9 dígitos.';
  END IF;
  INSERT INTO public.corte_contrasena (unico, algoritmo, hash)
    VALUES (true, 'bf', extensions.crypt(p_nueva, extensions.gen_salt('bf', 10)))
    ON CONFLICT (unico) DO UPDATE
      SET algoritmo = 'bf', hash = EXCLUDED.hash, actualizado_en = now();
END;
$function$;

REVOKE ALL ON FUNCTION public.restablecer_contrasena_corte(text) FROM PUBLIC, anon, authenticated;

COMMIT;
