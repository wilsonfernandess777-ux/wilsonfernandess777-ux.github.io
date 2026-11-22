-- Acrescenta "paid" (número de pagamentos confirmados) à visão geral, para o valor médio ser receita confirmada / pagamentos confirmados.
-- Só substitui a função (sem apagar dados). Continua SECURITY INVOKER: respeita o RLS e devolve null a quem não é administrador.
create or replace function public.admin_overview()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select case when public.is_admin() then jsonb_build_object(
    'orders',    (select count(*) from public.orders),
    'pending',   (select count(*) from public.orders where status = 'pending'),
    'stores',    (select count(*) from public.stores),
    'customers', (select count(*) from public.customers),
    'couriers',  (select count(*) from public.couriers),
    'revenue',   (select coalesce(sum(amount), 0) from public.payments where status = 'confirmed'),
    'paid',      (select count(*) from public.payments where status = 'confirmed'),
    'week',      (select jsonb_agg(w.c order by w.d)
                  from (select g.d::date as d,
                               (select count(*) from public.orders o
                                 where (o.created_at at time zone 'Africa/Luanda')::date = g.d::date) as c
                          from generate_series(((now() at time zone 'Africa/Luanda')::date - 6)::timestamp,
                                               (now() at time zone 'Africa/Luanda')::date::timestamp,
                                               interval '1 day') as g(d)) w)
  ) else null end;
$$;

revoke execute on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;
