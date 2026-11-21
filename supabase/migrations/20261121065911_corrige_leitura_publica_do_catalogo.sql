-- MOVA · Migração 5 · Correção: leitura pública do catálogo
-- Só adiciona. Não apaga nada.
--
-- Problema encontrado nos testes de segurança: as políticas de leitura do catálogo chamam
-- public.is_admin(), que consulta "admins". Como o papel anónimo (visitantes sem sessão) não tinha
-- permissão de leitura em "admins", a consulta falhava com "permission denied" e os visitantes não
-- conseguiam ver as categorias, lojas e produtos ativos.
--
-- Solução: dar permissão de SELECT em "admins" ao papel anónimo. Isto não expõe nada: a única
-- política de "admins" é para o papel "authenticated" e filtra pelo próprio utilizador, por isso o
-- papel anónimo recebe sempre zero linhas. A escrita continua impossível pela API.

grant select on table public.admins to anon;
