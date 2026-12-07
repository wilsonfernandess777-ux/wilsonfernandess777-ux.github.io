-- MOVA · Zerar os dados de teste antes do lançamento (executado a 7 Dez 2026 por pedido do dono).
-- NÃO é uma migração: não corre sozinho. Apaga pedidos, pagamentos, clientes, lojas, produtos, entregadores, cupões e avisos.
-- Mantém: administradores, métodos de pagamento, definições da Kambatime, categorias, secções do Início, ajuda, páginas legais,
-- avisos programados, tema, frete e a loja interna «MOVA». Irreversível: só correr de propósito.

delete from public.orders;                       -- cascata: itens, pagamentos, resgates de cupão, avaliações
delete from public.notifications;
delete from public.notification_campaigns;
delete from public.coupon_attempts;
delete from public.coupons;                      -- cascata: público do cupão
delete from public.promotions;
delete from public.products;                     -- cascata: opções e favoritos
delete from public.stores where not is_house;    -- cascata: menus
delete from public.couriers;
delete from public.gateway_events;
delete from public.email_codes;
delete from public.email_log;
delete from public.ai_usage;
delete from public.customers;
delete from auth.users where id not in (select user_id from public.admins);   -- cascata: sessões e dispositivos de avisos dos clientes
update public.scheduled_notifications set link = 'Main.dc.html', last_recipients = 0 where link like 'Restaurante.dc.html?loja=%';
select setval('public.order_code_seq', 1000, true);   -- a primeira encomenda real será MV-1001
