-- MOVA · Etapa 8c — registo de uso da IA do painel (só para limitar abusos e custos).
-- A função admin-ai (Edge Function) escreve aqui com a chave de serviço. Ninguém mais lê nem escreve:
-- RLS ligado e SEM políticas = fechado para a app e para o painel.
create table if not exists public.ai_usage (
  id         bigint generated always as identity primary key,
  admin_id   uuid not null,
  task       text not null,
  created_at timestamptz not null default now()
);
create index if not exists ai_usage_admin_time on public.ai_usage (admin_id, created_at desc);
alter table public.ai_usage enable row level security;
revoke all on public.ai_usage from anon, authenticated;
comment on table public.ai_usage is 'Uso da IA do painel (limite por hora). Só a Edge Function admin-ai acede (chave de serviço).';
