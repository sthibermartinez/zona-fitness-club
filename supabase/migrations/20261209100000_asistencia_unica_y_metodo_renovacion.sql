begin;

-- Impide que una persona registre dos asistencias en la misma fecha, incluso
-- si dos instructores intentan hacerlo al mismo tiempo desde distintos equipos.
create or replace function public.impedir_asistencia_repetida()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.cliente_id is null or new.fecha is null then
    return new;
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(new.fecha::text || ':' || new.cliente_id, 0)
  );

  if exists (
    select 1
    from public.asistencias a
    where a.fecha = new.fecha
      and a.cliente_id = new.cliente_id
      and a.id is distinct from new.id
  ) then
    raise exception using
      errcode = 'P0001',
      message = 'Ya tiene registrada una asistencia hoy.';
  end if;
  return new;
end;
$$;

revoke all on function public.impedir_asistencia_repetida() from public, anon, authenticated;
drop trigger if exists asistencias_impedir_repetidas on public.asistencias;
create trigger asistencias_impedir_repetidas
before insert or update of cliente_id, fecha on public.asistencias
for each row execute function public.impedir_asistencia_repetida();

-- Las renovaciones hechas por instructores también guardan el método elegido.
do $$
declare
  firma regprocedure := 'public.renovar_en_recepcion(text,text,boolean,bigint,uuid,jsonb,text,text,text,text,uuid,boolean)'::regprocedure;
  definicion text;
  actualizada text;
begin
  definicion := pg_get_functiondef(firma);
  actualizada := regexp_replace(
    definicion,
    'OR[[:space:]]*\(NOT alta AND metodo <> ''Efectivo''\)',
    '',
    'g'
  );
  if actualizada = definicion then
    raise exception 'No se encontró la validación de método de pago esperada en renovar_en_recepcion. No se aplicó la actualización.';
  end if;
  execute actualizada;
end;
$$;

notify pgrst, 'reload schema';
commit;
