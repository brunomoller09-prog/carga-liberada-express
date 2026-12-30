import { createServerFn } from "@tanstack/react-start";
import { useSession } from "@tanstack/react-start/server";
import { calcularPainel, type LinhaPainel, type Painel } from "@/lib/painel";

// Painel do mês: lê o banco no SERVIDOR (exige a senha do histórico) e manda
// para o navegador só os totais prontos, não a lista de liberações.
export const getPainelMes = createServerFn({ method: "GET" })
  .inputValidator((d: { ano: number; mes: number } | undefined) => d)
  .handler(async ({ data }): Promise<Painel> => {
    // Mesma sessão do gate.functions.ts (manter igual).
    const session = await useSession<{ unlocked?: boolean }>({
      password: process.env.SESSION_SECRET!,
      name: "historico-gate",
      maxAge: 60 * 60 * 2,
      cookie: { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" },
    });
    if (session.data.unlocked !== true) throw new Response("Unauthorized", { status: 401 });

    const agora = new Date();
    const brasilia = new Date(agora.getTime() - 3 * 3600_000);
    const ano = Number(data?.ano) || brasilia.getUTCFullYear();
    const mes = Number(data?.mes) || brasilia.getUTCMonth() + 1;
    if (!Number.isInteger(ano) || !Number.isInteger(mes) || ano < 2026 || ano > 2100 || mes < 1 || mes > 12)
      throw new Error("Mês inválido.");

    // Do início do mês anterior (comparação) até 10 dias depois do mês, porque
    // uma liberação do fim do mês pode ter sido refeita no começo do seguinte.
    const inicio = new Date(Date.UTC(ano, mes - 2, 1, 3)).toISOString();
    const fim = new Date(Date.UTC(ano, mes, 11, 3)).toISOString();

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    // O Supabase devolve no máximo um tanto de linhas por vez: busca em páginas.
    const linhas: LinhaPainel[] = [];
    for (;;) {
      const { data: pagina, error } = await supabaseAdmin
        .from("cargo_releases" as never)
        .select("id,created_at,destino,codigo_barras_1,codigo_barras_2,codigo_barras_3,notas_extras,placa_cavalo,placa_bau,motorista,transportadora,conferente,lacre_1,paletes")
        .gte("created_at", inicio)
        .lt("created_at", fim)
        .order("created_at")
        .order("id")
        .range(linhas.length, linhas.length + 999);
      if (error) throw new Error(error.message);
      const novas = (pagina ?? []) as unknown as LinhaPainel[];
      linhas.push(...novas);
      if (novas.length === 0 || linhas.length > 50_000) break;
    }

    // Inclui as desativadas: ainda valem para entender os meses passados.
    const { data: opcoes } = await supabaseAdmin
      .from("opcoes_liberacao" as never)
      .select("nome")
      .eq("tipo", "transportadora");
    const nomes = ((opcoes ?? []) as unknown as { nome: string }[]).map((o) => o.nome);

    return calcularPainel(linhas, nomes, ano, mes, agora);
  });
