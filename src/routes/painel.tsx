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
        setRegs(abrirPacote(r.pacote));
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

  const filtrar = useCallback((menos?: Dim) => (regs ?? []).filter((r) =>
    (Object.keys(filtros) as Dim[]).every((d) => d === menos || !filtros[d] || r[d] === filtros[d])), [regs, filtros]);
  const lista = useMemo(() => filtrar(), [filtrar]);
  const alternar = (d: Dim, v: string) => setFiltros((f) => ({ ...f, [d]: f[d] === v ? "" : v }));

  const meses = useMemo(() => [...new Set((regs ?? []).map((r) => r.mes))].sort().reverse(), [regs]);
  const transps = useMemo(() => [...new Set((regs ?? []).map((r) => r.transp))].sort(), [regs]);

  const [dica, setDica] = useState<{ x: number; y: number; texto: string } | null>(null);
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
          <VisaoGeral lista={lista} filtros={filtros} filtrar={filtrar} alternar={alternar} />
        ) : aba === 1 ? (
          <Correcoes lista={lista} filtros={filtros} filtrar={filtrar} alternar={alternar} />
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
      {dica && <div className="pn-dica" style={{ left: dica.x, top: dica.y }}>{dica.texto}</div>}
    </div>
  );
}

type AbaProps = { lista: Reg[]; filtros: Filtros; filtrar: (menos?: Dim) => Reg[]; alternar: (d: Dim, v: string) => void };

/* ---------- visão geral ---------- */
function VisaoGeral({ lista, filtros, filtrar, alternar }: AbaProps) {
  const total = lista.length;
  const refeitas = lista.filter((r) => r.refeita).length;
  const dias = new Set(lista.map((r) => r.dia)).size;
  const notas = soma(lista, (r) => r.notas);
  const paletes = soma(lista, paletesOk);
  const semPaletes = lista.filter((r) => !r.paletes).length;
  const demais = lista.filter((r) => r.paletes > MAX_PALETES).length;
  const certas = total ? ((total - refeitas) / total) * 100 : 0;
  const ultimas = useMemo(() => [...lista].reverse().slice(0, 60), [lista]);

  // Com um mês escolhido, uma coluna por dia; sem mês, uma por mês.
  const colunas = useMemo<Coluna[]>(() => {
    if (!filtros.mes) {
      return [...new Set(lista.map((r) => r.mes))].sort().map((m) => {
        const rs = lista.filter((r) => r.mes === m);
        const ref = rs.filter((r) => r.refeita).length;
        return { chave: m, rotulo: maiuscula(MESES[Number(m.slice(5)) - 1]), a: rs.length - ref, b: ref, dica: nomeMes(m) };
      });
    }
    const [a, m] = filtros.mes.split("-").map(Number);
    return Array.from({ length: new Date(Date.UTC(a, m, 0)).getUTCDate() }, (_, i) => {
      const rs = lista.filter((r) => data(r.dia).getUTCDate() === i + 1);
      const ref = rs.filter((r) => r.refeita).length;
      return { chave: String(i + 1), rotulo: String(i + 1), a: rs.length - ref, b: ref, dica: `${pad(i + 1)}/${pad(m)}` };
    });
  }, [lista, filtros.mes]);

  return (
    <div className="pn-geral">
      <div className="pn-kpis">
        <div className="pn-card pn-kpi pn-kpi1">
          <h2>Liberações</h2><b>{num(total)}</b>
          <small>{num(refeitas)} {refeitas === 1 ? "foi refeita" : "foram refeitas"}</small>
          <Mini valores={colunas.map((c) => c.a + c.b)} />
        </div>
        <div className="pn-card pn-kpi"><h2>Notas fiscais</h2><b>{num(notas)}</b><small>cada nota conta uma vez</small></div>
        <div className="pn-card pn-kpi"><h2>Paletes</h2><b>{num(paletes)}</b><small>{demais ? `${num(demais)} para conferir: mais de ${MAX_PALETES}` : semPaletes ? `${num(semPaletes)} ${semPaletes === 1 ? "carga" : "cargas"} com zero` : `${dec(paletes / total)} por carga`}</small></div>
        <div className="pn-card pn-kpi">
          <h2>Certas de primeira</h2><b>{dec(certas)}<i>%</i></b><small>{num(total - refeitas)} de {num(total)}</small>
          <Anel valor={certas} />
        </div>
        <div className="pn-card pn-kpi"><h2>Média por dia</h2><b>{dec(total / dias)}</b><small>em {num(dias)} {dias === 1 ? "dia" : "dias"} com carga</small></div>
      </div>

      <Cartao titulo={filtros.mes ? "Liberações por dia" : "Liberações por mês"} sub={filtros.mes ? undefined : "clique no mês para ver os dias"} lado={<Legenda />}>
        <Colunas itens={colunas} aoClicar={filtros.mes ? undefined : (c) => alternar("mes", c)} />
      </Cartao>
      <Cartao titulo="Liberações por transportadora">
        <Barras regs={filtrar("transp")} dim="transp" filtros={filtros} alternar={alternar} />
      </Cartao>
      <Cartao titulo="Últimas liberações" lado={<span>{num(ultimas.length)} mais recentes</span>}>
        <Tabela regs={ultimas} />
      </Cartao>
      <Cartao titulo="Paletes expedidos" sub="acumulado">
        <Acumulado lista={lista} />
      </Cartao>
    </div>
  );
}

/* ---------- destinos e correções ---------- */
function Correcoes({ lista, filtros, filtrar, alternar }: AbaProps) {
  const refeitas = lista.filter((r) => r.refeita);
  const motivos = MOTIVOS.map((nome, i) => ({ nome, n: refeitas.filter((r) => r.motivos & (1 << i)).length }))
    .filter((m) => m.n).sort((a, b) => b.n - a.n);
  const horas = Array.from({ length: 24 }, (_, h) => {
    const rs = lista.filter((r) => r.hora === h);
    const ref = rs.filter((r) => r.refeita).length;
    return { chave: String(h), rotulo: `${h}h`, a: rs.length - ref, b: ref, dica: `Das ${h}h às ${h + 1}h` };
  });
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
      <Cartao titulo="Movimento por hora" sub="hora em que a liberação foi feita" lado={<Legenda />}><Colunas itens={horas} /></Cartao>
      <Cartao titulo="Liberações por turno"><Barras regs={filtrar("turno")} dim="turno" filtros={filtros} alternar={alternar} /></Cartao>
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

function Anel({ valor }: { valor: number }) {
  const c = 2 * Math.PI * 18;
  return (
    <svg className="pn-anel" viewBox="0 0 46 46" aria-hidden="true">
      <circle cx="23" cy="23" r="18" stroke="#C98A2B" /><circle cx="23" cy="23" r="18" stroke="#2FB57C" strokeDasharray={`${(valor / 100) * c} ${c}`} transform="rotate(-90 23 23)" />
    </svg>
  );
}

function Mini({ valores }: { valores: number[] }) {
  if (valores.length < 2) return null;
  const max = Math.max(...valores, 1);
  const pts = valores.map((v, i) => [4 + (i / (valores.length - 1)) * 112, 40 - (v / max) * 34]);
  return (
    <svg className="pn-mini" viewBox="0 0 120 44" aria-hidden="true">
      <polyline points={pts.map((p) => p.map((n) => n.toFixed(1)).join()).join(" ")} />
      <circle cx={pts[pts.length - 1][0]} cy={pts[pts.length - 1][1]} r="3.5" />
    </svg>
  );
}

function Barras({ regs, dim, filtros, alternar }: { regs: Reg[]; dim: "transp" | "destino" | "turno"; filtros: Filtros; alternar: AbaProps["alternar"] }) {
  const m = new Map<string, { n: number; ref: number }>();
  if (dim === "turno") TURNOS.forEach((t) => m.set(t.nome, { n: 0, ref: 0 }));
  for (const r of regs) {
    const o = m.get(r[dim]) ?? { n: 0, ref: 0 };
    o.n++;
    if (r.refeita) o.ref++;
    m.set(r[dim], o);
  }
  const itens = [...m].map(([nome, o]) => ({ nome, ...o }));
  if (dim !== "turno") itens.sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...itens.map((i) => i.n));
  return (
    <div className="pn-barras">
      {itens.map((i) => (
        <button key={i.nome} type="button" aria-pressed={filtros[dim] === i.nome} onClick={() => alternar(dim, i.nome)}
          className={`pn-barra ${filtros[dim] && filtros[dim] !== i.nome ? "apagada" : ""}`}
          data-dica={`${i.nome}: ${num(i.n)}, com ${num(i.ref)} refeitas (${pct(i.ref, i.n)})`}>
          <span>{i.nome}{dim === "turno" && <em>{TURNOS.find((t) => t.nome === i.nome)!.sub}</em>}</span>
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

type Coluna = { chave: string; rotulo: string; a: number; b: number; dica: string };
function Colunas({ itens, aoClicar }: { itens: Coluna[]; aoClicar?: (chave: string) => void }) {
  const [ref, { w, h }] = useTamanho();
  const max = Math.max(...itens.map((i) => i.a + i.b), 1);
  const { topo, marcas } = escala(max);
  const [E, C, B] = [48, 22, 24];
  const vao = Math.max(0, w - E - 4) / itens.length;
  const alt = Math.max(0, h - C - B);
  const y = (v: number) => C + alt - (v / topo) * alt;
  const lw = Math.min(74, vao * 0.68);
  const cadaRotulo = Math.max(1, Math.ceil(itens.length / Math.max(1, (w - E) / 34)));
  return (
    <div ref={ref} className="pn-area">
      {w > 0 && h > 0 && (
        <svg width={w} height={h} role="group" aria-label="Gráfico de colunas">
          {marcas.map((v) => <g key={v}><line x1={E} x2={w} y1={y(v)} y2={y(v)} className="gr" /><text x={E - 9} y={y(v) + 4} textAnchor="end">{curto(v)}</text></g>)}
          {itens.map((c, i) => {
            const n = c.a + c.b;
            const x = E + i * vao + (vao - lw) / 2;
            const folga = c.a && c.b ? 2 : 0;
            const clique = aoClicar && {
              role: "button", tabIndex: 0, className: "col clicavel", onClick: () => aoClicar(c.chave),
              onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); aoClicar(c.chave); } },
            };
            return (
              <g key={c.chave} className="col" {...clique} aria-label={`${c.dica}: ${num(n)}`} data-dica={`${maiuscula(c.dica)}: ${num(n)} ${n === 1 ? "liberação" : "liberações"}, ${num(c.b)} ${c.b === 1 ? "refeita" : "refeitas"}`}>
                <rect x={E + i * vao} y={C} width={vao} height={alt + B} className="alvo" />
                {c.a > 0 && <rect x={x} y={y(c.a)} width={lw} height={y(0) - y(c.a)} rx={2} className="azul" />}
                {c.b > 0 && <rect x={x} y={y(n)} width={lw} height={Math.max(1, y(c.a) - y(n) - folga)} rx={2} className="amb" />}
                {n > 0 && vao > 27 && <text x={x + lw / 2} y={y(n) - 6} textAnchor="middle" className="val">{num(n)}</text>}
                {i % cadaRotulo === 0 && <text x={x + lw / 2} y={h - 5} textAnchor="middle">{vao < 62 && c.rotulo.length > 4 ? c.rotulo.slice(0, 3) : c.rotulo}</text>}
              </g>
            );
          })}
        </svg>
      )}
    </div>
  );
}

function Acumulado({ lista }: { lista: Reg[] }) {
  const [ref, { w, h }] = useTamanho();
  const pontos = useMemo(() => {
    const m = new Map<number, number>();
    for (const r of lista) m.set(r.dia, (m.get(r.dia) ?? 0) + paletesOk(r));
    let s = 0;
    return [...m].sort((a, b) => a[0] - b[0]).map(([dia, v]) => ({ dia, v, total: (s += v) }));
  }, [lista]);
  const fim = pontos[pontos.length - 1];
  const ini = pontos[0].dia - 1;
  const { topo, marcas } = escala(fim.total);
  const [E, D, C, B] = [56, 14, 24, 24];
  const x = (d: number) => E + ((d - ini) / (fim.dia - ini)) * Math.max(0, w - E - D);
  const y = (v: number) => C + (1 - v / topo) * Math.max(0, h - C - B);
  // Degraus: o total só sobe no dia em que teve carga.
  const linha = `M${x(ini)},${y(0)}` + pontos.map((p) => `H${x(p.dia).toFixed(1)}V${y(p.total).toFixed(1)}`).join("");
  const datas = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(ini + (fim.dia - ini) * f)).filter((d, i, a) => a.indexOf(d) === i);
  return (
    <div ref={ref} className="pn-area">
      {w > 0 && h > 0 && (
        <svg width={w} height={h} role="img" aria-label={`Paletes acumulados: ${num(fim.total)}`}>
          {marcas.map((v) => <g key={v}><line x1={E} x2={w - D} y1={y(v)} y2={y(v)} className="gr" /><text x={E - 9} y={y(v) + 4} textAnchor="end">{curto(v)}</text></g>)}
          {datas.map((d, i) => <text key={d} x={x(d)} y={h - 5} textAnchor={i === datas.length - 1 ? "end" : "middle"}>{ddmm(d)}</text>)}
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
.pn-filtros label { display:flex; align-items:center; gap:8px; height:42px; padding-left:14px; border:1px solid #2C5A8F; border-radius:9px; background:#0D2F5A; color:var(--fraco); font-weight:600; }
.pn-filtros select { height:40px; min-width:150px; padding:0 10px 0 2px; background:transparent; color:#fff; font:600 15px "Segoe UI",sans-serif; cursor:pointer; border-radius:8px; }
.pn-filtros option { background:#0D2F5A; color:#fff; }
.pn-chip { height:42px; padding:0 14px; border-radius:9px; background:var(--azul); color:#04132B; font-weight:700; }
.pn main { flex:1; min-height:0; padding-top:14px; padding-bottom:14px; display:flex; flex-direction:column; }
.pn-aviso { margin:auto; padding:60px 10px; font-size:17px; color:var(--fraco); text-align:center; }
.pn-aviso button { color:#fff; font-weight:600; text-decoration:underline; }
.pn-card { min-width:0; border:1px solid var(--borda); border-radius:12px; background:linear-gradient(160deg,#0D3261,var(--card) 60%,#082246); }
.pn-geral,.pn-quatro,.pn-det { flex:1; min-height:0; display:grid; gap:14px; }
.pn-kpis { display:grid; gap:14px; grid-template-columns:repeat(2,minmax(0,1fr)); }
.pn-kpi1 { grid-column:1/-1; }
.pn-kpi { position:relative; padding:12px 18px 11px; }
.pn-kpi h2 { font-size:15px; font-weight:400; color:#BBD0EA; }
.pn-kpi b { display:block; font-size:36px; line-height:1.18; font-weight:600; font-variant-numeric:tabular-nums; }
.pn-kpi1 b { font-size:48px; line-height:1.02; }
.pn-kpi b i { font-style:normal; font-size:18px; }
.pn-kpi small { color:var(--fraco); font-size:13.5px; }
.pn-mini { position:absolute; right:18px; top:28px; width:120px; fill:none; stroke:#8FB4E2; stroke-width:2.4; stroke-linejoin:round; }
.pn-mini circle { fill:var(--azul); stroke:none; }
.pn-anel { position:absolute; right:16px; top:50%; width:46px; margin-top:-23px; fill:none; stroke-width:6; }
.pn-graf { display:flex; flex-direction:column; padding:14px 18px; min-height:0; }
.pn-ct { display:flex; align-items:center; flex-wrap:wrap; gap:4px 12px; margin-bottom:8px; }
.pn-ct h2 { font-size:17px; font-weight:600; border-left:4px solid var(--azul); padding-left:10px; line-height:1.15; }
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
.pn-barra { display:grid; grid-template-columns:minmax(96px,28%) minmax(0,1fr); align-items:center; gap:10px; padding:1px 6px 1px 0; border-radius:6px; text-align:left; font-size:15px; color:inherit; }
button.pn-barra:hover { background:rgba(120,175,240,.09); }
.pn-barra.apagada { opacity:.38; }
.pn-barra em { display:block; font-style:normal; font-size:12.5px; color:var(--fraco); }
.pn-barra div { display:flex; align-items:center; border-left:1px solid #2C5A8F; padding:2px 0; white-space:nowrap; }
.pn-barra i { height:20px; min-width:3px; border-radius:0 4px 4px 0; } .pn-barra b { margin:0 6px 0 10px; font-weight:600; } .pn-barra small { color:var(--fraco); font-size:13.5px; }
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
.pn nav { display:flex; overflow-x:auto; } .pn nav button { padding:9px 17px; color:var(--fraco); white-space:nowrap; border-bottom:3px solid transparent; }
.pn nav button[aria-selected=true] { color:#fff; font-weight:600; background:#0D2B52; border-bottom-color:#D9A63C; }
.pn-vivo { color:var(--fraco); padding:6px 0; } .pn-vivo a { margin-left:8px; color:#A9CCF7; text-decoration:underline; }
.pn-dica { position:fixed; z-index:50; transform:translate(-50%,-100%); pointer-events:none; width:max-content; max-width:min(380px,92vw); padding:6px 11px; border-radius:7px; background:#EAF2FC; color:#04132B; font-weight:600; font-size:13.5px; }
@media (max-width:520px) { .pn-kpi { padding:11px 14px; } .pn-kpi:not(.pn-kpi1) b { font-size:29px; } .pn-anel { width:32px; right:12px; top:30px; margin:0; } .pn-kpi h2 { font-size:14px; } .pn-filtros,.pn-filtros label { width:100%; } .pn-filtros select { flex:1; } }
@media (min-width:1000px) {
  .pn-kpis { grid-column:1/-1; grid-template-columns:1.35fr repeat(4,1fr); } .pn-kpi1 { grid-column:auto; }
  .pn-geral { grid-template-columns:1.62fr 1fr; grid-template-rows:auto minmax(0,1fr) minmax(0,1.06fr); }
  .pn-quatro { grid-template-columns:1fr 1fr; grid-template-rows:repeat(2,minmax(0,1fr)); }
}
@media (min-width:1000px) and (min-height:680px) {
  .pn { height:100vh; overflow:hidden; } .pn-area { min-height:0; } .pn-tab { max-height:none; } .pn-corpo { overflow-y:auto; scrollbar-width:thin; scrollbar-color:#2C5A8F transparent; }
}
`;
