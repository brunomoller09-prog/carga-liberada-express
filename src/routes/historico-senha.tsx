import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { isHistoricoUnlocked, unlockHistorico } from "@/lib/gate.functions";
import logoAsset from "@/assets/logo-liberacao-carga.png.asset.json";

// Esta é a TELA DE LOGIN do histórico (a página que pede a senha
// antes de mostrar as liberações). O caminho da URL é
// "/historico-senha" — ela é sempre a primeira parada antes de
// "/historico" em si.
export const Route = createFileRoute("/historico-senha")({
  // "?ir=painel": depois da senha, volta para o painel em vez do histórico.
  validateSearch: (s: Record<string, unknown>): { ir?: "painel" } => (s.ir === "painel" ? { ir: "painel" } : {}),
  // Se já está desbloqueado, pula direto para o histórico (ou painel).
  beforeLoad: async ({ search }) => {
    const { unlocked } = await isHistoricoUnlocked();
    if (unlocked) throw redirect({ to: search.ir ? "/painel" : "/historico" });
  },
  component: SenhaPage,
    // Configura o <title> da aba do navegador e as meta-tags usadas
  // por buscadores e por prévias de link (WhatsApp, etc.).
  head: () => ({
    meta: [
      { title: "Acesso ao Histórico - Liberação de Carga" },
      { name: "description", content: "Área restrita: informe a senha para acessar o histórico de liberações de carga da Expedição." },
      { property: "og:title", content: "Acesso ao Histórico - Liberação de Carga" },
      { property: "og:description", content: "Área restrita: informe a senha para acessar o histórico de liberações de carga da Expedição." },
    ],
  }),
});

function SenhaPage() {
  const router = useRouter();
  const { ir } = Route.useSearch();
  const [destino] = useState(ir ? ("/painel" as const) : ("/historico" as const));
   // "Empacota" a função de servidor unlockHistorico (definida em
  // gate.functions.ts) para poder ser chamada aqui do navegador,
  // como se fosse uma função JavaScript comum.
  const unlock = useServerFn(unlockHistorico);
  const [erro, setErro] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    setPronto(true);
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setEnviando(true);
    setErro(false);
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
     // Envia a senha digitada para o servidor, que compara com
    // HISTORICO_PASSWORD (ver gate.functions.ts) e devolve {ok: true/false}.
    const { ok } = await unlock({ data: { password } });
    setEnviando(false);
    if (ok) await router.navigate({ to: destino });
    else setErro(true);
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm rounded-lg border border-border bg-card p-8 shadow-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src={logoAsset.url} alt="Liberação de Carga" className="h-14 w-14 rounded bg-primary object-contain p-1" />
          <h1 className="mt-4 text-xl font-bold text-primary">Acesso Restrito</h1>
          <p className="mt-1 text-sm text-muted-foreground">Informe a senha para ver o histórico de liberações.</p>
        </div>
        <form onSubmit={onSubmit} method="post" action="#" className="space-y-4">
                    {/* type="password" faz o navegador mostrar •••• em vez do texto digitado.
              autoComplete="current-password" permite que gerenciadores de senha
              (como o do Chrome) ofereçam preencher automaticamente. */}
          <input
            name="password"
            type="password"
            autoFocus
            autoComplete="current-password"
            placeholder="Senha"
            className="w-full rounded-md border border-border bg-white px-4 py-2 text-sm outline-none focus:border-primary"
          />
          {erro && <p className="text-sm text-destructive">Senha incorreta.</p>}
            {/* Botão fica desabilitado ("Verificando...") enquanto espera a
              resposta do servidor, para impedir clique duplo/repetido. */}
          <button
            type="submit"
            disabled={enviando || !pronto}
            className="w-full rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          >
            {!pronto ? "Carregando..." : enviando ? "Verificando..." : "Entrar"}
          </button>
        </form>
        <div className="mt-4 text-center">
          <Link
            to="/"
            className="text-sm font-semibold text-primary hover:underline"
          >
            ← Voltar
          </Link>
        </div>
      </div>
    </div>
  );
}
