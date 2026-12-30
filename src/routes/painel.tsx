import { createFileRoute, Link, redirect, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isHistoricoUnlocked } from "@/lib/gate.functions";
import { getPainel } from "@/lib/painel.functions";
import { MAX_PALETES, MOTIVOS, type PacotePainel } from "@/lib/painel";

// Painel de indicadores em tela cheia, no visual do painel do Logisti Check.
// Clicar em uma barra filtra a tela inteira, como no Power BI.
export const Route = createFileRoute("/painel")({
  beforeLoad: async () => {
    const { unlocked } = await isHistoricoUnlocked();
    if (!unlocked) throw redirect({ to: "/historico-senha", search: { ir: "painel" } });
  },
  component: PainelPage,
  head: () => ({ meta: [{ title: "Painel · Liberação de Carga" }, { name: "robots", content: "noindex" }] }),
});

type Reg = {
  dia: number; mes: string; hora: number; min: number; turno: string;
  transp: string; destino: string; motorista: string; conferente: string; placa: string;
  notas: number; paletes: number; refeita: boolean; motivos: number;
};
type Dim = "mes" | "transp" | "destino" | "turno";
type Filtros = Record<Dim, string>;

const SEM_FILTRO: Filtros = { mes: "", transp: "", destino: "", turno: "" };
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
// Só turnos A e B: o comercial não conta e o que sair no horário do C entra no B.
// Em 16/12/2026 a escala mudou: o A passou a terminar às 13h54 (antes, 14h30).
const NOVA_ESCALA = Date.UTC(2026, 11, 16) / 86_400_000;
const TURNOS = [
  { nome: "Turno A", sub: "5h às 13h54 (até 15/12, 14h30)" },
  { nome: "Turno B", sub: "resto do dia, com o turno C" },
];
const turnoDe = (dia: number, min: number) => TURNOS[min >= 300 && min < (dia >= NOVA_ESCALA ? 834 : 870) ? 0 : 1].nome;
const CORES = ["#4C93E8", "#2FC6B4", "#A98BFA"];
const COR_OUTRAS = "#6F8DB5";
const ABAS = ["Visão geral", "Destinos e correções", "Detalhe das liberações"];

const num = (n: number) => n.toLocaleString("pt-BR");
const dec = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pad = (n: number) => String(n).padStart(2, "0");
const pct = (a: number, b: number) => (b ? `${dec((a / b) * 100)}%` : "0%");
const data = (dia: number) => new Date(dia * 86_400_000);
const ddmm = (dia: number) => `${pad(data(dia).getUTCDate())}/${pad(data(dia).getUTCMonth() + 1)}`;
const nomeMes = (m: string) => `${MESES[Number(m.slice(5)) - 1]} de ${m.slice(0, 4)}`;
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
// "BATISTA" -> "Batista"; siglas (B2, CDAG, TCM) ficam como estão.
const titulo = (s: string) => (s === "FABRICA B" ? "Fábrica B" : /\d/.test(s) || /^(CD..|TCM)$/.test(s) ? s : s.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()));
const soma = (rs: Reg[], f: (r: Reg) => number) => rs.reduce((s, r) => s + f(r), 0);
const paletesOk = (r: Reg) => (r.paletes <= MAX_PALETES ? r.paletes : 0);

function abrirPacote(p: PacotePainel): Reg[] {
  const t = p.textos;
  return p.linhas.map((l) => {
    const d = data(l[0]);
    return {
      dia: l[0], mes: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`, min: l[1], hora: Math.floor(l[1] / 60),
      turno: turnoDe(l[0], l[1]),
      transp: titulo(t[l[2]]), destino: titulo(t[l[3]]), motorista: titulo(t[l[4]]), conferente: titulo(t[l[5]]), placa: t[l[6]],
      notas: l[7], paletes: l[8], refeita: l[9] > 0, motivos: l[10],
    };
  });
}

function PainelPage() {
  const router = useRouter();
  const [regs, setRegs] = useState<Reg[] | null>(null);
  const [atualizado, setAtualizado] = useState("");
  const [erro, setErro] = useState(false);
  const versao = useRef("");
  const quantas = useRef(0);
  const [nova, setNova] = useState<Reg | null>(null);
  const [filtros, setFiltros] = useState<Filtros>(SEM_FILTRO);
  const [aba, setAba] = useState(0);

  const carregar = useCallback(async () => {
    try {
      const r = await getPainel({ data: { versao: versao.current } });
      if (r.situacao === "bloqueado") {
        await router.navigate({ to: "/historico-senha", search: { ir: "painel" }, replace: true });
        return;
      }
      if (r.situacao === "ok") {
        versao.current = r.pacote.versao;
        const rs = abrirPacote(r.pacote);
        if (quantas.current && rs.length > quantas.current) setNova(rs[rs.length - 1]);
        quantas.current = rs.length;
        setRegs(rs);
      }
      setAtualizado(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
      setErro(false);
    } catch {
      setErro(true);
    }
  }, [router]);

  // Ao vivo: busca de novo a cada minuto enquanto a tela está visível.
  useEffect(() => {
    void carregar();
    const visivel = () => { if (document.visibilityState === "visible") void carregar(); };
    const t = setInterval(visivel, 60_000);
    document.addEventListener("visibilitychange", visivel);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", visivel); };
  }, [carregar]);

  // O aviso de liberação nova some sozinho.
  useEffect(() => {
    if (!nova) return;
    const t = setTimeout(() => setNova(null), 9000);
    return () => clearTimeout(t);
  }, [nova]);

  const filtrar = useCallback((menos?: Dim) => (regs ?? []).filter((r) =>
    (Object.keys(filtros) as Dim[]).every((d) => d === menos || !filtros[d] || r[d] === filtros[d])), [regs, filtros]);
  const lista = useMemo(() => filtrar(), [filtrar]);
  const alternar = (d: Dim, v: string) => setFiltros((f) => ({ ...f, [d]: f[d] === v ? "" : v }));

  const meses = useMemo(() => [...new Set((regs ?? []).map((r) => r.mes))].sort().reverse(), [regs]);
  // Cor fixa por transportadora (as 3 maiores), para não mudar quando filtra.
  const cores = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of regs ?? []) m.set(r.transp, (m.get(r.transp) ?? 0) + 1);
    return new Map([...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t], i) => [t, CORES[i]]));
  }, [regs]);
  const transps = useMemo(() => [...new Set((regs ?? []).map((r) => r.transp))].sort(), [regs]);

  const [dica, setDica] = useState<{ x: number; y: number; texto: string } | null>(null);
  useEffect(() => setDica(null), [filtros, aba]);
  const mostrarDica = (e: React.PointerEvent) => {
    const el = (e.target as Element).closest("[data-dica]");
    if (!el) { if (dica) setDica(null); return; }
    const r = el.getBoundingClientRect();
    setDica({ x: Math.max(100, Math.min(window.innerWidth - 100, r.left + r.width / 2)), y: Math.max(40, r.top - 6), texto: el.getAttribute("data-dica")! });
  };

  const extras = (["destino", "turno"] as const).filter((d) => filtros[d]);
  return (
    <div className="pn" onPointerMove={mostrarDica} onPointerDown={mostrarDica} onClick={() => setDica(null)} onPointerLeave={() => setDica(null)}>
      <style>{ESTILOS}</style>
      <header>
        <div className="pn-larg">
          <img src="/icon-192.png" alt="" width={52} height={52} />
          <div className="pn-tit">
            <h1>Liberação de carga</h1>
            <p>Expedição Fábrica Joinville · {filtros.mes ? nomeMes(filtros.mes) : "todos os meses"}</p>
          </div>
          <div className="pn-filtros">
            {extras.map((d) => <button key={d} type="button" className="pn-chip" onClick={() => alternar(d, filtros[d])} aria-label={`Tirar filtro ${filtros[d]}`}>{filtros[d]} <span aria-hidden="true">×</span></button>)}
            <label>Mês
              <select value={filtros.mes} onChange={(e) => setFiltros((f) => ({ ...f, mes: e.target.value }))}>
                <option value="">Todos os meses</option>
                {meses.map((m) => <option key={m} value={m}>{maiuscula(nomeMes(m))}</option>)}
              </select>
            </label>
            <label>Transportadora
              <select value={filtros.transp} onChange={(e) => setFiltros((f) => ({ ...f, transp: e.target.value }))}>
                <option value="">Todas</option>
                {transps.map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
          </div>
        </div>
      </header>

      <main className="pn-larg">
        {!regs ? (
          <p className="pn-aviso" role="status">{erro ? <>Não deu para carregar os dados. <button type="button" onClick={() => void carregar()}>Tentar de novo</button></> : "Carregando os dados…"}</p>
        ) : lista.length === 0 && aba !== 2 ? (
          <p className="pn-aviso">Nenhuma liberação com esses filtros. <button type="button" onClick={() => setFiltros(SEM_FILTRO)}>Limpar filtros</button></p>
        ) : aba === 0 ? (
          <VisaoGeral lista={lista} filtros={filtros} filtrar={filtrar} alternar={alternar} cores={cores} />
        ) : aba === 1 ? (
          <Correcoes lista={lista} filtros={filtros} filtrar={filtrar} alternar={alternar} cores={cores} />
        ) : (
          <Detalhe lista={lista} />
        )}
      </main>

      <footer>
        <div className="pn-larg">
          <nav role="tablist" aria-label="Páginas do painel">
            {ABAS.map((a, i) => <button key={a} type="button" role="tab" aria-selected={aba === i} onClick={() => setAba(i)}>{a}</button>)}
          </nav>
          <span className="pn-vivo">{erro && regs ? "Sem conexão, tentando de novo" : "Ao vivo"}{atualizado && ` · atualizado às ${atualizado}`} <Link to="/historico">Voltar ao histórico</Link></span>
        </div>
      </footer>
      <div role="status">{nova && <div className="pn-nova"><i />Nova liberação: {nova.placa}, {nova.transp} para {nova.destino}, {num(nova.paletes)} paletes</div>}</div>
      {dica && <div className="pn-dica" style={{ left: dica.x, top: dica.y }}>{dica.texto}</div>}
    </div>
  );
}

type AbaProps = { lista: Reg[]; filtros: Filtros; filtrar: (menos?: Dim) => Reg[]; alternar: (d: Dim, v: string) => void; cores: Map<string, string> };

/* ---------- visão geral ---------- */
function VisaoGeral({ lista, filtros, filtrar, alternar, cores }: AbaProps) {
  const total = lista.length;
  const refeitas = lista.filter((r) => r.refeita).length;
  const dias = new Set(lista.map((r) => r.dia)).size;
  const notas = soma(lista, (r) => r.notas);
  const paletes = soma(lista, paletesOk);
  const semPaletes = lista.filter((r) => !r.paletes).length;
  const demais = lista.filter((r) => r.paletes > MAX_PALETES).length;
  const certas = total ? ((total - refeitas) / total) * 100 : 0;

  // Com um mês escolhido, um ponto por dia; sem mês, um por semana (seg a dom).
  const pontos = useMemo<Ponto[]>(() => {
    const passo = filtros.mes ? 1 : 7;
    const grupo = (dia: number) => (passo === 1 ? dia : dia - ((dia + 3) % 7));
    const m = new Map<number, Ponto>();
    const ini = filtros.mes ? Date.parse(`${filtros.mes}-01T00:00:00Z`) / 86_400_000 : grupo(lista[0].dia);
    for (let d = ini; d <= lista[lista.length - 1].dia; d += passo) m.set(d, { dia: d, n: 0, ref: 0 });
    for (const r of lista) {
      const q = m.get(grupo(r.dia))!;
      q.n++;
      if (r.refeita) q.ref++;
    }
    return [...m.values()];
  }, [lista, filtros.mes]);

  const totais = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of lista) m.set(r.mes, (m.get(r.mes) ?? 0) + 1);
    return m;
  }, [lista]);

  const porTransp = contar(filtrar("transp"), "transp");
  const maiores = porTransp.filter((t) => cores.has(t.nome));
  const outras = porTransp.filter((t) => !cores.has(t.nome));
  const fatias: Fatia[] = maiores.map((t) => ({ ...t, cor: cores.get(t.nome)! }));
  if (outras.length === 1) fatias.push({ ...outras[0], cor: COR_OUTRAS });
  else if (outras.length) fatias.push({ nome: "Outras", n: outras.reduce((s, o) => s + o.n, 0), cor: COR_OUTRAS, dica: outras.map((o) => `${o.nome} ${num(o.n)}`).join(", ") });

  return (
    <div className="pn-geral">
      <div className="pn-kpis">
        <div className="pn-kpi pn-kpi1"><h2>Liberações</h2><b><Conta v={total} /></b><small>{num(refeitas)} {refeitas === 1 ? "foi refeita" : "foram refeitas"}</small></div>
        <div className="pn-kpi"><h2>Notas fiscais</h2><b><Conta v={notas} /></b><small>cada nota conta uma vez</small></div>
        <div className="pn-kpi"><h2>Paletes</h2><b><Conta v={paletes} /></b><small>{demais ? `${num(demais)} para conferir: mais de ${MAX_PALETES}` : semPaletes ? `${num(semPaletes)} ${semPaletes === 1 ? "carga" : "cargas"} com zero` : `${dec(paletes / total)} por carga`}</small></div>
        <div className="pn-kpi"><h2>Média por dia</h2><b><Conta v={total / dias} casas /></b><small>em {num(dias)} {dias === 1 ? "dia" : "dias"} com carga</small></div>
        <div className="pn-kpi pn-kpiAnel"><Anel valor={certas} /><div><h2>Certas de primeira</h2><b><Conta v={certas} casas /><i>%</i></b><small>{num(total - refeitas)} de {num(total)}</small></div></div>
      </div>

      <Cartao titulo="Ritmo das liberações" sub={filtros.mes ? "por dia" : "por semana, clique para abrir o mês"} lado={<span className="pn-leg"><i className="azul" />Total<i className="amb" />Refeitas</span>}>
        <Curva pontos={pontos} totais={totais} semanal={!filtros.mes} aoClicar={filtros.mes ? undefined : (mes) => alternar("mes", mes)} />
      </Cartao>
      <Cartao titulo="Transportadoras">
        <Rosca fatias={fatias} escolhida={filtros.transp} aoClicar={(n) => alternar("transp", n)} centro="liberações" />
      </Cartao>
      <Cartao titulo="Para onde as cargas vão" sub="clique para filtrar">
        <Fluxo lista={lista} cores={cores} alternar={alternar} />
      </Cartao>
      <Cartao titulo="Relógio do dia" sub="hora da liberação" lado={<Legenda />}>
        <Relogio lista={lista} />
      </Cartao>
    </div>
  );
}

function contar(regs: Reg[], dim: "transp" | "destino" | "turno") {
  const m = new Map<string, number>();
  for (const r of regs) m.set(r[dim], (m.get(r[dim]) ?? 0) + 1);
  return [...m].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n);
}

/* ---------- destinos e correções ---------- */
function Correcoes({ lista, filtros, filtrar, alternar }: AbaProps) {
  const refeitas = lista.filter((r) => r.refeita);
  const motivos = MOTIVOS.map((nome, i) => ({ nome, n: refeitas.filter((r) => r.motivos & (1 << i)).length }))
    .filter((m) => m.n).sort((a, b) => b.n - a.n);
  const turnos = contar(filtrar("turno"), "turno");
  const fatias = TURNOS.map((t, i) => ({ nome: t.nome, sub: t.sub, n: turnos.find((x) => x.nome === t.nome)?.n ?? 0, cor: [CORES[0], CORES[2]][i] }));
  return (
    <div className="pn-quatro">
      <Cartao titulo="Liberações por destino"><Barras regs={filtrar("destino")} dim="destino" filtros={filtros} alternar={alternar} /></Cartao>
      <Cartao titulo="O que mudou nas refeitas" sub={`${num(refeitas.length)} ${refeitas.length === 1 ? "liberação refeita" : "liberações refeitas"}`}>
        {motivos.length === 0 ? <p className="pn-nada">Nenhuma liberação refeita aqui.</p> : (
          <div className="pn-barras">{motivos.map((m) => (
            <div key={m.nome} className="pn-barra" data-dica={`${m.nome}: mudou em ${num(m.n)} de ${num(refeitas.length)}`}>
              <span>{m.nome}</span><div><i className="amb" style={{ width: `${(m.n / motivos[0].n) * 72}%` }} /><b>{num(m.n)}</b><small>· {pct(m.n, refeitas.length)}</small></div>
            </div>
          ))}</div>
        )}
      </Cartao>
      <Cartao titulo="Paletes expedidos" sub="acumulado"><Acumulado lista={lista} umMes={!!filtros.mes} /></Cartao>
      <Cartao titulo="Turnos"><Rosca fatias={fatias} escolhida={filtros.turno} aoClicar={(n) => alternar("turno", n)} centro="liberações" /></Cartao>
    </div>
  );
}

/* ---------- detalhe ---------- */
function Detalhe({ lista }: { lista: Reg[] }) {
  const [busca, setBusca] = useState("");
  const [qtd, setQtd] = useState(200);
  const achadas = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const r = [...lista].reverse();
    return q ? r.filter((x) => [ddmm(x.dia), x.transp, x.destino, x.motorista, x.conferente, x.placa].join(" ").toLowerCase().includes(q)) : r;
  }, [lista, busca]);
  return (
    <div className="pn-det">
      <Cartao titulo="Liberações" sub={num(achadas.length)}
        lado={<input value={busca} onChange={(e) => { setBusca(e.target.value); setQtd(200); }} placeholder="Motorista, placa, destino, data…" aria-label="Buscar liberações" />}>
        <Tabela regs={achadas.slice(0, qtd)} completa />
        {achadas.length === 0 && <p className="pn-nada">Nada encontrado com essa busca.</p>}
        {achadas.length > qtd && <button type="button" className="pn-mais" onClick={() => setQtd(qtd + 400)}>Mostrar mais ({num(achadas.length - qtd)} restantes)</button>}
      </Cartao>
    </div>
  );
}

/* ---------- peças ---------- */
function Cartao({ titulo: t, sub, lado, children }: { titulo: string; sub?: string; lado?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="pn-card pn-graf">
      <div className="pn-ct"><h2>{t}</h2>{sub && <small>{sub}</small>}{lado && <div className="pn-lado">{lado}</div>}</div>
      <div className="pn-corpo">{children}</div>
    </section>
  );
}

const Legenda = () => <span className="pn-leg"><i className="azul" />De primeira<i className="amb" />Refeitas</span>;

// Número que conta até o valor novo quando o filtro ou os dados mudam.
const semMovimento = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
function Conta({ v, casas }: { v: number; casas?: boolean }) {
  const [mostra, setMostra] = useState(0);
  const atual = useRef(0);
  useEffect(() => {
    const de = atual.current;
    if (semMovimento()) { atual.current = v; setMostra(v); return; }
    const t0 = performance.now();
    let q = 0;
    const anda = (t: number) => {
      const f = Math.min(1, Math.max(0, (t - t0) / 700));
      atual.current = f === 1 ? v : de + (v - de) * (1 - (1 - f) ** 3);
      setMostra(atual.current);
      if (f < 1) q = requestAnimationFrame(anda);
    };
    q = requestAnimationFrame(anda);
    return () => cancelAnimationFrame(q);
  }, [v]);
  return <>{casas ? dec(mostra) : num(Math.round(mostra))}</>;
}

function Anel({ valor }: { valor: number }) {
  const c = 2 * Math.PI * 33;
  return (
    <svg className="pn-anel" viewBox="0 0 80 80" aria-hidden="true">
      <circle cx="40" cy="40" r="33" stroke="#E9A23B" />
      <circle cx="40" cy="40" r="33" stroke="#2FB57C" className="sweep" strokeDasharray={`${(valor / 100) * c} ${c}`} transform="rotate(-90 40 40)" />
      <path d="M28 41l8.5 8.5L53 32" stroke="#2FB57C" strokeWidth="5" />
    </svg>
  );
}

type Fatia = { nome: string; n: number; cor: string; sub?: string; dica?: string };
function Rosca({ fatias, escolhida, aoClicar, centro }: { fatias: Fatia[]; escolhida: string; aoClicar: (nome: string) => void; centro: string }) {
  const total = fatias.reduce((s, f) => s + f.n, 0);
  const sel = fatias.find((f) => f.nome === escolhida);
  const c = 2 * Math.PI * 78;
  let antes = 0;
  return (
    <div className="pn-rosca">
      <svg viewBox="0 0 200 200" role="img" aria-label={fatias.map((f) => `${f.nome} ${pct(f.n, total)}`).join(", ")}>
        {fatias.map((f) => {
          const t = total ? (f.n / total) * c : 0;
          const ini = antes;
          antes += t;
          return <circle key={f.nome} cx="100" cy="100" r="78" stroke={f.cor} className={`sweep ${sel && sel !== f ? "apagada" : ""}`} strokeWidth={sel === f ? 34 : 27}
            strokeDasharray={`${Math.max(0, t - (t > 5 ? 3 : 0))} ${c}`} strokeDashoffset={-ini} transform="rotate(-90 100 100)" data-dica={`${f.nome}: ${num(f.n)} (${pct(f.n, total)})`} />;
        })}
        <text x="100" y="103" textAnchor="middle" className="grande"><Conta v={sel ? sel.n : total} /></text>
        <text x="100" y="123" textAnchor="middle">{sel ? sel.nome : centro}</text>
      </svg>
      <ul>
        {fatias.map((f) => {
          const dentro = <><i style={{ background: f.cor }} /><span>{f.nome}{f.sub && <em>{f.sub}</em>}</span><b>{pct(f.n, total)}</b><small>{num(f.n)}</small></>;
          return <li key={f.nome}>{f.nome === "Outras" ? <div data-dica={f.dica}>{dentro}</div> : <button type="button" aria-pressed={sel === f} className={sel && sel !== f ? "apagada" : ""} onClick={() => aoClicar(f.nome)}>{dentro}</button>}</li>;
        })}
      </ul>
    </div>
  );
}

// Curva suave que nunca passa do valor real (interpolação monotônica).
function suave(p: [number, number][]) {
  if (p.length < 2) return p.length ? `M${p[0]}` : "";
  const d = p.slice(1).map((q, i) => (q[1] - p[i][1]) / (q[0] - p[i][0]));
  const m = p.map((_, i) => (i === 0 ? d[0] : i === p.length - 1 ? d[i - 1] : d[i - 1] * d[i] <= 0 ? 0 : (2 * d[i - 1] * d[i]) / (d[i - 1] + d[i])));
  let s = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
  for (let i = 0; i < p.length - 1; i++) {
    const h = (p[i + 1][0] - p[i][0]) / 3;
    s += `C${[p[i][0] + h, p[i][1] + m[i] * h, p[i + 1][0] - h, p[i + 1][1] - m[i + 1] * h, ...p[i + 1]].map((v) => v.toFixed(1)).join()}`;
  }
  return s;
}

// Datas do eixo. Todos os meses: o último dia de cada mês (fechamento).
// Um mês só: 1, 5, 10... e o último dia dele.
const fimDoMes = (dia: number) => Date.UTC(data(dia).getUTCFullYear(), data(dia).getUTCMonth() + 1, 0) / 86_400_000;
function datasDoEixo(ini: number, fim: number, umMes: boolean, x: (d: number) => number) {
  let ds: number[] = [];
  if (umMes) {
    const um = fim - data(fim).getUTCDate() + 1;
    ds = [1, 5, 10, 15, 20, 25].map((d) => um + d - 1).concat(fim);
  } else for (let d = fimDoMes(ini); d <= fim; d = fimDoMes(d + 1)) ds.push(d);
  // Tela estreita: tira as que encostam, sempre mantendo a última.
  const ok: number[] = [];
  for (const d of ds.reverse()) if (!ok.length || x(ok[ok.length - 1]) - x(d) >= 42) ok.push(d);
  return ok;
}

type Ponto = { dia: number; n: number; ref: number };
function Curva({ pontos, totais, semanal, aoClicar }: { pontos: Ponto[]; totais: Map<string, number>; semanal: boolean; aoClicar?: (mes: string) => void }) {
  const [ref, { w, h }] = useTamanho();
  const maior = pontos.reduce((a, b) => (b.n > a.n ? b : a));
  const { topo, marcas } = escala(maior.n);
  const [E, D, C, B] = [42, 18, 26, 24];
  const larg = Math.max(0, w - E - D);
  // Posição pela data de verdade; a semana fica no meio dela (quinta-feira).
  const diaDe = (p: Ponto) => p.dia + (semanal ? 3 : 0);
  const ini = diaDe(pontos[0]);
  const fim = Math.max(fimDoMes(ini), fimDoMes(pontos[pontos.length - 1].dia));
  const px = (d: number) => E + ((d - ini) / Math.max(1, fim - ini)) * larg;
  const x = (i: number) => px(diaDe(pontos[i]));
  const y = (v: number) => C + (1 - v / topo) * Math.max(0, h - C - B);
  const vao = ((semanal ? 7 : 1) / Math.max(1, fim - ini)) * larg;
  const linha = suave(pontos.map((p, i) => [x(i), y(p.n)]));
  const linhaRef = suave(pontos.map((p, i) => [x(i), y(p.ref)]));
  const fecha = `L${x(pontos.length - 1)},${y(0)}L${x(0)},${y(0)}Z`;
  const iMaior = pontos.indexOf(maior);
  const mesDe = (dia: number) => new Date(dia * 86_400_000).toISOString().slice(0, 7);
  // Muda quando os dados mudam, para a curva ser desenhada de novo.
  const chave = `${pontos[0].dia}-${pontos.length}-${maior.n}`;
  return (
    <div ref={ref} className="pn-area">
      {w > 0 && h > 0 && (
        <svg width={w} height={h} role="group" aria-label={`Liberações por ${semanal ? "semana" : "dia"}`}>
          <defs>
            <linearGradient id="pnAzul" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4C93E8" stopOpacity=".55" /><stop offset="1" stopColor="#4C93E8" stopOpacity="0" /></linearGradient>
            <linearGradient id="pnAmb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#E9A23B" stopOpacity=".6" /><stop offset="1" stopColor="#E9A23B" stopOpacity=".05" /></linearGradient>
          </defs>
          {marcas.map((v) => <g key={v}><line x1={E} x2={w - D} y1={y(v)} y2={y(v)} className="gr" /><text x={E - 9} y={y(v) + 4} textAnchor="end">{curto(v)}</text></g>)}
          <g key={chave}>
            <path d={linha + fecha} fill="url(#pnAzul)" className="surge" />
            <path d={linha} className="lin desenha" pathLength={1} />
            <path d={linhaRef + fecha} fill="url(#pnAmb)" className="surge" />
            <path d={linhaRef} className="lin linAmb desenha" pathLength={1} />
          </g>
          {pontos.map((p, i) => {
            const abrir = aoClicar && (() => aoClicar(mesDe(diaDe(p))));
            return (
              <g key={p.dia} className={`pto ${abrir ? "clicavel" : ""}`} onClick={abrir}
                data-dica={`${semanal ? `${ddmm(p.dia)} a ${ddmm(p.dia + 6)}` : ddmm(p.dia)}: ${num(p.n)} ${p.n === 1 ? "liberação" : "liberações"}, ${num(p.ref)} ${p.ref === 1 ? "refeita" : "refeitas"}`}>
                <rect x={x(i) - vao / 2} y={C} width={Math.max(6, vao)} height={Math.max(0, h - C)} className="alvo" />
                <line x1={x(i)} x2={x(i)} y1={y(p.n)} y2={y(0)} className="guia" />
                <circle cx={x(i)} cy={y(p.n)} r="5.5" className={i === iMaior ? "azul fixo" : "azul"} />
              </g>
            );
          })}
          {datasDoEixo(ini, fim, !semanal, px).map((d) => (
            <g key={d}>
              {semanal && <line x1={px(d)} x2={px(d)} y1={C} y2={y(0)} className="fecha" />}
              <text x={px(d)} y={h - 5} textAnchor="middle" data-dica={semanal ? `${maiuscula(nomeMes(mesDe(d)))}: ${num(totais.get(mesDe(d)) ?? 0)} liberações` : undefined}>{ddmm(d)}</text>
            </g>
          ))}
          <text x={Math.min(w - D - 40, Math.max(E + 40, x(iMaior)))} y={y(maior.n) - 11} textAnchor="middle" className="val">pico: {num(maior.n)}</text>
        </svg>
      )}
    </div>
  );
}

// Transportadora -> destino. A largura da faixa é a quantidade de cargas e os
// pontinhos andando mostram o sentido (somem para quem desliga animações).
function Fluxo({ lista, cores, alternar }: { lista: Reg[]; cores: Map<string, string>; alternar: AbaProps["alternar"] }) {
  const [ref, { w, h }] = useTamanho();
  const [parado] = useState(semMovimento);
  const lado = (r: Reg) => (cores.has(r.transp) ? r.transp : "Outras");
  const ligacoes = new Map<string, number>();
  const esq = new Map<string, number>();
  const dir = new Map<string, number>();
  for (const r of lista) {
    const e = lado(r);
    esq.set(e, (esq.get(e) ?? 0) + 1);
    dir.set(r.destino, (dir.get(r.destino) ?? 0) + 1);
    ligacoes.set(`${e}|${r.destino}`, (ligacoes.get(`${e}|${r.destino}`) ?? 0) + 1);
  }
  const estreito = w < 520;
  const [E, D] = estreito ? [116, 108] : [150, 150];
  const montar = (m: Map<string, number>) => {
    const ord = [...m].sort((a, b) => (a[0] === "Outras" ? 1 : b[0] === "Outras" ? -1 : b[1] - a[1]));
    const [min, folga] = [12, 9];
    const livre = Math.max(0, h - 8 - ord.length * min - (ord.length - 1) * folga);
    let y = 4;
    return new Map(ord.map(([nome, n]) => {
      const alt = min + (n / lista.length) * livre;
      const no = { n, y, alt, usado: 0 };
      y += alt + folga;
      return [nome, no] as const;
    }));
  };
  const A = montar(esq);
  const Z = montar(dir);
  const [xa, xz] = [E, w - D];
  const meio = (xa + xz) / 2;
  const faixas = [...A.keys()].flatMap((e) => [...Z.keys()].flatMap((d) => {
    const n = ligacoes.get(`${e}|${d}`);
    if (!n) return [];
    const a = A.get(e)!;
    const z = Z.get(d)!;
    const [ta, tz] = [(n / a.n) * a.alt, (n / z.n) * z.alt];
    const [ya, yz] = [a.y + a.usado, z.y + z.usado];
    a.usado += ta;
    z.usado += tz;
    const cor = cores.get(e) ?? COR_OUTRAS;
    return [{
      id: `${e}|${d}`, e, d, n, cor, esp: Math.min(ta, tz),
      area: `M${xa},${ya}C${meio},${ya} ${meio},${yz} ${xz},${yz}V${yz + tz}C${meio},${yz + tz} ${meio},${ya + ta} ${xa},${ya + ta}Z`,
      centro: `M${xa},${ya + ta / 2}C${meio},${ya + ta / 2} ${meio},${yz + tz / 2} ${xz},${yz + tz / 2}`,
    }];
  }));
  const no = (nome: string, o: { n: number; y: number; alt: number }, esquerda: boolean) => {
    const clicar = nome === "Outras" ? undefined : () => alternar(esquerda ? "transp" : "destino", nome);
    const x = esquerda ? xa - 9 : xz;
    return (
      <g key={nome} className={clicar ? "no clicavel" : "no"} onClick={clicar} data-dica={`${nome}: ${num(o.n)} (${pct(o.n, lista.length)})`}
        {...(clicar && { role: "button", tabIndex: 0, "aria-label": `Filtrar ${nome}`, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); clicar(); } } })}>
        <rect x={esquerda ? 0 : xz} y={o.y - 4} width={esquerda ? xa : D} height={o.alt + 8} className="alvo" />
        <rect x={x} y={o.y} width={9} height={o.alt} rx={4.5} fill={esquerda ? cores.get(nome) ?? COR_OUTRAS : "#CFE2FA"} />
        <text x={esquerda ? xa - 18 : xz + 18} y={o.y + o.alt / 2 + 5} textAnchor={esquerda ? "end" : "start"} className="nome">{nome} <tspan>{num(o.n)}</tspan></text>
      </g>
    );
  };
  return (
    <div ref={ref} className="pn-area pn-fluxo">
      {w > 0 && h > 0 && (
        <svg width={w} height={h} role="group" aria-label="Fluxo de transportadoras para destinos">
          {faixas.map((f) => <path key={f.id} d={f.area} fill={f.cor} className="faixa" data-dica={`${f.e} para ${f.d}: ${num(f.n)}`} />)}
          {!parado && faixas.map((f) => {
            const qtd = Math.max(1, Math.round((f.n / lista.length) * 12));
            return Array.from({ length: qtd }, (_, i) => (
              <circle key={`${f.id}${i}`} r={Math.max(1.6, Math.min(3.4, f.esp / 5))} className="gota">
                <animateMotion path={f.centro} dur="6s" begin={`${(-6 * (i + 0.5)) / qtd - f.n % 5}s`} repeatCount="indefinite" />
              </circle>
            ));
          })}
          {[...A].map(([n, o]) => no(n, o, true))}
          {[...Z].map(([n, o]) => no(n, o, false))}
        </svg>
      )}
    </div>
  );
}

// 24 horas em volta do relógio: quanto mais longe do centro, mais liberações.
function Relogio({ lista }: { lista: Reg[] }) {
  const horas = Array.from({ length: 24 }, (_, h) => {
    const rs = lista.filter((r) => r.hora === h);
    return { h, n: rs.length, ref: rs.filter((r) => r.refeita).length };
  });
  const pico = horas.reduce((a, b) => (b.n > a.n ? b : a));
  const [R0, R1] = [40, 104];
  const raio = (v: number) => R0 + (v / pico.n) * (R1 - R0);
  const pt = (r: number, g: number) => `${(130 + r * Math.sin(g)).toFixed(2)},${(130 - r * Math.cos(g)).toFixed(2)}`;
  const gomo = (h: number, r0: number, r1: number) => {
    const [a, b] = [((h + 0.07) / 24) * 2 * Math.PI, ((h + 0.93) / 24) * 2 * Math.PI];
    return `M${pt(r0, a)}L${pt(r1, a)}A${r1},${r1} 0 0 1 ${pt(r1, b)}L${pt(r0, b)}A${r0},${r0} 0 0 0 ${pt(r0, a)}Z`;
  };
  return (
    <div className="pn-relogio">
      <svg viewBox="0 0 260 260" role="img" aria-label={`Hora com mais liberações: ${pico.h}h, com ${num(pico.n)}`}>
        {[1 / 3, 2 / 3, 1].map((f) => <circle key={f} cx="130" cy="130" r={R0 + f * (R1 - R0)} className="volta" />)}
        <g key={`${lista.length}-${pico.h}`} className="abre">
          {horas.map((o) => (
            <g key={o.h} className="gomo" data-dica={`Das ${o.h}h às ${o.h + 1}h: ${num(o.n)} ${o.n === 1 ? "liberação" : "liberações"}, ${num(o.ref)} ${o.ref === 1 ? "refeita" : "refeitas"}`}>
              <path d={gomo(o.h, R0, R1)} className="alvo" />
              {o.n > o.ref && <path d={gomo(o.h, R0, raio(o.n - o.ref))} className="azul" />}
              {o.ref > 0 && <path d={gomo(o.h, raio(o.n - o.ref) + 0.8, raio(o.n) + 0.8)} className="amb" />}
            </g>
          ))}
        </g>
        {[0, 3, 6, 9, 12, 15, 18, 21].map((h) => {
          const [x, y] = pt(119, (h / 24) * 2 * Math.PI).split(",").map(Number);
          return <text key={h} x={x} y={y + 4} textAnchor="middle">{h}h</text>;
        })}
        <text x="130" y="131" textAnchor="middle" className="grande">{pico.h}h</text>
        <text x="130" y="147" textAnchor="middle">pico</text>
      </svg>
    </div>
  );
}

function Barras({ regs, dim, filtros, alternar }: { regs: Reg[]; dim: "transp" | "destino"; filtros: Filtros; alternar: AbaProps["alternar"] }) {
  const m = new Map<string, { n: number; ref: number }>();
  for (const r of regs) {
    const o = m.get(r[dim]) ?? { n: 0, ref: 0 };
    o.n++;
    if (r.refeita) o.ref++;
    m.set(r[dim], o);
  }
  const itens = [...m].map(([nome, o]) => ({ nome, ...o })).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...itens.map((i) => i.n));
  return (
    <div className="pn-barras">
      {itens.map((i) => (
        <button key={i.nome} type="button" aria-pressed={filtros[dim] === i.nome} onClick={() => alternar(dim, i.nome)}
          className={`pn-barra ${filtros[dim] && filtros[dim] !== i.nome ? "apagada" : ""}`}
          data-dica={`${i.nome}: ${num(i.n)}, com ${num(i.ref)} refeitas (${pct(i.ref, i.n)})`}>
          <span>{i.nome}</span>
          <div><i className="azul" style={{ width: `${(i.n / max) * 72}%` }} /><b>{num(i.n)}</b><small>· {pct(i.n, regs.length)}</small></div>
        </button>
      ))}
    </div>
  );
}

function Tabela({ regs, completa }: { regs: Reg[]; completa?: boolean }) {
  return (
    <div className="pn-tab">
      <table>
        <thead><tr><th>Data</th><th>Hora</th><th>Placa</th><th>Transportadora</th><th>Destino</th><th>Motorista</th>{completa && <th>Conferente</th>}<th className="d">Notas</th><th>Paletes</th><th>Resultado</th></tr></thead>
        <tbody>
          {regs.map((r, i) => (
            <tr key={i}>
              <td className="f">{ddmm(r.dia)}</td><td className="f">{pad(r.hora)}:{pad(r.min % 60)}</td><td className="m">{r.placa}</td>
              <td>{r.transp}</td><td>{r.destino}</td><td>{r.motorista}</td>{completa && <td>{r.conferente}</td>}<td className="d">{r.notas}</td>
              <td><span className="pn-pal"><i style={{ width: Math.min(90, r.paletes * 1.5) }} />{r.paletes > MAX_PALETES ? "conferir" : r.paletes}</span></td>
              <td><span className={r.refeita ? "ref" : "ok"}><svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9" />{r.refeita ? <path d="M12.6 7A4 4 0 1 0 13 9.6M13 4.6V7.2h-2.6" /> : <path d="M5 9.3l2.7 2.7L13 6.6" />}</svg>{r.refeita ? "Refeita" : "De primeira"}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Mede a área livre do cartão para o gráfico ocupar tudo.
function useTamanho() {
  const ref = useRef<HTMLDivElement>(null);
  const [t, setT] = useState({ w: 0, h: 0 });
  useEffect(() => {
    if (!ref.current) return;
    const o = new ResizeObserver(([e]) => setT({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    o.observe(ref.current);
    return () => o.disconnect();
  }, []);
  return [ref, t] as const;
}
function escala(max: number) {
  const base = 10 ** Math.floor(Math.log10(Math.max(max, 1) / 3 || 1));
  const passo = Math.max(1, [1, 2, 5, 10].map((k) => k * base).find((p) => max / p <= 4) ?? 10 * base);
  const topo = Math.max(passo, Math.ceil(max / passo) * passo);
  return { topo, marcas: Array.from({ length: Math.round(topo / passo) + 1 }, (_, i) => i * passo) };
}
const curto = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("pt-BR")} mil` : String(n));

function Acumulado({ lista, umMes }: { lista: Reg[]; umMes: boolean }) {
  const [ref, { w, h }] = useTamanho();
  const pontos = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of lista) m.set(r.dia, (m.get(r.dia) ?? 0) + paletesOk(r));
    let s = 0;
    return [...m].sort((a, b) => a[0] - b[0]).map(([dia, v]) => ({ dia, v, total: (s += v) }));
  }, [lista]);
  const fim = pontos[pontos.length - 1];
  const ini = umMes ? fimDoMes(fim.dia) - data(fimDoMes(fim.dia)).getUTCDate() + 1 : pontos[0].dia - 1;
  const fecha = fimDoMes(fim.dia);
  const { topo, marcas } = escala(fim.total);
  const [E, D, C, B] = [56, 22, 24, 24];
  const x = (d: number) => E + ((d - ini) / (fecha - ini)) * Math.max(0, w - E - D);
  const y = (v: number) => C + (1 - v / topo) * Math.max(0, h - C - B);
  // Degraus: o total só sobe no dia em que teve carga.
  const linha = `M${x(ini)},${y(0)}` + pontos.map((p) => `H${x(p.dia).toFixed(1)}V${y(p.total).toFixed(1)}`).join("");
  const datas = datasDoEixo(ini, fecha, umMes, x);
  return (
    <div ref={ref} className="pn-area">
      {w > 0 && h > 0 && (
        <svg width={w} height={h} role="img" aria-label={`Paletes acumulados: ${num(fim.total)}`}>
          {marcas.map((v) => <g key={v}><line x1={E} x2={w - D} y1={y(v)} y2={y(v)} className="gr" /><text x={E - 9} y={y(v) + 4} textAnchor="end">{curto(v)}</text></g>)}
          {datas.map((d) => <text key={d} x={x(d)} y={h - 5} textAnchor="middle">{ddmm(d)}</text>)}
          <path d={`${linha}V${y(0)}Z`} className="sob" /><path d={linha} className="lin" />
          <circle cx={x(fim.dia)} cy={y(fim.total)} r="4.5" className="azul" />
          <text x={x(fim.dia)} y={y(fim.total) - 9} textAnchor="end" className="val">{num(fim.total)}</text>
          {pontos.map((p, i) => {
            const de = i ? x(pontos[i - 1].dia) : x(ini);
            return <rect key={p.dia} x={de} y={C} width={Math.max(1, x(p.dia) - de)} height={Math.max(0, h - C - B)} className="alvo" data-dica={`${ddmm(p.dia)}: ${num(p.v)} no dia, ${num(p.total)} no total`} />;
          })}
        </svg>
      )}
    </div>
  );
}

const ESTILOS = `
.pn { --fundo:#04132B; --card:#0A2850; --borda:#1E4A80; --txt:#EAF2FC; --fraco:#9DB7D6; --azul:#4C93E8; --amb:#E9A23B; --ok:#2FB57C;
  min-height:100vh; display:flex; flex-direction:column; color:var(--txt); font:400 14px/1.35 "Segoe UI","Barlow",system-ui,sans-serif; color-scheme:dark;
  background:linear-gradient(rgba(90,150,220,.045) 1px,transparent 1px) 0 0/28px 28px,linear-gradient(90deg,rgba(90,150,220,.045) 1px,transparent 1px) 0 0/28px 28px,radial-gradient(90% 70% at 8% 90%,#0B3A5E 0%,transparent 60%),var(--fundo); }
.pn-larg { width:100%; max-width:1880px; margin:0 auto; padding:0 clamp(14px,2.2vw,40px); }
.pn :focus-visible { outline:2px solid #F2C14E; outline-offset:2px; }
.pn header { background:linear-gradient(90deg,#0A4168,#062447 55%,#041A38); border-bottom:2px solid #B08A3C; }
.pn header .pn-larg { display:flex; align-items:center; flex-wrap:wrap; gap:12px 18px; padding-top:13px; padding-bottom:13px; }
.pn header img { border-radius:10px; background:#fff; padding:3px; }
.pn-tit { flex:1 1 260px; }
.pn h1 { font-size:22px; font-weight:600; line-height:1.2; }
.pn-tit p { color:var(--fraco); }
.pn-filtros { display:flex; flex-wrap:wrap; gap:10px; align-items:center; }
.pn-filtros label { display:flex; align-items:center; gap:8px; height:42px; padding-left:14px; border:1px solid #2C5A8F; border-radius:999px; background:#0D2F5A; color:var(--fraco); font-weight:600; }
.pn-filtros select { height:40px; min-width:150px; padding:0 10px 0 2px; background:transparent; color:#fff; font:600 15px "Segoe UI",sans-serif; cursor:pointer; border-radius:999px; margin-right:12px; }
.pn-filtros option { background:#0D2F5A; color:#fff; }
.pn-chip { height:42px; padding:0 18px; border-radius:999px; background:var(--azul); color:#04132B; font-weight:700; }
.pn main { flex:1; min-height:0; padding-top:14px; padding-bottom:14px; display:flex; flex-direction:column; }
.pn-aviso { margin:auto; padding:60px 10px; font-size:17px; color:var(--fraco); text-align:center; }
.pn-aviso button { color:#fff; font-weight:600; text-decoration:underline; }
.pn-card { min-width:0; border-radius:26px; background:linear-gradient(160deg,rgba(24,74,134,.62),rgba(10,40,80,.72) 60%,rgba(8,34,70,.8)); }
.pn-geral,.pn-quatro,.pn-det { flex:1; min-height:0; display:grid; gap:14px; }
.pn-kpis { display:grid; gap:14px 10px; grid-template-columns:repeat(2,minmax(0,1fr)); align-items:center; padding:4px 10px; }
.pn-kpi1,.pn-kpiAnel { grid-column:1/-1; }
.pn-kpi h2 { font-size:15px; font-weight:400; color:#BBD0EA; }
.pn-kpi b { display:block; font-size:36px; line-height:1.15; font-weight:600; font-variant-numeric:tabular-nums; }
.pn-kpi1 b { font-size:60px; line-height:1; color:#FFD27A; }
.pn-kpi b i { font-style:normal; font-size:18px; }
.pn-kpi small { color:var(--fraco); font-size:13.5px; }
.pn-kpiAnel { display:flex; align-items:center; gap:16px; }
.pn-anel { flex:none; width:92px; fill:none; stroke-width:9; stroke-linecap:round; stroke-linejoin:round; }
.pn .sweep { transition:stroke-dasharray .8s cubic-bezier(.2,.8,.2,1),stroke-dashoffset .8s cubic-bezier(.2,.8,.2,1),stroke-width .25s,opacity .25s; animation:pnSweep 1s cubic-bezier(.2,.8,.2,1) both; }
@keyframes pnSweep { from { stroke-dasharray:0 600; } }
.pn-rosca { flex:1; min-height:0; display:flex; align-items:center; gap:clamp(12px,2vw,30px); }
.pn-rosca svg { flex:0 1 auto; width:min(46%,250px); max-height:100%; fill:none; overflow:visible; }
.pn-rosca text,.pn-relogio text { fill:var(--fraco); font-size:12.5px; } .pn-relogio text { font-size:13.5px; } .pn-rosca .grande { font-size:33px; font-weight:600; fill:#fff; } .pn-relogio .grande { font-size:23px; font-weight:600; fill:#fff; }
.pn-rosca ul { flex:1; min-width:0; display:flex; flex-direction:column; gap:3px; }
.pn-rosca li > * { width:100%; display:grid; grid-template-columns:12px minmax(0,1fr) auto 46px; align-items:center; gap:10px; padding:5px 10px; border-radius:999px; text-align:left; font-size:15px; }
.pn-rosca li button:hover { background:rgba(120,175,240,.13); } .pn-rosca li button[aria-pressed=true] { background:rgba(120,175,240,.2); }
.pn-rosca li i { width:12px; height:12px; border-radius:50%; } .pn-rosca li b { font-weight:600; } .pn-rosca li small { color:var(--fraco); text-align:right; font-size:13.5px; }
.pn-rosca em { display:block; font-style:normal; font-size:12px; line-height:1.25; color:var(--fraco); }
.pn .apagada { opacity:.32; }
.pn-area .lin.linAmb { stroke:var(--amb); stroke-width:2.2; }
.pn-area .desenha { stroke-dasharray:1; animation:pnDesenha 1.3s cubic-bezier(.4,0,.2,1) both; } @keyframes pnDesenha { from { stroke-dashoffset:1; } to { stroke-dashoffset:0; } }
.pn-area .surge { animation:pnSurge 1.1s ease-out both; } @keyframes pnSurge { from { opacity:0; } }
.pn-area .pto circle { opacity:0; stroke:#fff; stroke-width:2; } .pn-area .pto .fixo,.pn-area .pto:hover circle { opacity:1; }
.pn-area .fecha { stroke:#2C5A8F; stroke-dasharray:2 5; pointer-events:none; } .pn-area .guia { stroke:#8FB4E2; stroke-dasharray:3 4; opacity:0; } .pn-area .pto:hover .guia { opacity:.8; }
.pn-fluxo .faixa { opacity:.34; transition:opacity .2s; } .pn-fluxo .faixa:hover { opacity:.7; }
.pn-fluxo .gota { fill:#fff; opacity:.85; pointer-events:none; }
.pn-fluxo .nome { fill:#fff; font-size:14.5px; } .pn-fluxo .nome tspan { fill:var(--fraco); font-size:13px; }
.pn-fluxo .no:hover .nome { text-decoration:underline; }
.pn-relogio { flex:1; min-height:0; display:flex; justify-content:center; } .pn-relogio svg { height:100%; width:100%; max-height:420px; }
.pn-relogio .volta { fill:none; stroke:#21497C; stroke-dasharray:2 5; } .pn-relogio .azul { fill:var(--azul); } .pn-relogio .amb { fill:var(--amb); } .pn-relogio .alvo { fill:transparent; }
.pn-relogio .gomo:hover .alvo { fill:rgba(120,175,240,.16); }
.pn-relogio .abre { transform-origin:130px 130px; animation:pnAbre .8s cubic-bezier(.2,.9,.25,1) both; } @keyframes pnAbre { from { transform:scale(.45) rotate(-50deg); opacity:0; } }
.pn-nova { position:fixed; right:24px; bottom:62px; z-index:40; display:flex; align-items:center; gap:11px; max-width:calc(100vw - 32px); padding:12px 20px; border-radius:999px; background:#2FB57C; color:#04200F; font-weight:600; font-size:15px; animation:pnChega .5s cubic-bezier(.2,1.3,.4,1) both; }
.pn-nova i { flex:none; width:10px; height:10px; border-radius:50%; background:#04200F; } @keyframes pnChega { from { transform:translateX(60px); opacity:0; } }
@media (prefers-reduced-motion:reduce) { .pn *,.pn *::before { animation:none!important; transition:none!important; } .pn-area .desenha { stroke-dasharray:none; } }
.pn-graf { display:flex; flex-direction:column; padding:16px 22px; min-height:0; }
.pn-ct { display:flex; align-items:center; flex-wrap:wrap; gap:4px 12px; margin-bottom:8px; }
.pn-ct h2 { font-size:17px; font-weight:600; line-height:1.15; }
.pn-ct small { color:var(--fraco); font-size:13.5px; }
.pn-lado { margin-left:auto; color:var(--fraco); font-weight:600; font-size:13.5px; }
.pn-lado input { width:min(300px,70vw); height:36px; padding:0 12px; border:1px solid #2C5A8F; border-radius:8px; background:#071D3D; color:#fff; font-weight:400; }
.pn-lado input::placeholder { color:#86A2C4; }
.pn-leg { display:flex; align-items:center; } .pn-leg i { width:11px; height:11px; border-radius:3px; margin:0 6px 0 14px; }
.pn i.azul { background:var(--azul); } .pn i.amb { background:var(--amb); }
.pn-corpo { flex:1; min-height:0; display:flex; flex-direction:column; }
.pn-area { flex:1; min-height:220px; position:relative; }
.pn-area svg { position:absolute; inset:0; }
.pn-area text { fill:var(--fraco); font-size:13px; } .pn-area .val { fill:#fff; font-weight:600; font-size:14px; }
.pn-area .gr { stroke:#1B4272; } .pn-area rect.azul,.pn-area circle.azul { fill:var(--azul); } .pn-area rect.amb { fill:var(--amb); }
.pn-area .alvo { fill:transparent; } .pn-area .col:hover .alvo { fill:rgba(120,175,240,.1); } .pn-area .clicavel { cursor:pointer; }
.pn-area .lin { fill:none; stroke:var(--azul); stroke-width:2.6; stroke-linejoin:round; } .pn-area .sob { fill:rgba(76,147,232,.16); }
.pn-barras { flex:1; display:flex; flex-direction:column; justify-content:space-evenly; gap:2px; }
.pn-barra { line-height:1.2; display:grid; grid-template-columns:minmax(96px,28%) minmax(0,1fr); align-items:center; gap:10px; padding:1px 6px 1px 0; border-radius:6px; text-align:left; font-size:15px; color:inherit; }
button.pn-barra:hover { background:rgba(120,175,240,.09); }
.pn-barra.apagada { opacity:.38; }
.pn-barra em { display:block; font-style:normal; font-size:12.5px; color:var(--fraco); }
.pn-barra div { display:flex; align-items:center; white-space:nowrap; }
.pn-barra i { height:16px; min-width:16px; border-radius:999px; transition:width .7s cubic-bezier(.2,.8,.2,1); animation:pnCresce .8s cubic-bezier(.2,.8,.2,1) both; } @keyframes pnCresce { from { width:0; } } .pn-barra b { margin:0 6px 0 10px; font-weight:600; } .pn-barra small { color:var(--fraco); font-size:13.5px; }
.pn-tab { flex:1; min-height:0; overflow:auto; max-height:420px; scrollbar-width:thin; scrollbar-color:#2C5A8F transparent; }
.pn-tab table { width:100%; border-collapse:collapse; white-space:nowrap; font-size:14px; }
.pn-tab th { position:sticky; top:0; z-index:1; background:#0C2D58; color:#BBD0EA; font-weight:600; font-size:13px; text-align:left; padding:6px 12px 7px 2px; box-shadow:inset 0 -1px #2C5A8F; }
.pn-tab td { padding:4.5px 12px 4.5px 2px; border-bottom:1px solid #143A69; }
.pn-tab .d { text-align:right; padding-right:22px; } .pn-tab .f { color:var(--fraco); } .pn-tab .m { font-family:Consolas,ui-monospace,monospace; }
.pn-pal { display:flex; align-items:center; gap:8px; } .pn-pal i { height:12px; background:#2D5F9E; }
.pn-tab .ok,.pn-tab .ref { display:inline-flex; align-items:center; gap:7px; font-weight:600; }
.pn-tab svg { width:17px; height:17px; fill:none; stroke:#fff; stroke-width:1.9; stroke-linecap:round; stroke-linejoin:round; } .pn-tab circle { stroke:none; fill:var(--ok); }
.pn-tab .ref { color:#F6C477; } .pn-tab .ref circle { fill:var(--amb); } .pn-tab .ref svg { stroke:#2A1C02; }
.pn-nada { margin:auto; color:var(--fraco); } .pn-mais { margin:10px auto 0; padding:8px 16px; border:1px solid #2C5A8F; border-radius:8px; font-weight:600; }
.pn footer { position:sticky; bottom:0; z-index:5; background:#020B1C; border-top:1px solid #16365F; }
.pn footer .pn-larg { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0 16px; }
.pn nav { display:flex; gap:4px; overflow-x:auto; padding:6px 0; } .pn nav button { padding:6px 16px; border-radius:999px; color:var(--fraco); white-space:nowrap; } .pn nav button:hover { color:#fff; }
.pn nav button[aria-selected=true] { color:#2A1C02; font-weight:600; background:#F2C14E; }
.pn-vivo { color:var(--fraco); padding:6px 0; } .pn-vivo a { margin-left:8px; color:#A9CCF7; text-decoration:underline; }
.pn-dica { position:fixed; z-index:50; transform:translate(-50%,-100%); pointer-events:none; width:max-content; max-width:min(380px,92vw); padding:6px 11px; border-radius:7px; background:#EAF2FC; color:#04132B; font-weight:600; font-size:13.5px; }
@media (max-width:520px) { .pn-graf { padding:16px; } .pn-kpi:not(.pn-kpi1) b { font-size:30px; } .pn-rosca { flex-direction:column; } .pn-rosca svg { width:210px; } .pn-rosca ul { width:100%; } .pn-fluxo { min-height:300px; } .pn-fluxo .nome { font-size:12.5px; } .pn-fluxo .nome tspan { font-size:11.5px; } .pn-filtros,.pn-filtros label { width:100%; } .pn-filtros select { flex:1; } }
@media (min-width:1000px) {
  .pn-kpis { grid-column:1/-1; grid-template-columns:1.25fr 1fr 1fr 1fr 1.45fr; } .pn-kpi1,.pn-kpiAnel { grid-column:auto; } .pn-kpiAnel { justify-content:flex-end; }
  .pn-geral { grid-template-columns:1.62fr 1fr; grid-template-rows:auto minmax(0,1fr) minmax(0,1.3fr); }
  .pn-quatro { grid-template-columns:1fr 1fr; grid-template-rows:repeat(2,minmax(0,1fr)); }
}
@media (min-width:1000px) and (min-height:680px) {
  .pn { height:100vh; overflow:hidden; } .pn-area { min-height:0; } .pn-tab { max-height:none; } .pn-corpo { overflow-y:auto; scrollbar-width:thin; scrollbar-color:#2C5A8F transparent; }
}
`;
