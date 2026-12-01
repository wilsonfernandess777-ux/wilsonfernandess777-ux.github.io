-- MOVA · Etapa 8c — Relatórios do painel (vendas, pedidos, lojas, produtos, entregadores) para um período.
-- Só lê. SECURITY INVOKER: respeita o RLS e devolve null a quem não é administrador (como admin_overview).
-- Dias contados à hora de Luanda. «Receita» = pagamentos CONFIRMADOS de pedidos feitos no período.
create or replace function public.admin_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  r jsonb;
begin
  if not public.is_admin() then
    return null;
  end if;
  if p_from is null or p_to is null or p_to < p_from then
    raise exception 'Período inválido: a data final tem de ser igual ou depois da inicial.';
  end if;
  if p_to - p_from > 366 then
    raise exception 'O período máximo é de um ano.';
  end if;

  with o as (
    select x.*, (x.created_at at time zone 'Africa/Luanda')::date as d
      from public.orders x
     where (x.created_at at time zone 'Africa/Luanda')::date between p_from and p_to
  ), pd as (
    select p.order_id, p.method, p.amount
      from public.payments p
      join o on o.id = p.order_id
     where p.status = 'confirmed'
  )
  select jsonb_build_object(
    'from', p_from,
    'to', p_to,
    'orders', (select count(*) from o),
    'by_status', (select coalesce(jsonb_object_agg(s.status, s.n), '{}'::jsonb)
                    from (select status, count(*) as n from o group by status) s),
    'revenue', (select coalesce(sum(amount), 0) from pd),
    'paid', (select count(distinct order_id) from pd),
    'fees', (select coalesce(sum(o.delivery_fee), 0) from o where o.id in (select order_id from pd)),
    'new_customers', (select count(*) from public.customers c
                       where (c.created_at at time zone 'Africa/Luanda')::date between p_from and p_to),
    'days', (select jsonb_agg(jsonb_build_object(
                       'd', g.d::date,
                       'orders', (select count(*) from o where o.d = g.d::date),
                       'revenue', (select coalesce(sum(pd.amount), 0) from pd join o on o.id = pd.order_id where o.d = g.d::date)
                     ) order by g.d)
               from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') as g(d)),
    'stores', (select coalesce(jsonb_agg(to_jsonb(t) order by t.orders desc, t.revenue desc, t.name), '[]'::jsonb)
                 from (select s.id, s.name,
                              count(distinct o.id) filter (where o.status <> 'cancelled') as orders,
                              coalesce(sum(pd.amount), 0) as revenue
                         from o
                         join public.stores s on s.id = o.store_id
                         left join pd on pd.order_id = o.id
                        group by s.id, s.name
                        order by 3 desc, 4 desc, s.name
                        limit 10) t),
    'products', (select coalesce(jsonb_agg(to_jsonb(t) order by t.qty desc, t.name), '[]'::jsonb)
                   from (select i.product_name as name, sum(i.quantity)::int as qty, count(distinct i.order_id) as orders
                           from public.order_items i
                           join o on o.id = i.order_id
                          where o.status <> 'cancelled'
                          group by i.product_name
                          order by 2 desc, 1
                          limit 10) t),
    'methods', (select coalesce(jsonb_agg(to_jsonb(t) order by t.amount desc, t.method), '[]'::jsonb)
                  from (select method, count(*) as n, coalesce(sum(amount), 0) as amount from pd group by method) t),
    'couriers', (select coalesce(jsonb_agg(to_jsonb(t) order by t.deliveries desc, t.name), '[]'::jsonb)
                   from (select c.id, c.full_name as name, count(*) as deliveries
                           from o
                           join public.couriers c on c.id = o.courier_id
                          where o.status = 'delivered'
                          group by c.id, c.full_name
                          order by 3 desc, 2
                          limit 10) t)
  ) into r;
  return r;
end;
$$;

revoke execute on function public.admin_report(date, date) from public, anon;
grant execute on function public.admin_report(date, date) to authenticated;
