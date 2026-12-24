-- Vendedor não conseguia ler contas_bancarias (RLS só para dono/admin/financeiro): a tela de Fluxo de Caixa
-- ficava sem "conta do tipo Caixa" e gravava os movimentos manuais com conta_id NULL, que não entravam no saldo por conta.
create policy contas_bancarias_ler_caixa on public.contas_bancarias for select to public
  using (tipo = 'caixa' and has_role(ARRAY['vendedor','producao']));

-- Rede de segurança no banco: movimento manual sem conta vai para o único Caixa ativo.
create or replace function public.fn_caixa_mov_conta_padrao() returns trigger language plpgsql security definer set search_path to 'public' as $f$
declare v_conta uuid; v_n int;
begin
  if new.conta_id is null and coalesce(new.origem,'') in ('manual','') then
    select count(*), (array_agg(id))[1] into v_n, v_conta from contas_bancarias where tipo='caixa' and ativo;
    if v_n = 1 then new.conta_id := v_conta; end if;
  end if;
  return new;
end $f$;
create trigger tg_caixa_mov_conta_padrao before insert on public.caixa_movimentos for each row execute function public.fn_caixa_mov_conta_padrao();

-- corrige os movimentos manuais antigos sem conta
update public.caixa_movimentos set conta_id = (select id from contas_bancarias where tipo='caixa' and ativo limit 1)
 where conta_id is null and origem = 'manual' and (select count(*) from contas_bancarias where tipo='caixa' and ativo) = 1;
