-- Liga cada impressora ao equipamento de Gestão de Custos e limita o histórico a 7 dias
alter table public.impressoras add column equipamento_id uuid references public.depreciacao(id) on delete set null;

update public.impressoras set equipamento_id = case nome
  when 'Konica Minolta bizhub C258' then '3572c6a3-c446-4edb-a130-bbd10c803563'::uuid
  when 'Epson WF-C5810'             then '3a0680f3-7cf1-471b-8e2c-bd7bac04b86d'::uuid
  when 'Epson SureColor T3170'      then '6c15d26a-cf0b-4b6b-9386-b54d46847e13'::uuid
  when 'Epson L14150'               then 'b04045b9-fa95-4600-9fe2-6537299cb10f'::uuid
end;

create extension if not exists pg_cron;
select cron.schedule('limpar-historico-impressoes', '15 * * * *',
  $$delete from public.impressoes where impresso_em < now() - interval '7 days'$$);
