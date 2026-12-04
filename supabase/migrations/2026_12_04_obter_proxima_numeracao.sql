-- Lê o próximo número da sequência de vendas/orçamentos (mostrado em Configurações > Impressão)
CREATE OR REPLACE FUNCTION public.obter_proxima_numeracao(p_tabela text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE v_last bigint; v_called boolean;
BEGIN
  IF p_tabela = 'vendas' THEN
    SELECT last_value, is_called INTO v_last, v_called FROM public.vendas_numero_seq;
  ELSIF p_tabela = 'orcamentos' THEN
    SELECT last_value, is_called INTO v_last, v_called FROM public.orcamentos_numero_seq;
  ELSE
    RAISE EXCEPTION 'Tabela inválida: use "vendas" ou "orcamentos".';
  END IF;
  RETURN CASE WHEN v_called THEN v_last + 1 ELSE v_last END;
END; $function$;
REVOKE ALL ON FUNCTION public.obter_proxima_numeracao(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.obter_proxima_numeracao(text) TO authenticated;
