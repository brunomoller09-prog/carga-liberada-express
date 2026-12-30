-- Listas de seleção do formulário: transportadora, motorista, conferente e placas.
-- Só o servidor (service_role) lê; anon e authenticated não têm acesso.
-- Os nomes são cadastrados direto no banco, nunca neste arquivo (repositório público).
CREATE TABLE IF NOT EXISTS public.opcoes_liberacao (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tipo text NOT NULL CHECK (tipo IN ('transportadora', 'motorista', 'conferente', 'cavalo', 'bau')),
  nome text NOT NULL CHECK (nome = upper(btrim(nome)) AND nome <> ''),
  -- Só para motorista e placas: em qual transportadora aparece (vazio = em todas).
  transportadora text,
  -- Posição na lista (menor primeiro); empate vai por ordem alfabética.
  ordem integer NOT NULL DEFAULT 1000,
  ativo boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS opcoes_liberacao_unica
  ON public.opcoes_liberacao (tipo, nome, coalesce(transportadora, ''));
ALTER TABLE public.opcoes_liberacao ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.opcoes_liberacao FROM anon, authenticated;
GRANT ALL ON public.opcoes_liberacao TO service_role;
