-- Instalação e Deslocamento: parâmetros (Gestão de Custos) + item "Instalação externa"
alter table public.configuracoes
  add column if not exists inst_remuneracao_mensal numeric not null default 2000,
  add column if not exists inst_dias_mes numeric not null default 10,
  add column if not exists inst_horas_dia numeric not null default 4,
  add column if not exists inst_margem_pct numeric not null default 60,
  add column if not exists inst_bike_ate_2km numeric not null default 10,
  add column if not exists inst_bike_ate_4km numeric not null default 15,
  add column if not exists inst_bike_ate_7km numeric not null default 20,
  add column if not exists inst_carro_consumo_kml numeric not null default 10,
  add column if not exists inst_combustivel_litro numeric not null default 7,
  add column if not exists inst_valor_hora_viagem numeric not null default 0,
  add column if not exists inst_minimo_chamado numeric not null default 40;

alter table public.configuracoes
  add column if not exists inst_custo_hora numeric generated always as
    (inst_remuneracao_mensal / nullif(inst_dias_mes * inst_horas_dia, 0)) stored,
  add column if not exists inst_preco_hora numeric generated always as
    ((inst_remuneracao_mensal / nullif(inst_dias_mes * inst_horas_dia, 0)) / nullif(1 - inst_margem_pct / 100, 0)) stored;

alter table public.orcamento_itens add column if not exists detalhe_instalacao jsonb;
alter table public.venda_itens     add column if not exists detalhe_instalacao jsonb;

alter table public.orcamento_itens drop constraint if exists orcamento_itens_tipo_calculo_check;
alter table public.orcamento_itens add constraint orcamento_itens_tipo_calculo_check
  check (tipo_calculo = any (array['metro','metro_manual','folha','livre','placa','instalacao']));

-- vendedor recebe só preço/hora e taxas (sem remuneração, custo/hora nem margem)
create or replace function public.obter_config_comercial()
 returns jsonb language sql stable security definer set search_path to 'public' as $function$
  select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb)
  from (select * from public.configuracoes limit 1) c,
       lateral jsonb_each(to_jsonb(c)) e
  where e.key = any (array[
    'empresa_nome', 'empresa_razao_social', 'empresa_cnpj', 'empresa_ie', 'empresa_telefone',
    'empresa_whatsapp', 'empresa_email', 'empresa_site', 'empresa_endereco', 'empresa_logo_url',
    'empresa_rodape',
    'orc_validade_dias', 'orc_obs_padrao', 'orc_garantia', 'orc_rodape', 'mensagem_whatsapp_orcamento',
    'layout_impressao_venda', 'layout_impressao_orcamento', 'layout_impressao_catalogo',
    'sistema_logo_url', 'sistema_logo_url_dark', 'tema_modo',
    'formas_pagamento',
    'inst_preco_hora', 'inst_bike_ate_2km', 'inst_bike_ate_4km', 'inst_bike_ate_7km',
    'inst_carro_consumo_kml', 'inst_combustivel_litro', 'inst_valor_hora_viagem', 'inst_minimo_chamado'
  ]);
$function$;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.salvar_itens_orcamento'::regproc);
  n := replace(d, E'      detalhe_placa\n    )', E'      detalhe_placa, detalhe_instalacao\n    )');
  if n = d then raise exception 'orc cols'; end if;
  d := n;
  n := replace(d, E'(item->''detalhe_placa'')\n    FROM', E'(item->''detalhe_placa''),\n      NULLIF(item->''detalhe_instalacao'', ''null''::jsonb)\n    FROM');
  if n = d then raise exception 'orc vals'; end if;
  execute n;

  d := pg_get_functiondef('public.salvar_itens_venda'::regproc);
  n := replace(d, 'detalhe_placa, nome_arquivo, fechamento_id, created_at', 'detalhe_placa, detalhe_instalacao, nome_arquivo, fechamento_id, created_at');
  if n = d then raise exception 'venda cols'; end if;
  d := n;
  n := replace(d, E'NULLIF(elem->''detalhe_placa'', ''null''::jsonb),', E'NULLIF(elem->''detalhe_placa'', ''null''::jsonb),\n      NULLIF(elem->''detalhe_instalacao'', ''null''::jsonb),');
  if n = d then raise exception 'venda vals'; end if;
  execute n;
end $$;
