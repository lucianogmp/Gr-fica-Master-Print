-- Aviso (sem bloquear) de matéria-prima que não cobre a venda: devolve o que ficou negativo por causa dela.
create or replace function public.estoque_faltante_venda(p_venda_id uuid)
returns table(nome text, unidade text, necessario numeric, saldo numeric, falta numeric)
language plpgsql stable security definer set search_path to 'public' as $f$
begin
  if not has_role(ARRAY['dono','admin','vendedor','financeiro','producao']) then
    raise exception 'Permissão negada.';
  end if;
  return query
  select m.nome::text, m.unidade::text, round(b.q,4), round(m.saldo,4), round(least(b.q, -m.saldo),4)
    from (select e.materia_prima_id, sum(case when e.tipo='saida' then e.quantidade else -e.quantidade end) q
            from estoque_movimentos e where e.origem='venda_auto' and e.referencia_id=p_venda_id group by 1) b
    join materias_primas m on m.id=b.materia_prima_id
   where b.q > 0 and coalesce(m.saldo,0) < 0
   order by m.nome;
end $f$;
grant execute on function public.estoque_faltante_venda(uuid) to authenticated;
