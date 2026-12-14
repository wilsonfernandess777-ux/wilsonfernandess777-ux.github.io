-- Tempo (segundos) que cada banner do início fica no ecrã antes de deslizar para o seguinte. 0 = não desliza.
alter table public.home_sections add column if not exists rotate_seconds integer not null default 6;
alter table public.home_sections drop constraint if exists home_sections_rotate_seconds_check;
alter table public.home_sections add constraint home_sections_rotate_seconds_check check (rotate_seconds between 0 and 120);
