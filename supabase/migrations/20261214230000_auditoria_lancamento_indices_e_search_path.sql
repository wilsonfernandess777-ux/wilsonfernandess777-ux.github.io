-- Auditoria de lançamento (14/12/2026): avisos do Supabase (segurança e desempenho).
-- 1) A função do «preço fixo» passa a ter o caminho de procura fixo.
alter function public.products_lock_manual_price() set search_path = public;
-- 2) Índices nas chaves estrangeiras que ainda não tinham (consultas mais rápidas quando houver muitas encomendas/lojas).
create index if not exists orders_coupon_id_idx on public.orders (coupon_id);
create index if not exists scheduled_notifications_customer_id_idx on public.scheduled_notifications (customer_id);
create index if not exists stores_category2_id_idx on public.stores (category2_id);
