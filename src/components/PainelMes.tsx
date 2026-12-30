import { useCallback, useEffect, useRef, useState } from "react";
import { getPainelMes } from "@/lib/painel.functions";
import { MAX_PALETES, type Fatia, type Painel } from "@/lib/painel";

// "Painel do mês" do Histórico, no mesmo modelo do Logisti Check:
// cartão azul com o total, indicadores contra o mês anterior e gráficos.

const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
// Primeiro mês com liberações no banco.
const PRIMEIRO = 2026 * 12 + 7;

const num = (n: number) => n.toLocaleString("pt-BR");
const dec = (n: number) => n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pad = (n: number) => String(n).padStart(2, "0");
const plural = (n: number, um: string, varios: string) => `${num(n)} ${n === 1 ? um : varios}`;

export function PainelMes({ onSessaoExpirada }: { onSessaoExpirada: () => void }) {
  const [mesSel, setMesSel] = useState<{ ano: number; mes: number } | undefined>(undefined);
  const [painel, setPainel] = useState<Painel | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const pedido = useRef(0);

  const carregar = useCallback(async () => {
    const meu = ++pedido.current;
    setCarregando(true);
    setErro(null);
    try {
      const p: unknown = await getPainelMes({ data: mesSel });
      // Sessão vencida: o servidor devolve um 401 no lugar dos dados.
      if (p instanceof Response) throw p;
      if (meu === pedido.current) setPainel(p as Painel);
    } catch (e) {
      if (meu !== pedido.current) return;
      if (e instanceof Response && e.status === 401) return onSessaoExpirada();
      setErro("Não foi possível carregar o painel. Tente de novo.");
    }
    if (meu === pedido.current) setCarregando(false);
  }, [mesSel, onSessaoExpirada]);

  useEffect(() => { void carregar(); }, [carregar]);

  // Dica que segue o mouse (ou aparece ao tocar) sobre barras e colunas.
  const [dica, setDica] = useState<{ x: number; y: number; texto: string } | null>(null);
  const mostrarDica = (e: React.PointerEvent) => {
    const el = (e.target as Element).closest("[data-dica]");
    if (!el) return setDica(null);
    const r = el.getBoundingClientRect();
    setDica({ x: Math.max(90, Math.min(window.innerWidth - 90, r.left + r.width / 2)), y: r.top - 8, texto: el.getAttribute("data-dica")! });
  };

  function mudarMes(passo: number) {
    if (!painel) return;
    const i = painel.ano * 12 + painel.mes - 1 + passo;
    setMesSel({ ano: Math.floor(i / 12), mes: (i % 12) + 1 });
  }

  if (!painel) {
    return (
      <div className="pm">
        <style>{ESTILOS}</style>
        {erro ? <Erro texto={erro} tentar={carregar} /> : <p className="pm-vazio">Carregando o painel…</p>}
      </div>
    );
  }

  const { resumo: s, anterior: a, atual, ano, mes } = painel;
  const nomeMes = `${MESES[mes - 1]} de ${ano}`;
  const abrAnt = `${MESES[(mes + 10) % 12].slice(0, 3)}.`;
  const contra = atual ? `1 a ${painel.diaDeHoje} de ${abrAnt}` : abrAnt;
  const primeira = s.total - s.refeitas;
  const pRef = s.total ? Math.round((s.refeitas / s.total) * 100) : 0;
  const media = (r: Painel["resumo"]) => (r.diasComCarga ? r.total / r.diasComCarga : null);
  const taxa = (r: Painel["resumo"]) => (r.total ? (r.refeitas / r.total) * 100 : null);

  return (
    <div className={`pm ${carregando ? "pm-carregando" : ""}`} aria-busy={carregando}
      onPointerMove={mostrarDica} onPointerDown={mostrarDica} onPointerLeave={() => setDica(null)}>
      <style>{ESTILOS}</style>
      {erro && <Erro texto={erro} tentar={carregar} />}

      <section className="pm-topo" aria-label={`Resumo de ${nomeMes}`}>
        <div className="pm-nav">
          <button type="button" onClick={() => mudarMes(-1)} disabled={carregando || ano * 12 + mes - 1 <= PRIMEIRO} aria-label="Mês anterior"><Seta d="M15 5l-7 7 7 7" /></button>
          <b aria-live="polite">{nomeMes}</b>
          <button type="button" onClick={() => mudarMes(1)} disabled={carregando || atual} aria-label="Próximo mês"><Seta d="M9 5l7 7-7 7" /></button>
        </div>
        {s.total === 0 ? <p className="pm-topo-vazio">Nenhuma liberação em {nomeMes}.</p> : (
          <>
            <div className="pm-principal">
              <div className="pm-num"><b>{num(s.total)}</b><span>liberações<br />no mês</span></div>
              <Diferenca atual={s.total} antes={a.total || null} fmt={num} contra={contra} />
            </div>
            <div className="pm-faixa" role="img" aria-label={`${primeira} certas de primeira e ${s.refeitas} refeitas (${pRef}%)`}>
              {primeira > 0 && <i className="ok" style={{ flexGrow: primeira }} data-dica={`${num(primeira)} certas de primeira, ${100 - pRef}%`}>{100 - pRef}%</i>}
              {s.refeitas > 0 && <i className="ruim" style={{ flexGrow: s.refeitas }} data-dica={`${plural(s.refeitas, "refeita", "refeitas")}, ${pRef}%`}>{pRef >= 8 ? `${pRef}%` : ""}</i>}
            </div>
            <div className="pm-leg pm-leg-topo">
              <span><i className="ok" />{num(primeira)} certas de primeira</span>
              <span><i className="ruim" />{plural(s.refeitas, "refeita", "refeitas")}</span>
            </div>
          </>
        )}
      </section>

      {s.total > 0 && (
        <>
          <div className="pm-kpis">
            <Kpi rotulo="Notas fiscais" valor={num(s.notas)} sub="cada nota contada uma vez"><Diferenca atual={s.notas} antes={a.notas || null} fmt={num} contra={contra} /></Kpi>
            <Kpi rotulo="Paletes" valor={num(s.paletes)}
              sub={painel.paletesParaConferir ? `${plural(painel.paletesParaConferir, "carga ficou", "cargas ficaram")} fora: zero ou mais de ${MAX_PALETES}` : "soma do mês"}>
              <Diferenca atual={s.paletes} antes={a.paletes || null} fmt={num} contra={contra} />
            </Kpi>
            <Kpi rotulo="Média por dia" valor={dec(media(s)!)} sub={`${plural(s.diasComCarga, "dia", "dias")} com carga`}><Diferenca atual={media(s)!} antes={media(a)} fmt={dec} contra={contra} /></Kpi>
            <Kpi rotulo="Refeitas" valor={`${dec(taxa(s)!)}%`} sub={`${plural(painel.versoesSubstituidas, "versão descartada", "versões descartadas")}`}>
              <Diferenca atual={taxa(s)!} antes={taxa(a)} fmt={(n) => `${dec(n)} pt`} contra={contra} menorMelhor />
            </Kpi>
          </div>

          <Cartao titulo="Liberações por dia" sub={`${plural(s.total, "liberação", "liberações")} em ${plural(s.diasComCarga, "dia", "dias")}`}>
            <ColunasPorDia painel={painel} />
            <Legenda />
            <Tabela cab={["Dia", "De primeira", "Refeitas", "Total"]}
              linhas={painel.porDia.map((d, i) => [`${pad(i + 1)}/${pad(mes)}`, d.primeira, d.refeita, d.primeira + d.refeita]).filter((l) => l[3])} />
          </Cartao>

          <div className="pm-dupla">
            <Cartao titulo="Por transportadora" sub="Cargas no mês e quantas foram refeitas"><Barras itens={painel.porTransportadora} /></Cartao>
            <Cartao titulo="Por destino" sub="Para onde as cargas foram"><Barras itens={painel.porDestino} /></Cartao>
            <Cartao titulo="Por turno" sub="Pela hora em que a liberação foi feita"><Barras itens={painel.porTurno} /></Cartao>
            <Cartao titulo="O que mais é corrigido" sub="O que mudou nas liberações refeitas">
              {painel.motivos.length === 0 ? <p className="pm-vazio">Nenhuma liberação refeita no mês.</p> : <Motivos itens={painel.motivos} />}
            </Cartao>
          </div>
        </>
      )}
      <p className="pm-rodape">Testes não entram na conta. Quando a mesma nota aparece em mais de uma liberação, vale a última.</p>
      {dica && <div className="pm-dica" style={{ left: dica.x, top: dica.y }}>{dica.texto}</div>}
    </div>
  );
}

function Seta({ d }: { d: string }) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

function Erro({ texto, tentar }: { texto: string; tentar: () => void }) {
  return <p className="pm-erro" role="alert">{texto} <button type="button" onClick={tentar}>Tentar de novo</button></p>;
}

// Seta com a diferença contra o mês anterior. Só tem cor quando "menos" é melhor.
function Diferenca({ atual, antes, fmt, contra, menorMelhor }: {
  atual: number; antes: number | null; fmt: (n: number) => string; contra: string; menorMelhor?: boolean;
}) {
  if (antes == null) return <div className="pm-dif">sem dados em {contra}</div>;
  const d = atual - antes;
  const txt = fmt(Math.abs(d));
  if (txt === fmt(0)) return <div className="pm-dif">igual a {contra}</div>;
  return (
    <div className={`pm-dif ${menorMelhor ? (d < 0 ? "bom" : "ruim") : ""}`}>
      <span aria-hidden="true">{d > 0 ? "▲" : "▼"}</span> <span className="sr-only">{d > 0 ? "aumentou " : "diminuiu "}</span>{txt} vs. {contra}
    </div>
  );
}

function Kpi({ rotulo, valor, sub, children }: { rotulo: string; valor: string; sub: string; children: React.ReactNode }) {
  return <div className="pm-kpi"><span className="pm-kl">{rotulo}</span><b>{valor}</b>{children}<small>{sub}</small></div>;
}

function Cartao({ titulo, sub, children }: { titulo: string; sub: string; children: React.ReactNode }) {
  return <section className="pm-card"><h3>{titulo}</h3><p className="pm-sub">{sub}</p>{children}</section>;
}

function Legenda() {
  return <div className="pm-leg"><span><i className="ok" />De primeira</span><span><i className="ruim" />Refeitas</span></div>;
}

function Tabela({ cab, linhas }: { cab: string[]; linhas: (string | number)[][] }) {
  return (
    <details>
      <summary>Ver tabela</summary>
      <table>
        <thead><tr>{cab.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>{linhas.map((l) => <tr key={l[0]}>{l.map((c, i) => <td key={i}>{typeof c === "number" ? num(c) : c}</td>)}</tr>)}</tbody>
      </table>
    </details>
  );
}

function Barras({ itens }: { itens: Fatia[] }) {
  const max = Math.max(1, ...itens.map((i) => i.primeira + i.refeita));
  return (
    <>
      <div className="pm-barras">
        {itens.map((i) => (
          <div key={i.nome} className="pm-barra">
            <span>{i.nome}</span>
            <div>
              {i.primeira > 0 && <i className="ok" style={{ width: `${(i.primeira / max) * 80}%` }} data-dica={`${i.nome}: ${num(i.primeira)} de primeira`} />}
              {i.refeita > 0 && <i className="ruim" style={{ width: `${(i.refeita / max) * 80}%` }} data-dica={`${i.nome}: ${plural(i.refeita, "refeita", "refeitas")}`} />}
              <b>{num(i.primeira + i.refeita)}</b>
            </div>
          </div>
        ))}
      </div>
      <Legenda />
      <Tabela cab={["Nome", "De primeira", "Refeitas", "% refeitas"]}
        linhas={itens.map((i) => [i.nome, i.primeira, i.refeita, i.primeira + i.refeita ? `${dec((i.refeita / (i.primeira + i.refeita)) * 100)}%` : "0%"])} />
    </>
  );
}

function Motivos({ itens }: { itens: Painel["motivos"] }) {
  const max = Math.max(1, ...itens.map((i) => i.vezes));
  return (
    <div className="pm-barras">
      {itens.map((i) => (
        <div key={i.nome} className="pm-barra">
          <span>{i.nome}</span>
          <div><i className="serie" style={{ width: `${(i.vezes / max) * 80}%` }} data-dica={`${i.nome}: ${plural(i.vezes, "vez", "vezes")}`} /><b>{num(i.vezes)}</b></div>
        </div>
      ))}
    </div>
  );
}

// Colunas empilhadas, uma por dia do mês. O dia mais cheio leva o número em cima.
function ColunasPorDia({ painel }: { painel: Painel }) {
  const caixa = useRef<HTMLDivElement>(null);
  const [larg, setLarg] = useState(860);
  useEffect(() => {
    if (!caixa.current) return;
    const obs = new ResizeObserver(([e]) => setLarg(Math.max(260, Math.round(e.contentRect.width))));
    obs.observe(caixa.current);
    return () => obs.disconnect();
  }, []);
  const dias = painel.porDia;
  const maior = Math.max(1, ...dias.map((d) => d.primeira + d.refeita));
  const passo = maior <= 8 ? 2 : maior <= 20 ? 5 : maior <= 50 ? 10 : maior <= 100 ? 20 : 50;
  const topo = Math.ceil(maior / passo) * passo;
  const [E, D, C, B, H] = [32, 6, 18, 22, 190];
  const vao = (larg - E - D) / dias.length;
  const alt = H - C - B;
  const y = (v: number) => C + alt - (v / topo) * alt;
  const w = Math.max(3, Math.min(26, vao - 3));
  const iMaior = dias.findIndex((d) => d.primeira + d.refeita === maior);
  const marcas = [1, 5, 10, 15, 20, 25, dias.length].filter((d) => d === dias.length || dias.length - d >= 3);
  return (
    <div ref={caixa}>
      <svg viewBox={`0 0 ${larg} ${H}`} width="100%" height={H} role="img" aria-label="Liberações por dia do mês">
        {Array.from({ length: topo / passo + 1 }, (_, i) => i * passo).map((v) => (
          <g key={v}><line x1={E} x2={larg - D} y1={y(v)} y2={y(v)} className="pm-grade" /><text x={E - 7} y={y(v) + 4} textAnchor="end" className="pm-eixo">{v}</text></g>
        ))}
        {marcas.map((d) => <text key={d} x={E + (d - 0.5) * vao} y={H - 5} textAnchor="middle" className="pm-eixo">{d}</text>)}
        {dias.map((d, i) => {
          const total = d.primeira + d.refeita;
          const x = E + i * vao + (vao - w) / 2;
          const folga = d.primeira && d.refeita ? 2 : 0;
          const hr = (d.refeita / topo) * alt;
          return (
            <g key={i} className="pm-dia" data-dica={`${pad(i + 1)}/${pad(painel.mes)}: ${plural(total, "liberação", "liberações")}${d.refeita ? `, ${plural(d.refeita, "refeita", "refeitas")}` : ""}`}>
              <rect x={E + i * vao} y={C} width={vao} height={alt} className="pm-alvo" />
              {d.primeira > 0 && <rect x={x} y={y(d.primeira)} width={w} height={(d.primeira / topo) * alt} className="ok" rx={d.refeita ? 0 : 2} />}
              {d.refeita > 0 && <rect x={x} y={y(total)} width={w} height={Math.max(1, hr - folga)} className="ruim" rx={2} />}
              {i === iMaior && <text x={x + w / 2} y={y(total) - 5} textAnchor="middle" className="pm-valor">{total}</text>}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

const ESTILOS = `
.pm { --azul:#0D3B6B; --escuro:#082A4D; --ambar:#F2A900; --tinta:#14202E; --cinza:#5B6B7D; --linha:#D9E1EA; --ok:#1E8A5A; --ruim:#C9502A; --serie:#1F6FBF;
  display:flex; flex-direction:column; gap:14px; color:var(--tinta); font-family:"Barlow","Segoe UI",system-ui,sans-serif; transition:opacity .15s; }
.pm-carregando { opacity:.6; }
.pm b, .pm h3 { font-family:"Barlow Condensed","Barlow",sans-serif; font-variant-numeric:tabular-nums; }
.pm :focus-visible { outline:3px solid var(--ambar); outline-offset:2px; }
.pm-topo { border-radius:16px; padding:14px 18px 18px; color:#fff; border-bottom:4px solid var(--ambar);
  background:repeating-linear-gradient(90deg,rgba(255,255,255,.035) 0 9px,rgba(0,0,0,.14) 9px 12px,transparent 12px 20px),radial-gradient(120% 150% at 88% -30%,#11518A 0%,var(--escuro) 64%); }
.pm-nav { display:flex; align-items:center; justify-content:space-between; gap:8px; }
.pm-nav b { display:block; font-size:22px; font-weight:700; text-align:center; }
.pm-nav b::first-letter { text-transform:uppercase; }
.pm-nav button { width:42px; height:42px; display:grid; place-items:center; border-radius:10px; border:1px solid rgba(255,255,255,.25); background:rgba(255,255,255,.1); color:#fff; }
.pm-nav button:hover:not(:disabled) { background:rgba(255,255,255,.2); }
.pm-nav button:disabled { opacity:.3; cursor:default; }
.pm-topo-vazio { margin-top:12px; color:#C9D6E5; }
.pm-principal { display:flex; align-items:flex-end; justify-content:space-between; flex-wrap:wrap; gap:6px 14px; margin-top:12px; }
.pm-num { display:flex; align-items:flex-end; gap:12px; }
.pm-num b { font-size:68px; line-height:.82; font-weight:700; color:#FFC53D; }
.pm-num span { font-size:15px; line-height:1.2; font-weight:600; color:#C9D6E5; }
.pm-faixa { display:flex; gap:2px; height:30px; margin-top:16px; }
.pm-faixa i { flex:1 1 0; min-width:4px; display:flex; align-items:center; padding-left:9px; border-radius:4px; font-style:normal; font-weight:700; font-size:14px; color:#0B1A28; overflow:hidden; }
.pm-topo .ok { background:#86E8C3; } .pm-topo .ruim { background:#FFAB91; }
.pm-leg { display:flex; flex-wrap:wrap; gap:4px 18px; margin-top:10px; font-size:14px; font-weight:600; }
.pm-leg span { display:inline-flex; align-items:center; gap:7px; }
.pm-leg i { width:12px; height:12px; border-radius:3px; }
.pm-dif { font-size:13px; font-weight:600; color:var(--cinza); }
.pm-topo .pm-dif { color:#C9D6E5; font-size:14px; }
.pm-dif.bom { color:var(--ok); } .pm-dif.ruim { color:#B23F1C; }
.pm-kpis { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
@media (min-width:760px) { .pm-kpis { grid-template-columns:repeat(4,minmax(0,1fr)); } }
.pm-kpi { display:flex; flex-direction:column; min-width:0; background:#fff; border:1px solid var(--linha); border-radius:14px; padding:14px 16px; }
.pm-kl { font-size:14px; font-weight:600; color:var(--cinza); }
.pm-kpi b { font-size:36px; line-height:1.1; font-weight:700; color:var(--escuro); margin:2px 0; }
.pm-kpi small { margin-top:auto; padding-top:6px; font-size:13px; line-height:1.3; color:var(--cinza); }
.pm-card { background:#fff; border:1px solid var(--linha); border-radius:14px; padding:16px 18px; min-width:0; }
.pm-card h3 { font-size:21px; line-height:1.1; font-weight:700; color:var(--escuro); }
.pm-sub { margin:2px 0 12px; font-size:14px; color:var(--cinza); }
.pm-dupla { display:grid; gap:14px; align-items:start; }
@media (min-width:760px) { .pm-dupla { grid-template-columns:repeat(2,minmax(0,1fr)); } }
.pm-barras { display:flex; flex-direction:column; gap:10px; }
.pm-barra > span { display:block; font-size:14px; font-weight:600; margin-bottom:3px; overflow-wrap:anywhere; }
.pm-barra > div { display:flex; align-items:center; gap:2px; }
.pm-barra i { height:20px; min-width:3px; border-radius:0 3px 3px 0; }
.pm-barra i.ok:not(:nth-last-child(2)) { border-radius:0; }
.pm-barra b { margin-left:7px; font-size:17px; font-weight:700; }
.pm-card .ok { background:var(--ok); fill:var(--ok); } .pm-card .ruim { background:var(--ruim); fill:var(--ruim); } .pm-card .serie { background:var(--serie); }
.pm-card svg { display:block; overflow:visible; }
.pm-grade { stroke:var(--linha); } .pm-alvo { fill:transparent; }
.pm-dia:hover .pm-alvo { fill:#E7EEF6; }
.pm-eixo { font:500 12px "Barlow",sans-serif; fill:var(--cinza); }
.pm-valor { font:700 15px "Barlow Condensed",sans-serif; fill:var(--tinta); }
.pm-card details { margin-top:10px; font-size:14px; }
.pm-card summary { cursor:pointer; font-weight:600; color:var(--azul); width:max-content; }
.pm-card table { width:100%; margin-top:6px; border-collapse:collapse; }
.pm-card th, .pm-card td { padding:6px 4px; border-bottom:1px solid var(--linha); text-align:right; font-variant-numeric:tabular-nums; }
.pm-card th { font-weight:600; color:var(--cinza); } .pm-card th:first-child, .pm-card td:first-child { text-align:left; }
.pm-vazio, .pm-rodape { font-size:14px; color:var(--cinza); }
.pm-erro { border:1px solid #E6B3A3; background:#FBEAE4; color:#8E2F12; border-radius:10px; padding:10px 14px; font-size:14px; }
.pm-erro button { font-weight:700; text-decoration:underline; }
.pm-dica { position:fixed; z-index:50; transform:translate(-50%,-100%); pointer-events:none; background:var(--tinta); color:#fff; padding:6px 10px; border-radius:7px; font-size:13px; font-weight:600; max-width:240px; }
@media (prefers-reduced-motion:reduce) { .pm { transition:none; } }
`;
