ALTER TABLE public.produtos
  ADD COLUMN IF NOT EXISTS terc_parcial boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS terc_nome text,
  ADD COLUMN IF NOT EXISTS terc_custo numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS terc_fornecedor_id uuid;
ALTER TABLE public.acabamentos
  ADD COLUMN IF NOT EXISTS terceirizado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fornecedor_id uuid;
-- custo_total_produto passa a somar terc_custo quando terc_parcial (ver migration aplicada)
