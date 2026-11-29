-- MOVA · Etapa 8a · localização do cliente visível no admin, «Quem somos» na Ajuda.
-- Não apaga dados. O cliente só guarda a localização depois de a autorizar no telemóvel (ecrã «Onde entregamos»).

-- 1) Quando a localização de entrega do cliente foi atualizada (para o admin saber se é recente).
alter table public.customers add column if not exists delivery_updated_at timestamptz;

create or replace function public.customers_touch_delivery() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.delivery_lat is distinct from old.delivery_lat or new.delivery_lng is distinct from old.delivery_lng then
    new.delivery_updated_at := case when new.delivery_lat is null then null else now() end;
  end if;
  return new;
end $$;

drop trigger if exists customers_touch_delivery on public.customers;
create trigger customers_touch_delivery before update on public.customers
  for each row execute function public.customers_touch_delivery();

-- 2) A lista/ficha de clientes do admin passa a trazer a localização de entrega (só administradores chamam esta função).
create or replace function public.admin_customers(p_search text default null, p_sort text default 'recent', p_limit integer default 100, p_offset integer default 0)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_q text := nullif(btrim(left(coalesce(p_search, ''), 60)), '');
begin
  if not public.is_admin() then
    raise exception 'Sem permissão.' using errcode = '42501';
  end if;
  return coalesce((
    with agg as (
      select c.id, c.full_name, c.phone, c.email, c.address, c.avatar_path, c.created_at,
             c.delivery_reference, c.delivery_lat, c.delivery_lng, c.delivery_accuracy_m, c.delivery_updated_at,
             (u.banned_until is not null and u.banned_until > now())                   as blocked,
             count(o.id) filter (where o.status <> 'cancelled')                         as orders_count,
             coalesce(sum(o.total) filter (where o.status <> 'cancelled' and pd.paid), 0) as paid_total,
             max(o.created_at)                                                          as last_order_at
        from public.customers c
        left join auth.users u on u.id = c.id
        left join public.orders o on o.customer_id = c.id
        left join lateral (
          select exists (select 1 from public.payments pp where pp.order_id = o.id and pp.status = 'confirmed') as paid
        ) pd on true
       where v_q is null
          or c.full_name ilike '%' || v_q || '%'
          or c.phone ilike '%' || v_q || '%'
          or coalesce(c.email, '') ilike '%' || v_q || '%'
       group by c.id, u.banned_until
    ), ranked as (
      select a.*, row_number() over (
               order by case when p_sort = 'top' then a.paid_total end desc nulls last, a.created_at desc) as rk
        from agg a
    )
    select jsonb_agg(to_jsonb(r) - 'rk' order by r.rk)
      from (select * from ranked order by rk
             limit least(greatest(coalesce(p_limit, 100), 1), 500) offset greatest(coalesce(p_offset, 0), 0)) r
  ), '[]'::jsonb);
end;
$$;

-- 3) «Quem somos» no fundo do ecrã Ajuda: o administrador preenche; começa vazio e só aparece se tiver texto.
alter table public.help_info
  add column if not exists about_title text check (about_title is null or char_length(about_title) <= 80),
  add column if not exists about_text  text check (about_text  is null or char_length(about_text)  <= 2000);
