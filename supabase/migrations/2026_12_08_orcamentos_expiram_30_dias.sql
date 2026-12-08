-- Orçamento não aprovado e parado há 30+ dias é apagado todo dia às 03:00 (cron). Fica só um registro mínimo
-- em orcamentos_expirados pro funil/conversão continuar certo. Não apaga convertidos, os que viraram venda
-- e os ligados à loja online. (Função completa e agendamento aplicados no banco: expirar_orcamentos / cron.)
CREATE TABLE IF NOT EXISTS public.orcamentos_expirados (
  id uuid PRIMARY KEY, numero integer, cliente_nome text, status text, total numeric,
  created_at timestamptz, expirado_em timestamptz NOT NULL DEFAULT now()
);
