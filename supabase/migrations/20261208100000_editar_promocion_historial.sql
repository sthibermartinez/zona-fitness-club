begin;
create or replace function public.editar_promocion_historial(
  p_cliente text,p_venta uuid,p_promocion text,p_registro_anterior jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  titular uuid:=auth.uid();
  directorio jsonb;
  fila public.zona_fitness_datos%rowtype;
  cliente jsonb;
  historial jsonb;
  registro_nuevo jsonb;
  promo jsonb;
  posicion integer;
  indice integer;
  linea_objetivo integer;
  inicio date;
  fin date;
  vence_anterior date;
  total_nuevo numeric;
  recibo public.renovaciones_recepcion%rowtype;
begin
  if not coalesce(public.es_admin(),false) then raise exception 'Solo Administración puede editar el historial.'; end if;
  if nullif(trim(p_promocion),'') is null then raise exception 'Selecciona la promoción navideña.'; end if;
  select z.* into fila from public.zona_fitness_datos z join public.perfiles p on p.id=z.user_id
   where p.rol='admin' order by p.creado_en,p.id limit 1 for update of z;
  if not found then raise exception 'No se encontró el directorio.'; end if;
  select c.value,(c.ordinality-1)::integer into cliente,posicion
    from jsonb_array_elements(coalesce(fila.clientes,'[]'::jsonb)) with ordinality c(value,ordinality)
    where c.value->>'id'=p_cliente ;
  if not found then raise exception 'No se encontró el cliente.'; end if;
  historial:=coalesce(cliente->'historialMembresias','[]'::jsonb);
  indice:=jsonb_array_length(historial)-1;
  if indice<0 then raise exception 'El historial está vacío.'; end if;
  registro_nuevo:=historial->indice;
  if registro_nuevo->>'ventaId' is distinct from p_venta::text or registro_nuevo is distinct from p_registro_anterior
    then raise exception 'El historial cambió. Actualiza la página y vuelve a intentar.'; end if;
  if registro_nuevo->>'tipo' not in ('Mensual','Paquete navideño · 3 meses')
     or registro_nuevo->>'modalidad' not in ('Renovación en recepción','Pago anticipado','Paquete pagado','Renovación normal')
     then raise exception 'Solo se puede corregir la promoción del pago más reciente.'; end if;
  select value into promo from jsonb_array_elements(coalesce(fila.promociones,'[]'::jsonb))
   where value->>'nombre'=p_promocion and value->>'aplicaA'='Paquete navideño · 3 meses' limit 1;
  if promo is null then raise exception 'No se encontró esa promoción navideña.'; end if;
  select * into recibo from public.renovaciones_recepcion where id=p_venta and cliente_id=p_cliente for update;
  if not found then raise exception 'No se encontró el recibo de este pago.'; end if;
  inicio:=(registro_nuevo->>'fechaInicio')::date;
  fin:=(inicio+interval '3 months')::date;
  if indice>0 then vence_anterior:=nullif(historial->(indice-1)->>'fechaFin','')::date; end if;
  select linea into linea_objetivo from public.ventas_detalle
   where venta_id=p_venta and concepto<>'Inscripción' order by linea limit 1 for update;
  if not found then raise exception 'No se encontró el concepto de membresía en la venta.'; end if;
  update public.ventas_detalle set concepto='Paquete navideño · 3 meses',nombre='Paquete navideño · 3 meses',precio_unitario=480
   where venta_id=p_venta and linea=linea_objetivo;
  select sum(subtotal) into total_nuevo from public.ventas_detalle where venta_id=p_venta;
  update public.ventas set total=total_nuevo where id=p_venta;
  registro_nuevo:= (registro_nuevo-'diaCobro'-'pagoAnticipado') || jsonb_build_object(
    'tipo','Paquete navideño · 3 meses','promocion',p_promocion,'precio',480,
    'fechaInicio',inicio,'fechaFin',fin,
    'vigenciaAnteriorHasta',case when inicio>(now() at time zone 'America/Guatemala')::date then vence_anterior else null end);
  historial:=jsonb_set(historial,array[indice::text],registro_nuevo);
  cliente:=cliente||jsonb_build_object('tipo','Paquete navideño · 3 meses','promocion',p_promocion,
    'precio',480,'fechaInicio',inicio,'vencimiento',fin,'historialMembresias',historial,
    'vigenciaAnteriorHasta',case when inicio>(now() at time zone 'America/Guatemala')::date then vence_anterior else null end);
  recibo.registro:=registro_nuevo;
  recibo.recibo_enviado_en:=null;
  update public.renovaciones_recepcion set registro=registro_nuevo,recibo_enviado_en=null where id=p_venta;
  update public.zona_fitness_datos set clientes=jsonb_set(fila.clientes,array[posicion::text],cliente),updated_at=now() where user_id=fila.user_id;
  return jsonb_build_object('cliente',cliente,'registro',registro_nuevo,'total',total_nuevo);
end;
$$;
revoke all on function public.editar_promocion_historial(text,uuid,text,jsonb) from public,anon;
grant execute on function public.editar_promocion_historial(text,uuid,text,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;

CREATE OR REPLACE FUNCTION public.proteger_renovaciones_recepcion()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $$
DECLARE
  anterior jsonb;
  nuevo jsonb;
  i integer;
  anteriores jsonb;
  entrantes jsonb;
  ficha jsonb;
BEGIN
  IF NEW.clientes IS NOT DISTINCT FROM OLD.clientes OR jsonb_typeof(NEW.clientes) IS DISTINCT FROM 'array' THEN RETURN NEW; END IF;
  FOR anterior IN SELECT value FROM jsonb_array_elements(coalesce(OLD.clientes::jsonb,'[]'::jsonb)) LOOP
    anteriores := coalesce(anterior->'historialMembresias','[]'::jsonb);
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(anteriores) h WHERE h ? 'ventaId') THEN CONTINUE; END IF;
    SELECT e.value, (e.ordinality - 1)::int INTO nuevo, i
      FROM jsonb_array_elements(NEW.clientes::jsonb) WITH ORDINALITY e(value,ordinality)
      WHERE e.value->>'id' = anterior->>'id';
    IF NOT FOUND THEN
      IF anterior->>'archivado' = 'true' OR EXISTS (SELECT 1 FROM jsonb_array_elements(anteriores) h WHERE h ? 'ventaId' AND h->>'modalidad' = 'Inscripción inicial') THEN
        NEW.clientes := NEW.clientes || jsonb_build_array(anterior);
        CONTINUE;
      END IF;
      RAISE EXCEPTION 'Este cliente tiene cobros vinculados a recepción. Conserva su ficha e historial.';
    END IF;
    entrantes := coalesce(nuevo->'historialMembresias','[]'::jsonb);
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(anteriores) h WHERE h ? 'ventaId'
      AND NOT entrantes @> jsonb_build_array(h)
      AND NOT EXISTS (
        SELECT 1 FROM public.renovaciones_recepcion r
        WHERE r.id::text = h->>'ventaId' AND r.directorio = OLD.user_id AND r.cliente_id = anterior->>'id'
          AND entrantes @> jsonb_build_array(r.registro)
          AND (r.registro - ARRAY['fechaInicio','fechaFin','diaCobro','vigenciaAnteriorHasta','pagoAnticipado','tipo','precio','promocion']) = (h - ARRAY['fechaInicio','fechaFin','diaCobro','vigenciaAnteriorHasta','pagoAnticipado','tipo','precio','promocion'])
      )) THEN
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(entrantes) h WHERE NOT anteriores @> jsonb_build_array(h)
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(anteriores) a WHERE h ? 'ventaId'
            AND (a - ARRAY['fechaInicio','fechaFin','diaCobro','vigenciaAnteriorHasta','pagoAnticipado','tipo','precio','promocion']) = (h - ARRAY['fechaInicio','fechaFin','diaCobro','vigenciaAnteriorHasta','pagoAnticipado','tipo','precio','promocion'])
        )) THEN
        RAISE EXCEPTION 'Se registró un pago desde recepción. Recarga la ficha antes de editar su membresía.';
      END IF;
      nuevo := anterior || (nuevo - ARRAY['tipo','precio','promocion','metodoPago','fechaInicio','vencimiento','vigenciaAnteriorHasta','historialMembresias','activo','archivado','inactivoDesde']);
      NEW.clientes := jsonb_set(NEW.clientes::jsonb, ARRAY[i::text], nuevo);
    END IF;
  END LOOP;
  FOR ficha IN SELECT value FROM jsonb_array_elements(NEW.clientes) LOOP
    IF ficha->>'archivado' = 'true' OR coalesce(btrim(ficha->>'telefono'),'') = '' THEN CONTINUE; END IF;
    -- Las fichas previas que conservan su teléfono no bloquean cambios ajenos.
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(OLD.clientes,'[]'::jsonb)) c
        WHERE c->>'id' = ficha->>'id' AND c->>'archivado' IS DISTINCT FROM 'true'
          AND btrim(c->>'telefono') = btrim(ficha->>'telefono')) THEN CONTINUE; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.clientes) c
        WHERE c->>'id' <> ficha->>'id' AND c->>'archivado' IS DISTINCT FROM 'true'
          AND btrim(c->>'telefono') = btrim(ficha->>'telefono')) THEN
      RAISE EXCEPTION 'El teléfono ya pertenece a otra ficha del directorio.';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

