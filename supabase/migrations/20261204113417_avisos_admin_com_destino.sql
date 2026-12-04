-- MOVA · Etapa 10c · Os avisos do administrador passam a ter destino no painel (encomenda, clientes, avaliações)
alter table public.notifications drop constraint notifications_link_check;
alter table public.notifications add constraint notifications_link_check check (
  link is null
  or link = any (array['Main.dc.html', 'Pedidos.dc.html', 'favoritos.html', 'Carrinho.dc.html'])
  or link ~ '^(Restaurante\.dc\.html\?loja|Produto\.dc\.html\?produto)=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  or link ~ '^admin/(#[a-z]+(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?)?$');

create or replace function private.notify_admins(p_title text, p_body text, p_order uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, title, body, order_id, link)
  select a.user_id, p_title, p_body, p_order,
         case
           when p_title like 'Novo cliente%'   then 'admin/#clientes'
           when p_title like 'Nova avaliação%' then 'admin/#avaliacoes'
           when p_order is not null            then 'admin/#encomendas/' || p_order
           else 'admin/'
         end
    from public.admins a;
$$;
