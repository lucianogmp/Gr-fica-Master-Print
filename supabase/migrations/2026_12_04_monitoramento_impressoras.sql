-- Monitoramento de Impressoras
create table public.impressoras (
  id uuid primary key default gen_random_uuid(),
  nome text not null,
  ip text,
  tipo text not null default 'jato' check (tipo in ('jato','laser','plotter')),
  nomes_windows text[] not null default '{}',
  ativo boolean not null default true,
  online boolean,
  status_codigo int,
  mensagem text,
  modelo text,
  contador_total bigint,
  suprimentos jsonb not null default '[]',
  ultima_leitura timestamptz,
  created_at timestamptz not null default now()
);

create table public.impressora_custos (
  impressora_id uuid primary key references public.impressoras(id) on delete cascade,
  custo_pagina numeric(12,4) not null default 0
);

create table public.impressora_leituras (
  impressora_id uuid not null references public.impressoras(id) on delete cascade,
  dia date not null,
  contador_inicio bigint not null,
  contador_fim bigint not null,
  primary key (impressora_id, dia)
);

create table public.impressoes (
  id bigint generated always as identity primary key,
  impressora_id uuid references public.impressoras(id) on delete set null,
  impressora_nome text not null,
  computador text not null,
  usuario text,
  documento text,
  paginas int,
  tamanho_bytes bigint,
  registro_id bigint not null,
  impresso_em timestamptz not null,
  unique (computador, registro_id, impresso_em)
);
create index impressoes_data_idx on public.impressoes (impresso_em desc);
create index impressoes_impressora_idx on public.impressoes (impressora_id);

create table public.impressora_computadores (
  computador text primary key,
  consulta_rede boolean not null default false,
  fila jsonb not null default '[]',
  versao text,
  ultima_comunicacao timestamptz not null default now()
);

-- guarda só o hash do token do coletor; sem policies = só service role / RPC
create table public.impressora_coletor_token (
  id int primary key default 1 check (id = 1),
  token_hash text not null,
  criado_em timestamptz not null default now()
);

alter table public.impressoras enable row level security;
alter table public.impressora_custos enable row level security;
alter table public.impressora_leituras enable row level security;
alter table public.impressoes enable row level security;
alter table public.impressora_computadores enable row level security;
alter table public.impressora_coletor_token enable row level security;

create policy impressoras_ver on public.impressoras for select to authenticated using (public.usuario_tem_permissao('/monitoramento-impressoras'));
create policy impressoras_dono on public.impressoras for all to authenticated using (public.get_my_role() = 'dono') with check (public.get_my_role() = 'dono');
create policy impressora_custos_dono on public.impressora_custos for all to authenticated using (public.get_my_role() = 'dono') with check (public.get_my_role() = 'dono');
create policy impressora_leituras_ver on public.impressora_leituras for select to authenticated using (public.usuario_tem_permissao('/monitoramento-impressoras'));
create policy impressoes_ver on public.impressoes for select to authenticated using (public.usuario_tem_permissao('/monitoramento-impressoras'));
create policy impressora_comp_ver on public.impressora_computadores for select to authenticated using (public.usuario_tem_permissao('/monitoramento-impressoras'));
create policy impressora_comp_dono on public.impressora_computadores for delete to authenticated using (public.get_my_role() = 'dono');

create or replace function public.gerar_token_coletor() returns text
language plpgsql security definer set search_path = public, extensions as $$
declare v text;
begin
  if public.get_my_role() <> 'dono' then raise exception 'Apenas o dono pode gerar o código do coletor.'; end if;
  v := encode(gen_random_bytes(24), 'hex');
  insert into impressora_coletor_token (id, token_hash) values (1, encode(digest(v, 'sha256'), 'hex'))
  on conflict (id) do update set token_hash = excluded.token_hash, criado_em = now();
  return v;
end $$;
revoke execute on function public.gerar_token_coletor() from public, anon;
grant execute on function public.gerar_token_coletor() to authenticated;

insert into public.rota_permissoes_padrao (rota, role) values ('/monitoramento-impressoras', 'dono') on conflict do nothing;

insert into public.impressoras (nome, ip, tipo, nomes_windows) values
  ('Konica Minolta bizhub C258', '192.168.1.64', 'laser', '{"KONICA MINOLTA C258"}'),
  ('Epson WF-C5810', '192.168.1.250', 'jato', '{"EPSON WF-C5810 Series"}'),
  ('Epson SureColor T3170', null, 'plotter', '{"EPSON SC-T3170 Series"}'),
  ('Epson L14150', null, 'jato', '{"EPSON L14150 Series"}');
