BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE TABLE IF NOT EXISTS public.felynx_propietarias (
  usuario_id uuid PRIMARY KEY,
  creado_en timestamptz NOT NULL DEFAULT now()
);

-- Reutiliza la cuenta titular ya identificada en las reglas actuales del panel.
-- Si esa cuenta no existe como administradora activa, ninguna cuenta obtiene acceso por defecto.
INSERT INTO public.felynx_propietarias(usuario_id)
SELECT p.id FROM public.perfiles p
WHERE p.id = '957283e7-1a4b-46b9-a1dd-81b941b10a92'::uuid
  AND p.rol = 'admin' AND p.activo
ON CONFLICT (usuario_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.felynx_es_propietaria()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (SELECT 1 FROM public.perfiles p
      JOIN public.felynx_propietarias f ON f.usuario_id=p.id
      WHERE p.id=auth.uid() AND p.rol='admin' AND p.activo)
$$;
REVOKE ALL ON FUNCTION public.felynx_es_propietaria() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.felynx_es_propietaria() TO anon,authenticated;

CREATE TABLE IF NOT EXISTS public.felynx_productos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 120),
  descripcion text NOT NULL DEFAULT '' CHECK (length(descripcion) <= 2000),
  proveedor text NOT NULL DEFAULT '' CHECK (length(proveedor) <= 160),
  activo boolean NOT NULL DEFAULT true,
  tiene_variantes boolean NOT NULL DEFAULT false,
  imagenes text[] NOT NULL DEFAULT '{}',
  agotado_desde timestamptz,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.felynx_variantes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  producto_id uuid NOT NULL REFERENCES public.felynx_productos(id),
  talla text NOT NULL DEFAULT '' CHECK (length(talla) <= 40),
  color text NOT NULL DEFAULT '' CHECK (length(color) <= 60),
  costo numeric(10,2) NOT NULL CHECK (costo >= 0),
  precio numeric(10,2) NOT NULL CHECK (precio > 0),
  existencia integer NOT NULL DEFAULT 0 CHECK (existencia >= 0),
  reservada integer NOT NULL DEFAULT 0 CHECK (reservada >= 0 AND reservada <= existencia),
  activa boolean NOT NULL DEFAULT true,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS felynx_variante_unica_activa
  ON public.felynx_variantes(producto_id, lower(talla), lower(color)) WHERE activa;
CREATE INDEX IF NOT EXISTS felynx_variantes_producto ON public.felynx_variantes(producto_id, activa);

CREATE TABLE IF NOT EXISTS public.felynx_pedidos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  numero text NOT NULL UNIQUE,
  operacion uuid NOT NULL UNIQUE,
  nombre text NOT NULL CHECK (length(btrim(nombre)) BETWEEN 3 AND 120),
  telefono text NOT NULL CHECK (telefono ~ '^[0-9+() -]{8,24}$' AND length(regexp_replace(telefono,'[^0-9]','','g')) BETWEEN 8 AND 15),
  envio text NOT NULL CHECK (envio IN ('cargo_expreso','recoger_zona_fitness')),
  departamento text NOT NULL DEFAULT '',
  municipio text NOT NULL DEFAULT '',
  direccion text NOT NULL DEFAULT '',
  referencias text NOT NULL DEFAULT '',
  metodo_pago text NOT NULL CHECK (metodo_pago IN ('deposito','coordinar')),
  estado text NOT NULL DEFAULT 'Pendiente de pago'
    CHECK (estado IN ('Pendiente de pago','Pago confirmado','Preparando','Enviado','Entregado','Cancelado')),
  subtotal numeric(10,2) NOT NULL CHECK (subtotal >= 0),
  costo_envio numeric(10,2) NOT NULL CHECK (costo_envio IN (0,35)),
  total numeric(10,2) NOT NULL CHECK (total = subtotal + costo_envio),
  guia text NOT NULL DEFAULT '' CHECK (length(guia) <= 100),
  comprobante_path text,
  token_comprobante text NOT NULL,
  reserva_hasta timestamptz NOT NULL DEFAULT (now() + interval '24 hours'),
  reserva_activa boolean NOT NULL DEFAULT true,
  existencia_descontada boolean NOT NULL DEFAULT false,
  creado_en timestamptz NOT NULL DEFAULT now(),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS felynx_pedidos_fecha ON public.felynx_pedidos(creado_en DESC);
CREATE INDEX IF NOT EXISTS felynx_pedidos_estado_fecha ON public.felynx_pedidos(estado, creado_en DESC);

CREATE TABLE IF NOT EXISTS public.felynx_pedido_detalle (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id uuid NOT NULL REFERENCES public.felynx_pedidos(id),
  variante_id uuid NOT NULL REFERENCES public.felynx_variantes(id),
  nombre_producto text NOT NULL,
  talla text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT '',
  cantidad integer NOT NULL CHECK (cantidad BETWEEN 1 AND 100),
  precio_unitario numeric(10,2) NOT NULL CHECK (precio_unitario > 0),
  costo_unitario numeric(10,2) NOT NULL CHECK (costo_unitario >= 0),
  subtotal numeric(10,2) GENERATED ALWAYS AS (cantidad * precio_unitario) STORED
);
CREATE INDEX IF NOT EXISTS felynx_detalle_pedido ON public.felynx_pedido_detalle(pedido_id);

CREATE TABLE IF NOT EXISTS public.felynx_pedidos_historial (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  pedido_id uuid NOT NULL REFERENCES public.felynx_pedidos(id),
  estado text NOT NULL,
  usuario_id uuid,
  nota text NOT NULL DEFAULT '',
  creado_en timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.felynx_ventas (
  id uuid PRIMARY KEY,
  turno_id bigint NOT NULL REFERENCES public.turnos(id),
  instructor_id uuid NOT NULL,
  metodo_pago text NOT NULL CHECK (metodo_pago IN ('Efectivo','Transferencia','Depósito','Tarjeta')),
  total numeric(10,2) NOT NULL CHECK (total > 0),
  creada_en timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS felynx_ventas_fecha ON public.felynx_ventas(creada_en DESC);
CREATE INDEX IF NOT EXISTS felynx_ventas_instructor_fecha ON public.felynx_ventas(instructor_id, creada_en DESC);
CREATE TABLE IF NOT EXISTS public.felynx_ventas_detalle (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  venta_id uuid NOT NULL REFERENCES public.felynx_ventas(id),
  variante_id uuid NOT NULL REFERENCES public.felynx_variantes(id),
  nombre_producto text NOT NULL,
  talla text NOT NULL DEFAULT '',
  color text NOT NULL DEFAULT '',
  cantidad integer NOT NULL CHECK (cantidad BETWEEN 1 AND 100),
  precio_unitario numeric(10,2) NOT NULL CHECK (precio_unitario > 0),
  costo_unitario numeric(10,2) NOT NULL CHECK (costo_unitario >= 0),
  subtotal numeric(10,2) GENERATED ALWAYS AS (cantidad * precio_unitario) STORED
);
CREATE INDEX IF NOT EXISTS felynx_ventas_detalle_venta ON public.felynx_ventas_detalle(venta_id);

CREATE TABLE IF NOT EXISTS public.felynx_configuracion (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  whatsapp text NOT NULL DEFAULT '' CHECK (length(whatsapp) <= 24),
  cuentas_deposito jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(cuentas_deposito)='array'),
  actualizado_en timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.felynx_configuracion(id) VALUES (true) ON CONFLICT (id) DO NOTHING;

ALTER TABLE public.felynx_propietarias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_variantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_pedido_detalle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_pedidos_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_ventas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_ventas_detalle ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.felynx_configuracion ENABLE ROW LEVEL SECURITY;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['felynx_propietarias','felynx_productos','felynx_variantes','felynx_pedidos',
    'felynx_pedido_detalle','felynx_pedidos_historial','felynx_ventas','felynx_ventas_detalle','felynx_configuracion'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS felynx_propietaria_total ON public.%I', t);
    EXECUTE format('CREATE POLICY felynx_propietaria_total ON public.%I FOR ALL TO authenticated USING (public.felynx_es_propietaria()) WITH CHECK (public.felynx_es_propietaria())', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
  END LOOP;
END $$;
GRANT USAGE, SELECT ON SEQUENCE public.felynx_pedidos_historial_id_seq TO authenticated;

CREATE OR REPLACE FUNCTION public.felynx_actualizar_agotado(p_producto uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE disponibles integer;
BEGIN
  SELECT coalesce(sum(greatest(v.existencia-v.reservada,0)),0) INTO disponibles
  FROM public.felynx_variantes v WHERE v.producto_id=p_producto AND v.activa;
  UPDATE public.felynx_productos SET
    agotado_desde=CASE WHEN disponibles>0 THEN NULL ELSE coalesce(agotado_desde,now()) END,
    actualizado_en=now() WHERE id=p_producto;
END $$;

CREATE OR REPLACE FUNCTION public.felynx_catalogo_publico()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',p.id,'nombre',p.nombre,'descripcion',p.descripcion,'imagenes',p.imagenes,
    'agotado',(SELECT coalesce(sum(greatest(v.existencia-v.reservada,0)),0)=0 FROM public.felynx_variantes v WHERE v.producto_id=p.id AND v.activa),
    'variantes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',v.id,'talla',v.talla,'color',v.color,
      'precio',v.precio,'disponible',greatest(v.existencia-v.reservada,0)) ORDER BY v.talla,v.color),'[]'::jsonb)
      FROM public.felynx_variantes v WHERE v.producto_id=p.id AND v.activa)
  ) ORDER BY p.creado_en DESC),'[]'::jsonb)
  FROM public.felynx_productos p
  WHERE p.activo AND (p.agotado_desde IS NULL OR p.agotado_desde > now()-interval '3 days')
$$;

CREATE OR REPLACE FUNCTION public.felynx_configuracion_publica()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('whatsapp',whatsapp,'cuentas_deposito',cuentas_deposito)
  FROM public.felynx_configuracion WHERE id=true
$$;

CREATE OR REPLACE FUNCTION public.felynx_crear_pedido(
  p_operacion uuid, p_nombre text, p_telefono text, p_envio text,
  p_departamento text, p_municipio text, p_direccion text, p_referencias text,
  p_metodo text, p_items jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  pedido public.felynx_pedidos%rowtype;
  linea record;
  variante public.felynx_variantes%rowtype;
  producto public.felynx_productos%rowtype;
  subtotal numeric(10,2):=0;
  costo_envio numeric(10,2);
  token text;
  n integer;
  distintos integer;
BEGIN
  IF p_operacion IS NULL OR p_items IS NULL OR jsonb_typeof(p_items)<>'array' THEN RAISE EXCEPTION 'Pedido inválido.'; END IF;
  IF length(btrim(coalesce(p_nombre,''))) NOT BETWEEN 3 AND 120 OR p_nombre !~ '[[:alpha:]]' OR coalesce(p_telefono,'') !~ '^[0-9+() -]{8,24}$' OR length(regexp_replace(coalesce(p_telefono,''),'[^0-9]','','g')) NOT BETWEEN 8 AND 15 THEN RAISE EXCEPTION 'Revisa el nombre y el teléfono.'; END IF;
  IF p_envio NOT IN ('cargo_expreso','recoger_zona_fitness') OR p_metodo NOT IN ('deposito','coordinar') THEN RAISE EXCEPTION 'Selecciona entrega y forma de pago válidas.'; END IF;
  IF p_envio='cargo_expreso' AND (length(btrim(coalesce(p_departamento,'')))<2 OR length(btrim(coalesce(p_municipio,'')))<2 OR length(btrim(coalesce(p_direccion,'')))<5) THEN RAISE EXCEPTION 'Completa departamento, municipio y dirección.'; END IF;
  SELECT count(*),count(DISTINCT x->>'variante_id') INTO n,distintos FROM jsonb_array_elements(p_items) x;
  IF n<1 OR n>30 OR n<>distintos THEN RAISE EXCEPTION 'La lista de productos no es válida.'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_items) x WHERE coalesce(x->>'cantidad','') !~ '^([1-9]|[1-9][0-9]|100)$' OR coalesce(x->>'variante_id','') !~* '^[0-9a-f-]{36}$') THEN RAISE EXCEPTION 'Revisa cantidades y variantes.'; END IF;
  SELECT * INTO pedido FROM public.felynx_pedidos WHERE operacion=p_operacion;
  IF FOUND THEN RETURN jsonb_build_object('id',pedido.id,'numero',pedido.numero,'token_comprobante',pedido.token_comprobante,'total',pedido.total,'repetido',true); END IF;

  FOR linea IN SELECT (x->>'variante_id')::uuid variante_id,(x->>'cantidad')::integer cantidad
    FROM jsonb_array_elements(p_items) x ORDER BY (x->>'variante_id')::uuid LOOP
    SELECT * INTO variante FROM public.felynx_variantes WHERE id=linea.variante_id AND activa FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Una variante ya no está disponible.'; END IF;
    IF greatest(variante.existencia-variante.reservada,0)<linea.cantidad THEN RAISE EXCEPTION 'No hay suficientes unidades para completar el pedido.'; END IF;
    SELECT * INTO producto FROM public.felynx_productos WHERE id=variante.producto_id AND activo;
    IF NOT FOUND THEN RAISE EXCEPTION 'Un producto ya no está disponible.'; END IF;
    subtotal:=subtotal+(variante.precio*linea.cantidad);
  END LOOP;
  costo_envio:=CASE WHEN p_envio='cargo_expreso' THEN 35 ELSE 0 END;
  token:=replace(gen_random_uuid()::text,'-','')||substr(replace(gen_random_uuid()::text,'-',''),1,16);
  INSERT INTO public.felynx_pedidos(operacion,numero,nombre,telefono,envio,departamento,municipio,direccion,referencias,metodo_pago,subtotal,costo_envio,total,token_comprobante)
  VALUES (p_operacion,'FLX-'||to_char(now() AT TIME ZONE 'America/Guatemala','YYMMDD')||'-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,6)),btrim(p_nombre),btrim(p_telefono),p_envio,left(btrim(coalesce(p_departamento,'')),100),left(btrim(coalesce(p_municipio,'')),100),left(btrim(coalesce(p_direccion,'')),300),left(btrim(coalesce(p_referencias,'')),500),p_metodo,subtotal,costo_envio,subtotal+costo_envio,token)
  RETURNING * INTO pedido;
  FOR linea IN SELECT (x->>'variante_id')::uuid variante_id,(x->>'cantidad')::integer cantidad FROM jsonb_array_elements(p_items) x ORDER BY (x->>'variante_id')::uuid LOOP
    SELECT * INTO variante FROM public.felynx_variantes WHERE id=linea.variante_id;
    SELECT * INTO producto FROM public.felynx_productos WHERE id=variante.producto_id;
    UPDATE public.felynx_variantes SET reservada=reservada+linea.cantidad,actualizado_en=now() WHERE id=variante.id;
    INSERT INTO public.felynx_pedido_detalle(pedido_id,variante_id,nombre_producto,talla,color,cantidad,precio_unitario,costo_unitario)
      VALUES(pedido.id,variante.id,producto.nombre,variante.talla,variante.color,linea.cantidad,variante.precio,variante.costo);
    PERFORM public.felynx_actualizar_agotado(producto.id);
  END LOOP;
  INSERT INTO public.felynx_pedidos_historial(pedido_id,estado,nota) VALUES(pedido.id,pedido.estado,'Pedido recibido; inventario reservado por 24 horas.');
  RETURN jsonb_build_object('id',pedido.id,'numero',pedido.numero,'token_comprobante',token,'total',pedido.total,'repetido',false);
END $$;

CREATE OR REPLACE FUNCTION public.felynx_adjuntar_comprobante(p_pedido uuid,p_token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pedido public.felynx_pedidos%rowtype; existe boolean;
BEGIN
  SELECT * INTO pedido FROM public.felynx_pedidos WHERE id=p_pedido FOR UPDATE;
  IF NOT FOUND OR pedido.token_comprobante IS DISTINCT FROM p_token OR pedido.estado<>'Pendiente de pago' OR pedido.metodo_pago<>'deposito' OR pedido.reserva_hasta<=now() THEN RAISE EXCEPTION 'No se pudo validar el pedido para adjuntar el comprobante.'; END IF;
  SELECT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='felynx-comprobantes' AND name=p_pedido::text||'/'||p_token) INTO existe;
  IF NOT existe THEN RAISE EXCEPTION 'No se encontró la imagen del comprobante.'; END IF;
  UPDATE public.felynx_pedidos SET comprobante_path=p_pedido::text||'/'||p_token,actualizado_en=now() WHERE id=p_pedido;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.felynx_expirar_pedidos()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pedido record; linea record; total integer:=0;
BEGIN
  FOR pedido IN SELECT id FROM public.felynx_pedidos WHERE reserva_activa AND reserva_hasta<=now() AND estado='Pendiente de pago' FOR UPDATE SKIP LOCKED LOOP
    FOR linea IN SELECT variante_id,cantidad FROM public.felynx_pedido_detalle WHERE pedido_id=pedido.id LOOP
      UPDATE public.felynx_variantes SET reservada=greatest(0,reservada-linea.cantidad),actualizado_en=now() WHERE id=linea.variante_id;
      PERFORM public.felynx_actualizar_agotado((SELECT producto_id FROM public.felynx_variantes WHERE id=linea.variante_id));
    END LOOP;
    UPDATE public.felynx_pedidos SET estado='Cancelado',reserva_activa=false,actualizado_en=now() WHERE id=pedido.id;
    INSERT INTO public.felynx_pedidos_historial(pedido_id,estado,nota) VALUES(pedido.id,'Cancelado','Reserva vencida automáticamente después de 24 horas.');
    total:=total+1;
  END LOOP;
  RETURN total;
END $$;

CREATE OR REPLACE FUNCTION public.felynx_catalogo_instructor()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT coalesce((SELECT p.activo AND p.rol='empleado' FROM public.perfiles p WHERE p.id=auth.uid()),false) THEN RAISE EXCEPTION 'Solo un instructor activo puede consultar el catálogo.'; END IF;
  RETURN public.felynx_catalogo_publico();
END $$;

CREATE OR REPLACE FUNCTION public.felynx_registrar_venta(p_operacion uuid,p_turno bigint,p_metodo text,p_items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE linea record; v public.felynx_variantes%rowtype; p public.felynx_productos%rowtype; total numeric(10,2):=0; venta public.felynx_ventas%rowtype;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.perfiles WHERE id=auth.uid() AND activo AND rol='empleado') THEN RAISE EXCEPTION 'Solo un instructor activo puede registrar ventas.'; END IF;
  IF p_metodo NOT IN ('Efectivo','Transferencia','Depósito','Tarjeta') THEN RAISE EXCEPTION 'Método de pago no válido.'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.turnos WHERE id=p_turno AND estado='abierto') THEN RAISE EXCEPTION 'Se requiere un turno abierto.'; END IF;
  IF p_operacion IS NULL OR jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items) NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'La venta no es válida.'; END IF;
  SELECT * INTO venta FROM public.felynx_ventas WHERE id=p_operacion;
  IF FOUND THEN RETURN jsonb_build_object('id',venta.id,'total',venta.total,'repetida',true); END IF;
  IF EXISTS(SELECT 1 FROM (SELECT x->>'variante_id' id,count(*) n FROM jsonb_array_elements(p_items) x GROUP BY 1 HAVING count(*)>1) d) THEN RAISE EXCEPTION 'No repitas una variante en la misma venta.'; END IF;
  FOR linea IN SELECT (x->>'variante_id')::uuid variante_id,(x->>'cantidad')::integer cantidad FROM jsonb_array_elements(p_items) x ORDER BY (x->>'variante_id')::uuid LOOP
    IF linea.cantidad NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Cantidad inválida.'; END IF;
    SELECT * INTO v FROM public.felynx_variantes WHERE id=linea.variante_id AND activa FOR UPDATE;
    IF NOT FOUND OR greatest(v.existencia-v.reservada,0)<linea.cantidad THEN RAISE EXCEPTION 'La existencia cambió; actualiza el catálogo.'; END IF;
    SELECT * INTO p FROM public.felynx_productos WHERE id=v.producto_id AND activo;
    IF NOT FOUND THEN RAISE EXCEPTION 'Producto no disponible.'; END IF;
    total:=total+v.precio*linea.cantidad;
  END LOOP;
  INSERT INTO public.felynx_ventas(id,turno_id,instructor_id,metodo_pago,total) VALUES(p_operacion,p_turno,auth.uid(),p_metodo,total) RETURNING * INTO venta;
  FOR linea IN SELECT (x->>'variante_id')::uuid variante_id,(x->>'cantidad')::integer cantidad FROM jsonb_array_elements(p_items) x ORDER BY (x->>'variante_id')::uuid LOOP
    SELECT * INTO v FROM public.felynx_variantes WHERE id=linea.variante_id;
    SELECT * INTO p FROM public.felynx_productos WHERE id=v.producto_id;
    UPDATE public.felynx_variantes SET existencia=existencia-linea.cantidad,actualizado_en=now() WHERE id=v.id;
    INSERT INTO public.felynx_ventas_detalle(venta_id,variante_id,nombre_producto,talla,color,cantidad,precio_unitario,costo_unitario)
      VALUES(venta.id,v.id,p.nombre,v.talla,v.color,linea.cantidad,v.precio,v.costo);
    PERFORM public.felynx_actualizar_agotado(p.id);
  END LOOP;
  RETURN jsonb_build_object('id',venta.id,'total',venta.total,'repetida',false);
END $$;

CREATE OR REPLACE FUNCTION public.felynx_ventas_instructor()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.perfiles WHERE id=auth.uid() AND activo AND rol='empleado') THEN RAISE EXCEPTION 'Solo un instructor activo.'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',v.id,'fecha',v.creada_en,'metodo_pago',v.metodo_pago,'total',v.total,
    'productos',(SELECT jsonb_agg(jsonb_build_object('nombre',d.nombre_producto,'talla',d.talla,'color',d.color,'cantidad',d.cantidad,'precio',d.precio_unitario)) FROM public.felynx_ventas_detalle d WHERE d.venta_id=v.id)) ORDER BY v.creada_en DESC)
    FROM public.felynx_ventas v WHERE v.instructor_id=auth.uid() AND v.creada_en>now()-interval '30 days'),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.felynx_ventas_caja_admin(p_fecha date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE fecha_consulta date:=coalesce(p_fecha,(now() AT TIME ZONE 'America/Guatemala')::date);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.perfiles WHERE id=auth.uid() AND activo AND rol='admin') THEN RAISE EXCEPTION 'Solo Administración puede consultar la caja.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(registro ORDER BY fecha DESC)
    FROM (
      SELECT jsonb_build_object('id',v.id,'fecha',v.creada_en,'turno_id',v.turno_id,
        'instructor',(SELECT nombre_completo FROM public.perfiles WHERE id=v.instructor_id),
        'metodo_pago',v.metodo_pago,'total',v.total,'origen','Venta de instructor',
        'numero_pedido',NULL,'estado',NULL,
        'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('nombre',d.nombre_producto,'talla',d.talla,'color',d.color,'cantidad',d.cantidad,'precio',d.precio_unitario)),'[]'::jsonb) FROM public.felynx_ventas_detalle d WHERE d.venta_id=v.id)
      ) AS registro,v.creada_en AS fecha
      FROM public.felynx_ventas v
      WHERE v.creada_en>=fecha_consulta::timestamp AT TIME ZONE 'America/Guatemala'
        AND v.creada_en<(fecha_consulta+1)::timestamp AT TIME ZONE 'America/Guatemala'
      UNION ALL
      SELECT jsonb_build_object('id',p.id,'fecha',p.creado_en,'turno_id',NULL,'instructor',NULL,
        'metodo_pago',CASE p.metodo_pago WHEN 'deposito' THEN 'Depósito' ELSE 'Coordinar pago' END,
        'total',p.total,'origen','Pedido en línea','numero_pedido',p.numero,'estado',p.estado,
        'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('nombre',d.nombre_producto,'talla',d.talla,'color',d.color,'cantidad',d.cantidad,'precio',d.precio_unitario)),'[]'::jsonb) FROM public.felynx_pedido_detalle d WHERE d.pedido_id=p.id)
      ) AS registro,p.creado_en AS fecha
      FROM public.felynx_pedidos p
      WHERE p.existencia_descontada
        AND p.creado_en>=fecha_consulta::timestamp AT TIME ZONE 'America/Guatemala'
        AND p.creado_en<(fecha_consulta+1)::timestamp AT TIME ZONE 'America/Guatemala'
    ) registros
  ),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.felynx_admin_productos()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'nombre',p.nombre,'descripcion',p.descripcion,'proveedor',p.proveedor,'activo',p.activo,'tiene_variantes',p.tiene_variantes,'imagenes',p.imagenes,'agotado_desde',p.agotado_desde,
    'variantes',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',v.id,'talla',v.talla,'color',v.color,'costo',v.costo,'precio',v.precio,'existencia',v.existencia,'reservada',v.reservada,'activa',v.activa) ORDER BY v.talla,v.color),'[]'::jsonb) FROM public.felynx_variantes v WHERE v.producto_id=p.id)) ORDER BY p.creado_en DESC) FROM public.felynx_productos p),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.felynx_guardar_producto(p_producto uuid,p_nombre text,p_descripcion text,p_proveedor text,p_activo boolean,p_tiene_variantes boolean,p_imagenes text[],p_variantes jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE producto uuid:=coalesce(p_producto,gen_random_uuid()); x jsonb; v_id uuid; v record; esperados uuid[]:='{}';
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  IF length(btrim(coalesce(p_nombre,''))) NOT BETWEEN 1 AND 120 OR length(coalesce(p_descripcion,''))>2000 OR length(coalesce(p_proveedor,''))>160 THEN RAISE EXCEPTION 'Revisa nombre, descripción y proveedor.'; END IF;
  IF p_variantes IS NULL OR jsonb_typeof(p_variantes)<>'array' OR jsonb_array_length(p_variantes)<1 OR jsonb_array_length(p_variantes)>80 THEN RAISE EXCEPTION 'Agrega al menos una variante válida.'; END IF;
  IF coalesce(array_length(p_imagenes,1),0)>12 OR EXISTS (SELECT 1 FROM unnest(coalesce(p_imagenes,'{}')) AS imgs(url) WHERE length(url)>2048 OR url !~ '^https?://[^/]+/storage/v1/object/public/felynx-productos/') THEN RAISE EXCEPTION 'Las imágenes deben pertenecer al almacenamiento público de Felynx.'; END IF;
  IF NOT p_tiene_variantes AND jsonb_array_length(p_variantes)<>1 THEN RAISE EXCEPTION 'Un producto sin variantes debe tener una sola existencia.'; END IF;
  INSERT INTO public.felynx_productos(id,nombre,descripcion,proveedor,activo,tiene_variantes,imagenes,actualizado_en)
    VALUES(producto,btrim(p_nombre),btrim(coalesce(p_descripcion,'')),btrim(coalesce(p_proveedor,'')),coalesce(p_activo,true),coalesce(p_tiene_variantes,false),coalesce(p_imagenes,'{}'),now())
    ON CONFLICT(id) DO UPDATE SET nombre=excluded.nombre,descripcion=excluded.descripcion,proveedor=excluded.proveedor,activo=excluded.activo,tiene_variantes=excluded.tiene_variantes,imagenes=excluded.imagenes,actualizado_en=now();
  FOR x IN SELECT value FROM jsonb_array_elements(p_variantes) LOOP
    v_id:=nullif(x->>'id','')::uuid;
    IF coalesce(x->>'talla','') !~ '^[[:print:]]{0,40}$' OR coalesce(x->>'color','') !~ '^[[:print:]]{0,60}$' OR coalesce(x->>'precio','') !~ '^([0-9]+)(\.[0-9]{1,2})?$' OR coalesce(x->>'costo','') !~ '^([0-9]+)(\.[0-9]{1,2})?$' OR coalesce(x->>'existencia','') !~ '^[0-9]{1,7}$' THEN RAISE EXCEPTION 'Revisa precio, costo, existencia o variante.'; END IF;
    IF p_tiene_variantes AND coalesce(x->>'talla','')='' AND coalesce(x->>'color','')='' THEN RAISE EXCEPTION 'Cada variante debe tener talla o color.'; END IF;
    IF NOT p_tiene_variantes AND (coalesce(x->>'talla','')<>'' OR coalesce(x->>'color','')<>'') THEN RAISE EXCEPTION 'El producto sin variantes debe usar la opción única.'; END IF;
    IF v_id IS NULL THEN v_id:=gen_random_uuid(); INSERT INTO public.felynx_variantes(id,producto_id,talla,color,costo,precio,existencia,activa) VALUES(v_id,producto,coalesce(x->>'talla',''),coalesce(x->>'color',''),(x->>'costo')::numeric,(x->>'precio')::numeric,(x->>'existencia')::integer,true);
    ELSE
      SELECT * INTO v FROM public.felynx_variantes WHERE id=v_id AND producto_id=producto FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'Una variante no corresponde a este producto.'; END IF;
      UPDATE public.felynx_variantes SET talla=coalesce(x->>'talla',''),color=coalesce(x->>'color',''),costo=(x->>'costo')::numeric,precio=(x->>'precio')::numeric,
        existencia=greatest((x->>'existencia')::integer,reservada),activa=true,actualizado_en=now() WHERE id=v_id;
    END IF;
    esperados:=array_append(esperados,v_id);
  END LOOP;
  UPDATE public.felynx_variantes SET activa=false,actualizado_en=now() WHERE producto_id=producto AND activa AND NOT(id=ANY(esperados)) AND reservada=0;
  PERFORM public.felynx_actualizar_agotado(producto);
  RETURN producto;
END $$;

CREATE OR REPLACE FUNCTION public.felynx_admin_pedidos(p_desde date DEFAULT NULL,p_hasta date DEFAULT NULL,p_estado text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'numero',p.numero,'nombre',p.nombre,'telefono',p.telefono,'envio',p.envio,'departamento',p.departamento,'municipio',p.municipio,'direccion',p.direccion,'referencias',p.referencias,'metodo_pago',p.metodo_pago,'estado',p.estado,'subtotal',p.subtotal,'costo_envio',p.costo_envio,'total',p.total,'guia',p.guia,'comprobante_path',p.comprobante_path,'reserva_hasta',p.reserva_hasta,'creado_en',p.creado_en,'costo_total',coalesce((SELECT sum(d.costo_unitario*d.cantidad) FROM public.felynx_pedido_detalle d WHERE d.pedido_id=p.id),0),'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('nombre',d.nombre_producto,'talla',d.talla,'color',d.color,'cantidad',d.cantidad,'precio',d.precio_unitario,'costo',d.costo_unitario)), '[]'::jsonb) FROM public.felynx_pedido_detalle d WHERE d.pedido_id=p.id),'historial',(SELECT coalesce(jsonb_agg(jsonb_build_object('estado',h.estado,'nota',h.nota,'fecha',h.creado_en) ORDER BY h.creado_en),'[]'::jsonb) FROM public.felynx_pedidos_historial h WHERE h.pedido_id=p.id)) ORDER BY p.creado_en DESC) FROM public.felynx_pedidos p WHERE (p_desde IS NULL OR p.creado_en >= p_desde::timestamp AT TIME ZONE 'America/Guatemala') AND (p_hasta IS NULL OR p.creado_en < (p_hasta+1)::timestamp AT TIME ZONE 'America/Guatemala') AND (p_estado IS NULL OR p.estado=p_estado)),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.felynx_actualizar_pedido(p_pedido uuid,p_estado text,p_guia text DEFAULT '')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE pedido public.felynx_pedidos%rowtype; linea record;
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  IF p_estado NOT IN ('Pendiente de pago','Pago confirmado','Preparando','Enviado','Entregado','Cancelado') OR length(coalesce(p_guia,''))>100 THEN RAISE EXCEPTION 'Estado o guía inválidos.'; END IF;
  SELECT * INTO pedido FROM public.felynx_pedidos WHERE id=p_pedido FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No se encontró el pedido.'; END IF;
  IF pedido.estado IN ('Cancelado','Entregado') THEN RAISE EXCEPTION 'Este pedido ya terminó y no puede cambiar de estado.'; END IF;
  IF p_estado='Pendiente de pago' AND pedido.estado<>'Pendiente de pago' THEN RAISE EXCEPTION 'No se puede regresar un pedido a pendiente de pago.'; END IF;
  IF p_estado='Pago confirmado' AND pedido.estado NOT IN ('Pendiente de pago','Pago confirmado') THEN RAISE EXCEPTION 'No se puede retroceder el estado del pedido.'; END IF;
  IF p_estado='Preparando' AND pedido.estado NOT IN ('Pago confirmado','Preparando') THEN RAISE EXCEPTION 'Confirma el pago antes de preparar.'; END IF;
  IF p_estado='Enviado' AND pedido.estado NOT IN ('Preparando','Enviado') THEN RAISE EXCEPTION 'Prepara el pedido antes de marcarlo enviado.'; END IF;
  IF p_estado='Entregado' AND pedido.envio='cargo_expreso' AND pedido.estado NOT IN ('Enviado','Entregado') THEN RAISE EXCEPTION 'Marca el pedido como enviado antes de entregarlo.'; END IF;
  IF p_estado='Entregado' AND pedido.envio='recoger_zona_fitness' AND pedido.estado NOT IN ('Preparando','Entregado') THEN RAISE EXCEPTION 'Prepara el pedido antes de marcarlo entregado.'; END IF;
  IF p_estado='Pago confirmado' AND pedido.estado='Pendiente de pago' THEN
    IF pedido.metodo_pago='deposito' AND pedido.comprobante_path IS NULL THEN RAISE EXCEPTION 'Revisa el comprobante antes de confirmar el pago.'; END IF;
    IF NOT pedido.reserva_activa OR pedido.reserva_hasta<=now() THEN RAISE EXCEPTION 'La reserva venció; no se puede confirmar este pedido.'; END IF;
    FOR linea IN SELECT variante_id,cantidad FROM public.felynx_pedido_detalle WHERE pedido_id=pedido.id LOOP
      UPDATE public.felynx_variantes SET reservada=greatest(0,reservada-linea.cantidad),existencia=existencia-linea.cantidad,actualizado_en=now() WHERE id=linea.variante_id;
      PERFORM public.felynx_actualizar_agotado((SELECT producto_id FROM public.felynx_variantes WHERE id=linea.variante_id));
    END LOOP;
    UPDATE public.felynx_pedidos SET reserva_activa=false,existencia_descontada=true WHERE id=pedido.id;
  ELSIF p_estado='Cancelado' THEN
    IF pedido.estado IN ('Enviado','Entregado') THEN RAISE EXCEPTION 'No se puede cancelar un pedido enviado.'; END IF;
    FOR linea IN SELECT variante_id,cantidad FROM public.felynx_pedido_detalle WHERE pedido_id=pedido.id LOOP
      IF pedido.reserva_activa THEN UPDATE public.felynx_variantes SET reservada=greatest(0,reservada-linea.cantidad),actualizado_en=now() WHERE id=linea.variante_id;
      ELSIF pedido.existencia_descontada THEN UPDATE public.felynx_variantes SET existencia=existencia+linea.cantidad,actualizado_en=now() WHERE id=linea.variante_id; END IF;
      PERFORM public.felynx_actualizar_agotado((SELECT producto_id FROM public.felynx_variantes WHERE id=linea.variante_id));
    END LOOP;
    UPDATE public.felynx_pedidos SET reserva_activa=false,existencia_descontada=false WHERE id=pedido.id;
  END IF;
  IF p_estado='Enviado' AND length(btrim(coalesce(p_guia,'')))=0 AND pedido.envio='cargo_expreso' THEN RAISE EXCEPTION 'Guarda el número de guía antes de marcar el envío.'; END IF;
  UPDATE public.felynx_pedidos SET estado=p_estado,guia=coalesce(nullif(btrim(p_guia),''),guia),actualizado_en=now() WHERE id=pedido.id;
  INSERT INTO public.felynx_pedidos_historial(pedido_id,estado,usuario_id) VALUES(pedido.id,p_estado,auth.uid());
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.felynx_admin_ventas(p_desde date DEFAULT NULL,p_hasta date DEFAULT NULL,p_metodo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(registro ORDER BY fecha DESC)
    FROM (
      SELECT jsonb_build_object('id',v.id,'fecha',v.creada_en,'turno_id',v.turno_id,'instructor_id',v.instructor_id,
        'instructor',(SELECT nombre_completo FROM public.perfiles WHERE id=v.instructor_id),'metodo_pago',v.metodo_pago,
        'total',v.total,'subtotal',v.total,'costo_total',coalesce((SELECT sum(d.costo_unitario*d.cantidad) FROM public.felynx_ventas_detalle d WHERE d.venta_id=v.id),0),
        'origen','Venta de instructor','numero_pedido',NULL,'estado',NULL,
        'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('nombre',d.nombre_producto,'talla',d.talla,'color',d.color,'cantidad',d.cantidad,'precio',d.precio_unitario,'costo',d.costo_unitario)),'[]'::jsonb) FROM public.felynx_ventas_detalle d WHERE d.venta_id=v.id)
      ) AS registro,v.creada_en AS fecha
      FROM public.felynx_ventas v
      WHERE (p_desde IS NULL OR v.creada_en >= p_desde::timestamp AT TIME ZONE 'America/Guatemala')
        AND (p_hasta IS NULL OR v.creada_en < (p_hasta+1)::timestamp AT TIME ZONE 'America/Guatemala')
        AND (p_metodo IS NULL OR v.metodo_pago=p_metodo)
      UNION ALL
      SELECT jsonb_build_object('id',p.id,'fecha',p.creado_en,'turno_id',NULL,'instructor_id',NULL,'instructor',NULL,
        'metodo_pago',CASE p.metodo_pago WHEN 'deposito' THEN 'Depósito' ELSE 'Coordinar pago' END,
        'total',p.total,'subtotal',p.subtotal,'costo_total',coalesce((SELECT sum(d.costo_unitario*d.cantidad) FROM public.felynx_pedido_detalle d WHERE d.pedido_id=p.id),0),
        'origen','Pedido en línea','numero_pedido',p.numero,'estado',p.estado,
        'items',(SELECT coalesce(jsonb_agg(jsonb_build_object('nombre',d.nombre_producto,'talla',d.talla,'color',d.color,'cantidad',d.cantidad,'precio',d.precio_unitario,'costo',d.costo_unitario)),'[]'::jsonb) FROM public.felynx_pedido_detalle d WHERE d.pedido_id=p.id)
      ) AS registro,p.creado_en AS fecha
      FROM public.felynx_pedidos p
      WHERE p.existencia_descontada
        AND (p_desde IS NULL OR p.creado_en >= p_desde::timestamp AT TIME ZONE 'America/Guatemala')
        AND (p_hasta IS NULL OR p.creado_en < (p_hasta+1)::timestamp AT TIME ZONE 'America/Guatemala')
        AND (p_metodo IS NULL OR CASE p.metodo_pago WHEN 'deposito' THEN 'Depósito' ELSE 'Coordinar pago' END=p_metodo)
    ) registros
  ),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.felynx_guardar_configuracion(p_whatsapp text,p_cuentas jsonb)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  IF length(coalesce(p_whatsapp,''))>24 OR jsonb_typeof(coalesce(p_cuentas,'[]'::jsonb))<>'array' OR length(p_cuentas::text)>5000 THEN RAISE EXCEPTION 'Configuración no válida.'; END IF;
  UPDATE public.felynx_configuracion SET whatsapp=btrim(coalesce(p_whatsapp,'')),cuentas_deposito=coalesce(p_cuentas,'[]'::jsonb),actualizado_en=now() WHERE id=true;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.felynx_admin_resumen()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE desde timestamptz := date_trunc('month',now() AT TIME ZONE 'America/Guatemala') AT TIME ZONE 'America/Guatemala';
BEGIN
  IF NOT public.felynx_es_propietaria() THEN RAISE EXCEPTION 'Solo la propietaria de Felynx.'; END IF;
  RETURN jsonb_build_object(
    'pedidos_ventas',coalesce((SELECT sum(subtotal) FROM public.felynx_pedidos WHERE existencia_descontada AND creado_en>=desde),0),
    'pedidos_costos',coalesce((SELECT sum(d.costo_unitario*d.cantidad) FROM public.felynx_pedido_detalle d JOIN public.felynx_pedidos p ON p.id=d.pedido_id WHERE p.existencia_descontada AND p.creado_en>=desde),0),
    'instructor_ventas',coalesce((SELECT sum(total) FROM public.felynx_ventas WHERE creada_en>=desde),0),
    'instructor_costos',coalesce((SELECT sum(d.costo_unitario*d.cantidad) FROM public.felynx_ventas_detalle d JOIN public.felynx_ventas v ON v.id=d.venta_id WHERE v.creada_en>=desde),0),
    'pendientes',coalesce((SELECT count(*) FROM public.felynx_pedidos WHERE estado='Pendiente de pago'),0));
END $$;

REVOKE ALL ON FUNCTION public.felynx_actualizar_agotado(uuid),public.felynx_catalogo_publico(),public.felynx_configuracion_publica(),public.felynx_crear_pedido(uuid,text,text,text,text,text,text,text,text,jsonb),public.felynx_adjuntar_comprobante(uuid,text),public.felynx_expirar_pedidos(),public.felynx_catalogo_instructor(),public.felynx_registrar_venta(uuid,bigint,text,jsonb),public.felynx_ventas_instructor(),public.felynx_ventas_caja_admin(date),public.felynx_admin_productos(),public.felynx_guardar_producto(uuid,text,text,text,boolean,boolean,text[],jsonb),public.felynx_admin_pedidos(date,date,text),public.felynx_actualizar_pedido(uuid,text,text),public.felynx_admin_ventas(date,date,text),public.felynx_guardar_configuracion(text,jsonb),public.felynx_admin_resumen() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.felynx_catalogo_publico(),public.felynx_configuracion_publica(),public.felynx_crear_pedido(uuid,text,text,text,text,text,text,text,text,jsonb),public.felynx_adjuntar_comprobante(uuid,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.felynx_catalogo_instructor(),public.felynx_registrar_venta(uuid,bigint,text,jsonb),public.felynx_ventas_instructor() TO authenticated;
GRANT EXECUTE ON FUNCTION public.felynx_ventas_caja_admin(date),public.felynx_admin_productos(),public.felynx_guardar_producto(uuid,text,text,text,boolean,boolean,text[],jsonb),public.felynx_admin_pedidos(date,date,text),public.felynx_actualizar_pedido(uuid,text,text),public.felynx_admin_ventas(date,date,text),public.felynx_guardar_configuracion(text,jsonb),public.felynx_admin_resumen() TO authenticated;
REVOKE ALL ON FUNCTION public.felynx_actualizar_agotado(uuid),public.felynx_expirar_pedidos() FROM PUBLIC,anon,authenticated;

INSERT INTO storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
VALUES ('felynx-productos','felynx-productos',true,5242880,ARRAY['image/jpeg','image/png','image/webp']),
       ('felynx-comprobantes','felynx-comprobantes',false,5242880,ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO UPDATE SET public=excluded.public,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;
DROP POLICY IF EXISTS felynx_productos_publicos ON storage.objects;
CREATE POLICY felynx_productos_publicos ON storage.objects FOR SELECT TO anon,authenticated USING (bucket_id='felynx-productos');
DROP POLICY IF EXISTS felynx_productos_propietaria ON storage.objects;
CREATE POLICY felynx_productos_propietaria ON storage.objects FOR ALL TO authenticated USING (bucket_id='felynx-productos' AND public.felynx_es_propietaria()) WITH CHECK (bucket_id='felynx-productos' AND public.felynx_es_propietaria());
CREATE OR REPLACE FUNCTION public.felynx_comprobante_autorizado(p_nombre text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT array_length(storage.foldername(p_nombre),1)=1
    AND EXISTS (SELECT 1 FROM public.felynx_pedidos p WHERE p.id::text=(storage.foldername(p_nombre))[1]
      AND p.token_comprobante=storage.filename(p_nombre) AND p.metodo_pago='deposito'
      AND p.estado='Pendiente de pago' AND p.reserva_hasta>now())
$$;
REVOKE ALL ON FUNCTION public.felynx_comprobante_autorizado(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.felynx_comprobante_autorizado(text) TO anon,authenticated;
DROP POLICY IF EXISTS felynx_comprobante_subir ON storage.objects;
CREATE POLICY felynx_comprobante_subir ON storage.objects FOR INSERT TO anon,authenticated WITH CHECK (
  bucket_id='felynx-comprobantes' AND public.felynx_comprobante_autorizado(name)
);
DROP POLICY IF EXISTS felynx_comprobante_reemplazar ON storage.objects;
CREATE POLICY felynx_comprobante_reemplazar ON storage.objects FOR UPDATE TO anon,authenticated USING (
  bucket_id='felynx-comprobantes' AND public.felynx_comprobante_autorizado(name)
) WITH CHECK (bucket_id='felynx-comprobantes' AND public.felynx_comprobante_autorizado(name));
DROP POLICY IF EXISTS felynx_comprobante_propietaria ON storage.objects;
CREATE POLICY felynx_comprobante_propietaria ON storage.objects FOR SELECT TO authenticated USING (bucket_id='felynx-comprobantes' AND public.felynx_es_propietaria());

-- Restrictive policies ensure a wider pre-existing Storage policy cannot expose Felynx receipts.
DROP POLICY IF EXISTS felynx_restringir_lectura ON storage.objects;
CREATE POLICY felynx_restringir_lectura ON storage.objects AS RESTRICTIVE FOR SELECT TO anon,authenticated
USING (bucket_id NOT IN ('felynx-productos','felynx-comprobantes') OR bucket_id='felynx-productos' OR public.felynx_es_propietaria());
DROP POLICY IF EXISTS felynx_restringir_carga_productos ON storage.objects;
CREATE POLICY felynx_restringir_carga_productos ON storage.objects AS RESTRICTIVE FOR INSERT TO anon,authenticated
WITH CHECK (bucket_id<>'felynx-productos' OR public.felynx_es_propietaria());
DROP POLICY IF EXISTS felynx_restringir_carga_comprobantes ON storage.objects;
CREATE POLICY felynx_restringir_carga_comprobantes ON storage.objects AS RESTRICTIVE FOR INSERT TO anon,authenticated
WITH CHECK (bucket_id<>'felynx-comprobantes' OR public.felynx_comprobante_autorizado(name));
DROP POLICY IF EXISTS felynx_restringir_actualizacion_comprobantes ON storage.objects;
CREATE POLICY felynx_restringir_actualizacion_comprobantes ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon,authenticated
USING (bucket_id<>'felynx-comprobantes' OR public.felynx_comprobante_autorizado(name))
WITH CHECK (bucket_id<>'felynx-comprobantes' OR public.felynx_comprobante_autorizado(name));
DROP POLICY IF EXISTS felynx_restringir_actualizacion_productos ON storage.objects;
CREATE POLICY felynx_restringir_actualizacion_productos ON storage.objects AS RESTRICTIVE FOR UPDATE TO anon,authenticated
USING (bucket_id<>'felynx-productos' OR public.felynx_es_propietaria())
WITH CHECK (bucket_id<>'felynx-productos' OR public.felynx_es_propietaria());
DROP POLICY IF EXISTS felynx_restringir_borrado ON storage.objects;
CREATE POLICY felynx_restringir_borrado ON storage.objects AS RESTRICTIVE FOR DELETE TO anon,authenticated
USING (bucket_id NOT IN ('felynx-productos','felynx-comprobantes') OR public.felynx_es_propietaria());
SELECT cron.schedule('felynx-expirar-reservas','* * * * *','SELECT public.felynx_expirar_pedidos()');

NOTIFY pgrst, 'reload schema';
COMMIT;
