-- Cargo/função da pessoa na empresa à qual está vinculada
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS cargo_empresa text;
