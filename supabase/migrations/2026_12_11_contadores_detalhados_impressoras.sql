alter table public.impressoras
  add column if not exists mapa_contadores jsonb not null default '{}',
  add column if not exists contadores jsonb not null default '{}',
  add column if not exists snmp_dump jsonb,
  add column if not exists snmp_dump_ant jsonb,
  add column if not exists snmp_dump_em timestamptz;
alter table public.impressora_leituras
  add column if not exists det_inicio jsonb,
  add column if not exists det_fim jsonb;
