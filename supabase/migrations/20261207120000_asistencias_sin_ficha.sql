begin;
create table if not exists public.entradas_sin_ficha (
  asistencia_id bigint primary key references public.asistencias(id) on delete cascade,
  nombre text not null, instructor text not null, turno integer not null,
  creada timestamptz not null default now(), revisada timestamptz
);
alter table public.entradas_sin_ficha enable row level security;
revoke all on public.entradas_sin_ficha from public, anon, authenticated;
grant select,update(revisada) on public.entradas_sin_ficha to authenticated;
drop policy if exists administracion on public.entradas_sin_ficha;
create policy administracion on public.entradas_sin_ficha to authenticated
using (public.es_admin()) with check (public.es_admin());

create or replace function public.anotar_entrada_sin_ficha(p_turno bigint,p_nombre text)
returns void language plpgsql security definer set search_path = public as $$
declare
  nombre text := regexp_replace(trim(p_nombre),'[[:space:]]+',' ','g');
  clave text;
  entrada bigint;
  numero_turno integer;
  local_gt timestamp := now() at time zone 'America/Guatemala';
begin
  if not (coalesce(public.es_empleado_activo(),false) or coalesce(public.es_admin(),false)) then
    raise exception 'Cuenta sin autorización.';
  end if;
  if nombre is null or length(nombre)>120 or nombre not like '% %' then
    raise exception 'Escribe el nombre y apellido.';
  end if;
  select t.numero into numero_turno from public.turnos t
    join public.horario_turnos_para_fecha(local_gt::date) h on h.numero=t.numero
    where t.id=p_turno and t.fecha=local_gt::date and t.estado='abierto'
    and local_gt::time>=h.hora_inicio and local_gt::time<h.hora_fin for update of t;
  if not found then raise exception 'El turno ya terminó. Actualiza el panel.'; end if;
  clave := 'sin-ficha:' || p_turno || ':' || md5(lower(nombre));
  insert into public.asistencias(cliente_id,cliente_nombre,turno_id,instructor_id,fecha,clave_operacion,nota)
    values(clave,nombre,p_turno,auth.uid(),local_gt::date,clave,'Cliente pendiente de ficha')
    on conflict do nothing returning id into entrada;
  if entrada is null then raise exception 'Ya se anotó ese nombre en este turno.'; end if;
  insert into public.entradas_sin_ficha(asistencia_id,nombre,instructor,turno)
    select entrada,nombre,p.nombre_completo,numero_turno from public.perfiles p where p.id=auth.uid();
end;
$$;
revoke all on function public.anotar_entrada_sin_ficha(bigint,text) from public, anon;
grant execute on function public.anotar_entrada_sin_ficha(bigint,text) to authenticated;
commit;
