-- Marca quais clientes são "empresas" (aba Empresas do CRM).
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS eh_empresa boolean NOT NULL DEFAULT false;

-- Backfill: CNPJ (14 dígitos), com pessoas vinculadas ou com contatos
UPDATE public.clientes c SET eh_empresa = true
WHERE length(regexp_replace(coalesce(c.cpf_cnpj,''), '\D', '', 'g')) = 14
   OR EXISTS (SELECT 1 FROM public.clientes x WHERE x.empresa_id = c.id)
   OR EXISTS (SELECT 1 FROM public.contatos t WHERE t.cliente_id = c.id);

CREATE OR REPLACE FUNCTION public.marca_cliente_empresa() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_TABLE_NAME = 'clientes' THEN
    IF NEW.empresa_id IS NOT NULL THEN
      UPDATE public.clientes SET eh_empresa = true WHERE id = NEW.empresa_id AND eh_empresa = false;
    END IF;
  ELSE
    UPDATE public.clientes SET eh_empresa = true WHERE id = NEW.cliente_id AND eh_empresa = false;
  END IF;
  RETURN NEW;
END; $$;

DROP TRIGGER IF EXISTS trg_clientes_marca_empresa ON public.clientes;
CREATE TRIGGER trg_clientes_marca_empresa AFTER INSERT OR UPDATE OF empresa_id ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public.marca_cliente_empresa();
DROP TRIGGER IF EXISTS trg_contatos_marca_empresa ON public.contatos;
CREATE TRIGGER trg_contatos_marca_empresa AFTER INSERT OR UPDATE OF cliente_id ON public.contatos
  FOR EACH ROW EXECUTE FUNCTION public.marca_cliente_empresa();
