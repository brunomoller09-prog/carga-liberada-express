import { createServerFn } from "@tanstack/react-start";
import { useSession } from "@tanstack/react-start/server";
import { prepararPainel, type LinhaBanco, type PacotePainel } from "@/lib/painel";

// Cópia da tabela na memória do servidor. Depois da primeira leitura, cada
// atualização busca só as liberações novas (o plano Free do Supabase limita o
// tráfego e o painel pode ficar aberto o dia todo). Relê tudo de hora em hora
// para pegar correções feitas direto no banco.
const cache = { linhas: new Map<string, LinhaBanco>(), ultimo: "", completoEm: 0, lidoEm: 0 };
let pacote: PacotePainel | null = null;
let emAndamento: Promise<PacotePainel> | null = null;

const COLUNAS = "id,created_at,destino,codigo_barras_1,codigo_barras_2,codigo_barras_3,notas_extras,placa_cavalo,placa_bau,motorista,transportadora,conferente,lacre_1,paletes";

async function atualizar(): Promise<PacotePainel> {
  const agora = Date.now();
  const tudo = !pacote || agora - cache.completoEm > 3600_000;
  if (pacote && !tudo && agora - cache.lidoEm < 30_000) return pacote;

  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // Volta 5 minutos para não perder uma liberação gravada quase junto da última.
  const desde = tudo ? "2026-01-01T00:00:00Z" : new Date(new Date(cache.ultimo).getTime() - 300_000).toISOString();
  const novas: LinhaBanco[] = [];
  for (;;) {
    const { data, error } = await supabaseAdmin
      .from("cargo_releases" as never)
      .select(COLUNAS)
      .gte("created_at", desde)
      .order("created_at")
      .order("id")
      .range(novas.length, novas.length + 999);
    if (error) throw new Error(error.message);
    const pagina = (data ?? []) as unknown as LinhaBanco[];
    novas.push(...pagina);
    if (pagina.length === 0) break;
  }

  const antes = cache.linhas.size;
  if (tudo) {
    cache.linhas = new Map();
    cache.completoEm = agora;
  }
  for (const l of novas) cache.linhas.set(l.id, l);
  if (novas.length) cache.ultimo = novas[novas.length - 1].created_at;
  else if (!cache.ultimo) cache.ultimo = "2026-01-01T00:00:00Z";
  cache.lidoEm = agora;

  if (tudo || !pacote || cache.linhas.size !== antes) {
    // Inclui as transportadoras desativadas: ainda valem para os meses passados.
    const { data } = await supabaseAdmin.from("opcoes_liberacao" as never).select("nome").eq("tipo", "transportadora");
    const nomes = ((data ?? []) as unknown as { nome: string }[]).map((o) => o.nome);
    pacote = prepararPainel([...cache.linhas.values()], nomes, `${cache.completoEm}-${cache.linhas.size}`);
  }
  return pacote;
}

export type RespostaPainel =
  | { situacao: "bloqueado" }
  | { situacao: "igual" }
  | { situacao: "ok"; pacote: PacotePainel };

// O navegador manda a versão que já tem; se nada mudou, não recebe tudo de novo.
export const getPainel = createServerFn({ method: "GET" })
  .inputValidator((d: { versao: string }) => ({ versao: String(d?.versao ?? "") }))
  .handler(async ({ data }): Promise<RespostaPainel> => {
    // Mesma sessão do gate.functions.ts (manter igual).
    const session = await useSession<{ unlocked?: boolean }>({
      password: process.env.SESSION_SECRET!,
      name: "historico-gate",
      maxAge: 60 * 60 * 2,
      cookie: { httpOnly: true, secure: true, sameSite: "lax" as const, path: "/" },
    });
    if (session.data.unlocked !== true) return { situacao: "bloqueado" };
    emAndamento ??= atualizar().finally(() => { emAndamento = null; });
    const p = await emAndamento;
    return p.versao === data.versao ? { situacao: "igual" } : { situacao: "ok", pacote: p };
  });
