-- Baixa automática de estoque ao SALVAR a venda (não precisa concluir; orçamento não baixa).
-- Reconciliação idempotente: calcula o que a venda consome (BOM dos produtos, material da placa e
-- acabamentos de estoque) e lança só a diferença em estoque_movimentos (origem 'venda_auto').
-- Editar a venda ajusta; excluir a venda estorna. Vendas antigas (estoque_auto=false) não são mexidas.
alter table public.vendas add column if not exists estoque_auto boolean not null default false;
alter table public.vendas alter column estoque_auto set default true;

create or replace function public.sincronizar_estoque_venda(p_venda_id uuid)
returns void language plpgsql security definer set search_path to 'public' as $fn$
declare r record; v_auto boolean; v_numero text; v_delta numeric;
begin
  select estoque_auto, numero::text into v_auto, v_numero from vendas where id = p_venda_id;
  if v_auto is not true then return; end if;

  for r in
    with necessario as (
      select pm.materia_prima_id,
             sum(vi.quantidade * pm.quantidade * case when p.unidade_medida = 'm2' and left(lower(coalesce(vi.unidade,'un')),1) <> 'm'
                   then coalesce(vi.area_m2, area_m2_de_obs(vi.obs), 1) else 1 end) q
        from venda_itens vi
        join produtos p on p.id = vi.produto_id
        join produto_materias pm on pm.produto_id = p.id
       where vi.venda_id = p_venda_id and vi.detalhe_placa is null
       group by 1
      union all
      select pm.materia_prima_id, sum(coalesce((vi.detalhe_placa->>'area_total_m2')::numeric, 0) * pm.quantidade)
        from venda_itens vi
        join produto_materias pm on pm.produto_id = nullif(vi.detalhe_placa->'material'->>'id','')::uuid
       where vi.venda_id = p_venda_id and vi.detalhe_placa is not null
       group by 1
      union all
      select a.materia_prima_id, sum(vi.acabamento_qtd_estoque)
        from venda_itens vi join acabamentos a on a.id = vi.acabamento_id
       where vi.venda_id = p_venda_id and vi.detalhe_placa is null and a.tipo = 'estoque'
         and a.materia_prima_id is not null and coalesce(vi.acabamento_qtd_estoque,0) > 0
       group by 1
      union all
      select a.materia_prima_id, sum((e->>'qtd_usada')::numeric)
        from venda_itens vi
        cross join lateral jsonb_array_elements(case when jsonb_typeof(vi.detalhe_placa->'acabamentos') = 'array'
                                                     then vi.detalhe_placa->'acabamentos' else '[]'::jsonb end) e
        join acabamentos a on a.id = nullif(e->>'acabamento_id','')::uuid
       where vi.venda_id = p_venda_id and coalesce((e->>'controla_estoque')::boolean, false)
         and a.tipo = 'estoque' and a.materia_prima_id is not null
       group by 1
    ),
    nec as (
      select n.materia_prima_id, sum(n.q) q
        from necessario n join materias_primas m on m.id = n.materia_prima_id
       where m.controla_estoque and not coalesce(m.terceirizado, false)
       group by 1
    ),
    atual as (
      select materia_prima_id, sum(case when tipo = 'saida' then quantidade else -quantidade end) q
        from estoque_movimentos where origem = 'venda_auto' and referencia_id = p_venda_id
       group by 1
    )
    select coalesce(n.materia_prima_id, a.materia_prima_id) mid, coalesce(n.q,0) - coalesce(a.q,0) delta
      from nec n full join atual a on a.materia_prima_id = n.materia_prima_id
  loop
    v_delta := round(r.delta, 4);
    continue when abs(v_delta) < 0.0001;
    insert into estoque_movimentos (materia_prima_id, tipo, quantidade, motivo, origem, referencia_id, operador_id)
    values (r.mid, case when v_delta > 0 then 'saida' else 'entrada' end, abs(v_delta),
            case when v_delta > 0 then 'Venda #' || v_numero else 'Ajuste (venda editada) #' || v_numero end,
            'venda_auto', p_venda_id, auth.uid());
    update materias_primas set saldo = coalesce(saldo,0) - v_delta where id = r.mid;
  end loop;
end $fn$;
revoke all on function public.sincronizar_estoque_venda(uuid) from public, anon, authenticated;

-- excluir a venda devolve o que foi baixado
create or replace function public.fn_venda_estorna_estoque() returns trigger language plpgsql security definer set search_path to 'public' as $fn$
declare r record;
begin
  for r in select materia_prima_id mid, sum(case when tipo = 'saida' then quantidade else -quantidade end) q
             from estoque_movimentos where origem = 'venda_auto' and referencia_id = old.id group by 1
  loop
    continue when coalesce(r.q,0) = 0;
    insert into estoque_movimentos (materia_prima_id, tipo, quantidade, motivo, origem, referencia_id, operador_id)
    values (r.mid, case when r.q > 0 then 'entrada' else 'saida' end, abs(r.q), 'Estorno (venda #' || old.numero || ' excluída)', 'venda_auto', old.id, auth.uid());
    update materias_primas set saldo = coalesce(saldo,0) + r.q where id = r.mid;
  end loop;
  return old;
end $fn$;
drop trigger if exists tg_venda_estorna_estoque on public.vendas;
create trigger tg_venda_estorna_estoque before delete on public.vendas for each row execute function public.fn_venda_estorna_estoque();

-- a baixa antiga (só acabamentos, só ao virar 'producao') passa a ser feita pela rotina acima
drop trigger if exists tg_vendas_baixa_estoque_producao on public.vendas;

do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public.salvar_itens_venda'::regproc);
  n := replace(d, E'END;\n$function$', E'  PERFORM sincronizar_estoque_venda(p_venda_id);\nEND;\n$function$');
  if n = d then raise exception 'salvar_itens_venda nao alterada'; end if;
  execute n;
end $do$;
