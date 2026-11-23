-- MOVA · Finalização de compra · Correção: validação dos endereços (webhook e banners)
-- Problema encontrado nos testes: o Postgres limita as repetições em expressões regulares a 255, por isso
-- '{4,1000}' dava "invalid repetition count(s)" ao guardar. As regras passam a usar o comprimento do texto.
-- Também passa a recusar redes privadas 172.16–31.x e 100.64.x no webhook.

alter table public.app_settings drop constraint if exists app_settings_webhook_url_check;
alter table public.app_settings add constraint app_settings_webhook_url_check check (
  webhook_url is null or (
    char_length(webhook_url) between 12 and 1000
    and webhook_url ~ '^https://[^[:space:]]+$'
    and webhook_url !~* '^https://(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2[0-9]|3[01])\.|100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.|0\.|\[)'));

alter table public.promotions drop constraint if exists promotions_target_url_https;
alter table public.promotions add constraint promotions_target_url_https check (
  target_url is null or (char_length(target_url) between 12 and 500 and target_url ~ '^https://[^[:space:]]+$'));
