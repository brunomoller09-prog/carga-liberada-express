import { createServerFn } from "@tanstack/react-start";

// Listas de seleção do formulário (transportadora, motorista, conferente, placas).
// Os nomes ficam na tabela "opcoes_liberacao" do banco, e NÃO no código:
// o repositório é público e são nomes de pessoas. Para incluir ou tirar
// alguém, basta editar a tabela no Supabase, sem novo deploy.
export type Opcoes = {
  transportadoras: string[];
  conferentes: string[];
  motoristas: DaTransportadora[];
  cavalos: DaTransportadora[];
  baus: DaTransportadora[];
};
export type DaTransportadora = { nome: string; transportadora: string | null };

export const listOpcoes = createServerFn({ method: "GET" }).handler(async (): Promise<Opcoes> => {
  const vazio: Opcoes = { transportadoras: [], conferentes: [], motoristas: [], cavalos: [], baus: [] };
  try {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data, error } = await supabaseAdmin
      .from("opcoes_liberacao" as never)
      .select("tipo, nome, transportadora")
      .eq("ativo", true)
      .order("ordem")
      .order("nome");
    if (error) throw new Error(error.message);
    const linhas = (data ?? []) as unknown as { tipo: string; nome: string; transportadora: string | null }[];
    const nomes = (tipo: string) => linhas.filter((l) => l.tipo === tipo).map((l) => l.nome);
    const porTransportadora = (tipo: string) =>
      linhas.filter((l) => l.tipo === tipo).map((l) => ({ nome: l.nome, transportadora: l.transportadora }));
    return {
      transportadoras: nomes("transportadora"),
      conferentes: nomes("conferente"),
      motoristas: porTransportadora("motorista"),
      cavalos: porTransportadora("cavalo"),
      baus: porTransportadora("bau"),
    };
  } catch (e) {
    // Sem a lista, o formulário cai para digitação: a expedição nunca fica parada.
    console.error("[opcoes] falha ao carregar listas:", e);
    return vazio;
  }
});
