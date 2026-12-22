-- Shopee: o ERP só ESPELHA os pedidos da Shopee (somente leitura) e dá baixa de estoque.
-- Pedidos chegam por uma função do servidor (service role) que chama shopee_registrar_pedido().
-- Vínculo anúncio → produto do ERP: automático pelo SKU (produtos.sku) ou manual (shopee_vinculos).

-- Credenciais/tokens: só a função do servidor (service role) lê. Sem policy = ninguém mais acessa.
create table if not exists public.shopee_integracao (
  id int primary key default 1 check (id = 1),
  partner_id bigint, partner_key text, shop_id bigint,
  ambiente text not null default 'producao' check (ambiente in ('producao','teste')),
  access_token text, refresh_token text, token_expira_em timestamptz,
  ultimo_sync timestamptz, ultimo_erro text,
  updated_at timestamptz not null default now()
);
alter table public.shopee_integracao enable row level security;

create table if not exists public.shopee_pedidos (
  order_sn text primary key,
  status text not null,
  comprador text,
  total numeric(12,2) not null default 0,
  criado_em timestamptz not null,
  pago_em timestamptz, enviado_em timestamptz,
  rastreio text, transportadora text, motivo_cancelamento text,
  atualizado_shopee_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists shopee_pedidos_criado_idx on public.shopee_pedidos (criado_em desc);

create table if not exists public.shopee_pedido_itens (
  id uuid primary key default gen_random_uuid(),
  order_sn text not null references public.shopee_pedidos(order_sn) on delete cascade,
  item_id bigint not null, model_id bigint not null default 0,
  sku text, nome text, variacao text,
  quantidade int not null default 1,
  preco numeric(12,2) not null default 0,
  unique (order_sn, item_id, model_id)
);
create index if not exists shopee_itens_sku_idx on public.shopee_pedido_itens (lower(sku));

create table if not exists public.shopee_vinculos (
  id uuid primary key default gen_random_uuid(),
  item_id bigint not null, model_id bigint not null default 0,
  produto_id uuid not null references public.produtos(id) on delete cascade,
  fator numeric not null default 1 check (fator > 0),   -- unidades do produto do ERP por unidade vendida (kit)
  created_at timestamptz not null default now(),
  unique (item_id, model_id)
);

alter table public.shopee_pedidos enable row level security;
alter table public.shopee_pedido_itens enable row level security;
alter table public.shopee_vinculos enable row level security;

create policy shopee_ped_leitura on public.shopee_pedidos for select to authenticated using (public.has_role(array['dono','admin']));
create policy shopee_it_leitura on public.shopee_pedido_itens for select to authenticated using (public.has_role(array['dono','admin']));
create policy shopee_vinc_todos on public.shopee_vinculos for all to authenticated
  using (public.has_role(array['dono','admin'])) with check (public.has_role(array['dono','admin']));

-- Qual produto do ERP corresponde a um item da Shopee: vínculo manual primeiro, senão SKU igual.
create or replace function public.shopee_produto_do_item(p_sku text, p_item_id bigint, p_model_id bigint)
returns table (produto_id uuid, fator numeric) language sql stable security definer set search_path to 'public' as $$
  select v.produto_id, v.fator from shopee_vinculos v where v.item_id = p_item_id and v.model_id = p_model_id
  union all
  select p.id, 1::numeric from produtos p
   where nullif(btrim(p_sku), '') is not null and lower(btrim(p.sku)) = lower(btrim(p_sku))
     and not exists (select 1 from shopee_vinculos v where v.item_id = p_item_id and v.model_id = p_model_id)
  limit 1
$$;
revoke all on function public.shopee_produto_do_item(text, bigint, bigint) from public, anon;
grant execute on function public.shopee_produto_do_item(text, bigint, bigint) to authenticated, service_role;

-- Baixa idempotente: calcula o que o pedido consome (receita/BOM dos produtos vinculados) e lança só a diferença.
-- Pedido não pago ou cancelado → alvo zero (estorna). Não bloqueia saldo negativo (só registra).
create or replace function public.shopee_sincronizar_estoque(p_order_sn text)
returns void language plpgsql security definer set search_path to 'public' as $fn$
declare r record; v_status text; v_ref uuid; v_alvo_zero boolean; v_delta numeric;
begin
  select status into v_status from shopee_pedidos where order_sn = p_order_sn;
  if not found then return; end if;
  v_ref := md5('shopee:' || p_order_sn)::uuid;
  v_alvo_zero := v_status in ('UNPAID', 'CANCELLED');

  for r in
    with nec as (
      select pm.materia_prima_id, sum(i.quantidade * pr.fator * pm.quantidade) q
        from shopee_pedido_itens i
        cross join lateral public.shopee_produto_do_item(i.sku, i.item_id, i.model_id) pr
        join produto_materias pm on pm.produto_id = pr.produto_id
        join materias_primas m on m.id = pm.materia_prima_id
       where i.order_sn = p_order_sn and not v_alvo_zero
         and m.controla_estoque and not coalesce(m.terceirizado, false)
       group by 1
    ),
    atual as (
      select materia_prima_id, sum(case when tipo = 'saida' then quantidade else -quantidade end) q
        from estoque_movimentos where origem = 'shopee_auto' and referencia_id = v_ref group by 1
    )
    select coalesce(n.materia_prima_id, a.materia_prima_id) mid, coalesce(n.q, 0) - coalesce(a.q, 0) delta
      from nec n full join atual a on a.materia_prima_id = n.materia_prima_id
  loop
    v_delta := round(r.delta, 4);
    continue when abs(v_delta) < 0.0001;
    insert into estoque_movimentos (materia_prima_id, tipo, quantidade, motivo, origem, referencia_id, operador_id)
    values (r.mid, case when v_delta > 0 then 'saida' else 'entrada' end, abs(v_delta),
            case when v_delta > 0 then 'Shopee #' || p_order_sn else 'Ajuste Shopee #' || p_order_sn end,
            'shopee_auto', v_ref, auth.uid());
    update materias_primas set saldo = coalesce(saldo, 0) - v_delta where id = r.mid;
  end loop;
end $fn$;
revoke all on function public.shopee_sincronizar_estoque(text) from public, anon, authenticated;
grant execute on function public.shopee_sincronizar_estoque(text) to service_role;

-- Usada pela função do servidor: grava/atualiza o pedido e os itens e já ajusta o estoque.
create or replace function public.shopee_registrar_pedido(p jsonb)
returns void language plpgsql security definer set search_path to 'public' as $fn$
declare v_sn text := p->>'order_sn'; it jsonb;
begin
  if v_sn is null then raise exception 'order_sn ausente'; end if;
  insert into shopee_pedidos (order_sn, status, comprador, total, criado_em, pago_em, enviado_em, rastreio, transportadora, motivo_cancelamento, atualizado_shopee_em)
  values (v_sn, coalesce(p->>'status', 'UNPAID'), p->>'comprador', coalesce((p->>'total')::numeric, 0),
          coalesce((p->>'criado_em')::timestamptz, now()), (p->>'pago_em')::timestamptz, (p->>'enviado_em')::timestamptz,
          p->>'rastreio', p->>'transportadora', p->>'motivo_cancelamento', (p->>'atualizado_shopee_em')::timestamptz)
  on conflict (order_sn) do update set status = excluded.status, comprador = excluded.comprador, total = excluded.total,
    pago_em = excluded.pago_em, enviado_em = excluded.enviado_em, rastreio = excluded.rastreio,
    transportadora = excluded.transportadora, motivo_cancelamento = excluded.motivo_cancelamento,
    atualizado_shopee_em = excluded.atualizado_shopee_em;

  for it in select * from jsonb_array_elements(coalesce(p->'itens', '[]'::jsonb)) loop
    insert into shopee_pedido_itens (order_sn, item_id, model_id, sku, nome, variacao, quantidade, preco)
    values (v_sn, (it->>'item_id')::bigint, coalesce((it->>'model_id')::bigint, 0), it->>'sku', it->>'nome', it->>'variacao',
            coalesce((it->>'quantidade')::int, 1), coalesce((it->>'preco')::numeric, 0))
    on conflict (order_sn, item_id, model_id) do update set sku = excluded.sku, nome = excluded.nome,
      variacao = excluded.variacao, quantidade = excluded.quantidade, preco = excluded.preco;
  end loop;
  perform shopee_sincronizar_estoque(v_sn);
end $fn$;
revoke all on function public.shopee_registrar_pedido(jsonb) from public, anon, authenticated;
grant execute on function public.shopee_registrar_pedido(jsonb) to service_role;

-- Itens vendidos na Shopee que ainda não têm produto do ERP (nem SKU igual, nem vínculo manual).
create or replace function public.shopee_itens_sem_vinculo()
returns table (item_id bigint, model_id bigint, sku text, nome text, variacao text, qtd_vendida bigint, pedidos bigint, ultimo_pedido timestamptz)
language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not has_role(array['dono','admin']) then raise exception 'sem permissão'; end if;
  return query
    select i.item_id, i.model_id, max(i.sku), max(i.nome), max(i.variacao),
           sum(i.quantidade)::bigint, count(distinct i.order_sn), max(p.criado_em)
      from shopee_pedido_itens i join shopee_pedidos p on p.order_sn = i.order_sn
     where not exists (select 1 from shopee_produto_do_item(i.sku, i.item_id, i.model_id))
     group by i.item_id, i.model_id
     order by max(p.criado_em) desc;
end $$;
revoke all on function public.shopee_itens_sem_vinculo() from public, anon;
grant execute on function public.shopee_itens_sem_vinculo() to authenticated;

-- Após criar/trocar vínculos: reaplica a baixa em todos os pedidos (idempotente).
create or replace function public.shopee_reaplicar_estoque()
returns int language plpgsql security definer set search_path to 'public' as $$
declare r record; n int := 0;
begin
  if not has_role(array['dono','admin']) then raise exception 'sem permissão'; end if;
  for r in select order_sn from shopee_pedidos loop perform shopee_sincronizar_estoque(r.order_sn); n := n + 1; end loop;
  return n;
end $$;
revoke all on function public.shopee_reaplicar_estoque() from public, anon;
grant execute on function public.shopee_reaplicar_estoque() to authenticated;

-- Estado da conexão para a tela (sem expor tokens).
create or replace function public.shopee_estado()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare r shopee_integracao;
begin
  if not has_role(array['dono','admin']) then raise exception 'sem permissão'; end if;
  select * into r from shopee_integracao where id = 1;
  return jsonb_build_object('conectado', coalesce(r.access_token is not null and r.shop_id is not null, false),
    'configurado', coalesce(r.partner_id is not null, false), 'ultimo_sync', r.ultimo_sync, 'ultimo_erro', r.ultimo_erro);
end $$;
revoke all on function public.shopee_estado() from public, anon;
grant execute on function public.shopee_estado() to authenticated;
