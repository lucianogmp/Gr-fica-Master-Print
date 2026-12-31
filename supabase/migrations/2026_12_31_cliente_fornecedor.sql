-- Cliente que também é fornecedor (e fornecedor que também é cliente).
-- Mantém as duas tabelas (os vínculos de estoque/financeiro/fechamento continuam usando "fornecedores"),
-- mas liga os dois cadastros: marcar a caixinha cria/atualiza o outro lado e os dados de contato ficam em sincronia.
alter table public.clientes     add column if not exists eh_fornecedor boolean not null default false;
alter table public.fornecedores add column if not exists eh_cliente    boolean not null default false;
alter table public.fornecedores add column if not exists cliente_id    uuid references public.clientes(id) on delete set null;
create unique index if not exists fornecedores_cliente_id_uq on public.fornecedores(cliente_id) where cliente_id is not null;

create or replace function public.fn_cliente_sync_fornecedor() returns trigger
language plpgsql security definer set search_path = public as $$
declare f_id uuid;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  select id into f_id from fornecedores where cliente_id = new.id;
  if new.eh_fornecedor then
    if f_id is null and nullif(btrim(coalesce(new.cpf_cnpj,'')),'') is not null then
      select id into f_id from fornecedores where cliente_id is null and cpf_cnpj = new.cpf_cnpj limit 1;
    end if;
    if f_id is null then
      insert into fornecedores(nome, razao_social, nome_fantasia, cpf_cnpj, inscricao_estadual, telefone, email, endereco, numero, bairro, cidade, estado, cep, ativo, eh_cliente, cliente_id)
      values (new.nome, new.razao_social, new.nome_fantasia, new.cpf_cnpj, new.inscricao_estadual, new.telefone, new.email, new.endereco, new.numero, new.bairro, new.cidade, new.estado, new.cep, true, true, new.id);
    else
      update fornecedores set nome=new.nome, razao_social=new.razao_social, nome_fantasia=new.nome_fantasia, cpf_cnpj=new.cpf_cnpj,
        inscricao_estadual=new.inscricao_estadual, telefone=new.telefone, email=new.email, endereco=new.endereco, numero=new.numero,
        bairro=new.bairro, cidade=new.cidade, estado=new.estado, cep=new.cep, ativo=true, eh_cliente=true, cliente_id=new.id
      where id = f_id;
    end if;
  elsif f_id is not null then
    -- desmarcou: o fornecedor fica inativo (histórico de compras/pagamentos é preservado)
    update fornecedores set ativo=false, eh_cliente=false, cliente_id=null where id = f_id;
  end if;
  return new;
end $$;

drop trigger if exists trg_cliente_sync_fornecedor on public.clientes;
create trigger trg_cliente_sync_fornecedor after insert or update on public.clientes
  for each row
  execute function public.fn_cliente_sync_fornecedor();

create or replace function public.fn_fornecedor_sync_cliente() returns trigger
language plpgsql security definer set search_path = public as $$
declare c_id uuid;
begin
  if pg_trigger_depth() > 1 then return new; end if;
  if new.eh_cliente then
    c_id := new.cliente_id;
    if c_id is null and nullif(btrim(coalesce(new.cpf_cnpj,'')),'') is not null then
      select id into c_id from clientes where cpf_cnpj = new.cpf_cnpj limit 1;
    end if;
    if c_id is null then
      insert into clientes(nome, razao_social, nome_fantasia, cpf_cnpj, inscricao_estadual, telefone, email, endereco, numero, bairro, cidade, estado, cep, eh_fornecedor)
      values (new.nome, new.razao_social, new.nome_fantasia, new.cpf_cnpj, new.inscricao_estadual, new.telefone, new.email, new.endereco, new.numero, new.bairro, new.cidade, new.estado, new.cep, true)
      returning id into c_id;
    else
      update clientes set nome=new.nome, razao_social=new.razao_social, nome_fantasia=new.nome_fantasia, cpf_cnpj=new.cpf_cnpj,
        inscricao_estadual=new.inscricao_estadual, telefone=new.telefone, email=new.email, endereco=new.endereco, numero=new.numero,
        bairro=new.bairro, cidade=new.cidade, estado=new.estado, cep=new.cep, eh_fornecedor=true
      where id = c_id;
    end if;
    if new.cliente_id is distinct from c_id then
      update fornecedores set cliente_id = c_id where id = new.id;
    end if;
  elsif tg_op = 'UPDATE' and new.cliente_id is not null then
    update clientes set eh_fornecedor=false where id = new.cliente_id;
    update fornecedores set cliente_id = null where id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists trg_fornecedor_sync_cliente on public.fornecedores;
create trigger trg_fornecedor_sync_cliente after insert or update on public.fornecedores
  for each row
  execute function public.fn_fornecedor_sync_cliente();
