-- Produto apagado do catálogo NÃO mexe em vendas/orçamentos: o item guarda nome, preço, custo e total
-- próprios. Antes o vínculo era zerado (SET NULL) e não dava pra saber que o produto tinha sido excluído;
-- agora o produto_id fica guardado no item (sem FK) e a tela avisa "produto não existe mais".
ALTER TABLE public.venda_itens DROP CONSTRAINT IF EXISTS venda_itens_produto_id_fkey;
ALTER TABLE public.orcamento_itens DROP CONSTRAINT IF EXISTS orcamento_itens_produto_id_fkey;

-- Cliente apagado: orçamentos e leads (que guardam o nome do cliente) deixam de impedir a exclusão.
ALTER TABLE public.orcamentos DROP CONSTRAINT IF EXISTS orcamentos_cliente_id_fkey;
ALTER TABLE public.orcamentos ADD CONSTRAINT orcamentos_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES public.clientes(id) ON DELETE SET NULL;
ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS leads_cliente_id_fkey;
ALTER TABLE public.leads ADD CONSTRAINT leads_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES public.clientes(id) ON DELETE SET NULL;
