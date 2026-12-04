-- MOVA · Etapa 10c · Relógio automático (de minuto a minuto): novidades, festa e avisos programados
create extension if not exists pg_cron;
select cron.schedule('mova-automatico', '* * * * *', 'select private.run_automatic()');
