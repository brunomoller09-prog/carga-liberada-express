import { createServerFn } from "@tanstack/react-start";

// Listas de seleção do formulário (transportadora, motorista, conferente).
// Os nomes ficam na tabela "opcoes_liberacao" do banco, e NÃO no código:
// o repositório é público e são nomes de pessoas. Para incluir ou tirar
// alguém, basta editar a tabela no Supabase, sem novo deploy.
export type Opcoes = {
  transportadoras: string[];
  conferentes: string[];
  motoristas: { nome: string; transportadora: string | null }[];
};

export const listOpcoes = createServerFn({ method: "GET" }).handler(async (): Promise<Opcoes> => {
  const vazio: Opcoes = { transportadoras: [], conferentes: [], motoristas: [] };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("opcoes_liberacao" as never)
      .select("tipo, nome, transportadora")
      .eq("ativo", true)
      .order("nome");
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as unknown as { tipo: string; nome: string; transportadora: string | null }[];
    return {
      transportadoras: linhas.filter((l) => l.tipo === "transportadora").map((l) => l.nome),
      conferentes: linhas.filter((l) => l.tipo === "conferente").map((l) => l.nome),
      motoristas: linhas
        .filter((l) => l.tipo === "motorista")
        .map((l) => ({ nome: l.nome, transportadora: l.transportadora })),
    };
  } catch (e) {
    // Sem a lista, o formulário cai para digitação: a expedição nunca fica parada.
    console.error("[opcoes] falha ao carregar listas:", e);
    return vazio;
  }
});
