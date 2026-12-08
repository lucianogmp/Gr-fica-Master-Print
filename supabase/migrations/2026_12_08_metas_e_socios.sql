CREATE TABLE IF NOT EXISTS public.metas_config (
  id text PRIMARY KEY DEFAULT 'default',
  meta_lucro_mensal numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.metas_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "metas_select" ON public.metas_config FOR SELECT TO authenticated USING (has_role(ARRAY['dono','admin']));
CREATE POLICY "metas_insert" ON public.metas_config FOR INSERT TO authenticated WITH CHECK (has_role(ARRAY['dono']));
CREATE POLICY "metas_update" ON public.metas_config FOR UPDATE TO authenticated USING (has_role(ARRAY['dono'])) WITH CHECK (has_role(ARRAY['dono']));

-- Sócios e divisão de lucro: só o dono enxerga e altera.
CREATE TABLE IF NOT EXISTS public.socios_config (
  id text PRIMARY KEY DEFAULT 'default',
  tem_socios boolean NOT NULL DEFAULT false,
  socios jsonb NOT NULL DEFAULT '[]'::jsonb,
  reserva_caixa numeric NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.socios_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "socios_select" ON public.socios_config FOR SELECT TO authenticated USING (has_role(ARRAY['dono']));
CREATE POLICY "socios_insert" ON public.socios_config FOR INSERT TO authenticated WITH CHECK (has_role(ARRAY['dono']));
CREATE POLICY "socios_update" ON public.socios_config FOR UPDATE TO authenticated USING (has_role(ARRAY['dono'])) WITH CHECK (has_role(ARRAY['dono']));
