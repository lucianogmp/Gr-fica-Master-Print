ALTER TABLE public.materias_primas
  ADD COLUMN IF NOT EXISTS terceirizado boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS fornecedor_id uuid;
