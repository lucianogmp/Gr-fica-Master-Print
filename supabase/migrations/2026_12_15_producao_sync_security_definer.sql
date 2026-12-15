-- Gatilhos de sincronização venda <-> card de produção passam a rodar com permissão do sistema
-- (antes falhavam em silêncio quando quem salvava não era dono/admin/produção).
alter function public.fn_vendas_sync_etapa_producao() security definer;
alter function public.vendas_sincroniza_producao_entregue() security definer;
alter function public.fn_producao_sync_status_venda() security definer;
alter function public.fn_producao_sync_tipo_venda() security definer;
alter function public.fn_vendas_sync_titulo_producao() security definer;
-- card de venda apagada some junto
alter table public.producao drop constraint producao_venda_id_fkey;
alter table public.producao add constraint producao_venda_id_fkey foreign key (venda_id) references public.vendas(id) on delete cascade;
-- limpeza dos cards soltos
delete from public.producao where venda_id is null and titulo = 'Sem título' and descricao is null;
-- acerta divergências
update public.producao p set etapa='entregue' from public.vendas v where v.id=p.venda_id and v.status='entregue' and p.etapa<>'entregue';
update public.vendas v set status='pronto' from public.producao p where p.venda_id=v.id and v.status='producao' and p.etapa='pronto';
