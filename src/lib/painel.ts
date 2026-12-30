// Cálculo do "Painel do mês" (aba do Histórico). Só contas, sem banco nem tela.
// Regras: ignora testes e, quando a mesma NF aparece em mais de uma liberação,
// vale só a última (as anteriores são contadas como "refeitas").

export type LinhaPainel = {
  id: string;
  created_at: string;
  destino: string;
  codigo_barras_1: string | null;
  codigo_barras_2: string | null;
  codigo_barras_3: string | null;
  notas_extras: { codigo_barras?: string }[] | null;
  placa_cavalo: string | null;
  placa_bau: string | null;
  motorista: string | null;
  transportadora: string | null;
  conferente: string | null;
  lacre_1: string | null;
  paletes: number | null;
};

export type ResumoMes = {
  total: number;
  refeitas: number;
  notas: number;
  paletes: number;
  diasComCarga: number;
};
export type Fatia = { nome: string; primeira: number; refeita: number };
export type Painel = {
  ano: number;
  mes: number; // 1 a 12
  atual: boolean;
  diaDeHoje: number;
  resumo: ResumoMes;
  // Mês anterior até o mesmo dia (mês em andamento) ou inteiro (mês fechado).
  anterior: ResumoMes;
  porDia: { primeira: number; refeita: number }[];
  porTransportadora: Fatia[];
  porDestino: Fatia[];
  porTurno: Fatia[];
  motivos: { nome: string; vezes: number }[];
  versoesSubstituidas: number;
  paletesParaConferir: number;
};

// Acima disso é quase sempre erro de digitação: não entra na soma.
export const MAX_PALETES = 60;

const TURNOS = ["Turno A (5h às 14h30)", "Turno B (14h30 às 23h)", "Turno C (23h às 5h)"];

const limpa = (v: string | null | undefined) =>
  (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

// Horário de Brasília (UTC-3, sem horário de verão).
const emBrasilia = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3600_000);

function distancia(a: string, b: string) {
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = cur;
  }
  return ant[b.length];
}

type Item = {
  l: LinhaPainel;
  quando: Date;
  chaves: string[];
  transportadora: string;
  versoes: number;
  substituida: boolean;
};

export function calcularPainel(
  linhas: LinhaPainel[], transportadorasConhecidas: string[], ano: number, mes: number, agora: Date,
): Painel {
  const conhecidas = transportadorasConhecidas.map((t) => ({ nome: t, chave: limpa(t) }));
  const achar = (v: string | null) => {
    const k = limpa(v);
    if (!k) return null;
    const igual = conhecidas.find((c) => c.chave === k);
    if (igual) return igual.nome;
    // Erro de digitação pequeno (BATSTA, ESPRESSO...).
    const perto = conhecidas.filter((c) => c.chave.length >= 5 && distancia(c.chave, k) <= 2);
    return perto.length === 1 ? perto[0].nome : null;
  };

  const itens: Item[] = linhas
    .map((l) => ({
      l,
      quando: emBrasilia(l.created_at),
      chaves: [...new Set([
        l.codigo_barras_1, l.codigo_barras_2, l.codigo_barras_3,
        ...(l.notas_extras ?? []).map((n) => n.codigo_barras),
      ].filter((c): c is string => !!c))],
      transportadora: "",
      versoes: 0,
      substituida: false,
    }))
    .filter((i) => {
      const teste = [i.l.transportadora, i.l.motorista, i.l.conferente].some((v) => limpa(v) === "TESTE");
      return !teste && i.chaves.length > 0 && !i.chaves.some((c) => /^(\d)\1*$/.test(c));
    })
    .sort((a, b) => a.quando.getTime() - b.quando.getTime());

  // Transportadora: nome conhecido; se não der para entender, a mais comum daquela placa.
  const porPlaca = new Map<string, Map<string, number>>();
  for (const i of itens) {
    i.transportadora = achar(i.l.transportadora) ?? "";
    if (!i.transportadora || !i.l.placa_cavalo) continue;
    const m = porPlaca.get(i.l.placa_cavalo) ?? new Map<string, number>();
    m.set(i.transportadora, (m.get(i.transportadora) ?? 0) + 1);
    porPlaca.set(i.l.placa_cavalo, m);
  }
  for (const i of itens) {
    if (i.transportadora) continue;
    const m = [...(porPlaca.get(i.l.placa_cavalo ?? "") ?? [])].sort((a, b) => b[1] - a[1])[0];
    // Nome novo (digitado em "Outro") aparece como foi digitado; número ou vazio, não.
    const digitado = limpa(i.l.transportadora);
    i.transportadora = m?.[0] ?? (/^[^\d]{3,}$/.test(digitado) ? digitado : "Não informada");
  }

  // Última liberação de cada NF.
  const ultima = new Map<string, Item>();
  for (const i of itens) for (const c of i.chaves) ultima.set(c, i);
  const motivos = new Map<string, number>();
  const trocas: { de: Item; para: Item }[] = [];
  for (const i of itens) {
    const novas = i.chaves.map((c) => ultima.get(c)!).filter((u) => u !== i);
    if (novas.length !== i.chaves.length) continue;
    i.substituida = true;
    trocas.push({ de: i, para: novas.reduce((a, b) => (b.quando > a.quando ? b : a)) });
  }
  const final = new Map(trocas.map((t) => [t.de, t.para]));
  const fim = (i: Item): Item => { let x = i; while (final.has(x)) x = final.get(x)!; return x; };
  for (const t of trocas) fim(t.de).versoes++;

  const doMes = (a: number, m: number, ateDia = 31) => itens.filter((i) =>
    !i.substituida && i.quando.getUTCFullYear() === a && i.quando.getUTCMonth() + 1 === m && i.quando.getUTCDate() <= ateDia);
  const paletesOk = (i: Item) => !!i.l.paletes && i.l.paletes <= MAX_PALETES;
  const resumir = (xs: Item[]): ResumoMes => ({
    total: xs.length,
    refeitas: xs.filter((i) => i.versoes > 0).length,
    notas: xs.reduce((s, i) => s + i.chaves.filter((c) => ultima.get(c) === i).length, 0),
    paletes: xs.reduce((s, i) => s + (paletesOk(i) ? i.l.paletes! : 0), 0),
    diasComCarga: new Set(xs.map((i) => i.quando.getUTCDate())).size,
  });

  const hoje = emBrasilia(agora.toISOString());
  const atual = hoje.getUTCFullYear() === ano && hoje.getUTCMonth() + 1 === mes;
  const [anoA, mesA] = mes === 1 ? [ano - 1, 12] : [ano, mes - 1];
  const lista = doMes(ano, mes);

  const porDia = Array.from({ length: new Date(Date.UTC(ano, mes, 0)).getUTCDate() }, () => ({ primeira: 0, refeita: 0 }));
  for (const i of lista) porDia[i.quando.getUTCDate() - 1][i.versoes ? "refeita" : "primeira"]++;

  const agrupar = (nomeDe: (i: Item) => string) => {
    const m = new Map<string, Fatia>();
    for (const i of lista) {
      const nome = nomeDe(i);
      const f = m.get(nome) ?? { nome, primeira: 0, refeita: 0 };
      f[i.versoes ? "refeita" : "primeira"]++;
      m.set(nome, f);
    }
    return [...m.values()].sort((a, b) => b.primeira + b.refeita - (a.primeira + a.refeita));
  };
  const turno = (i: Item) => {
    const min = i.quando.getUTCHours() * 60 + i.quando.getUTCMinutes();
    return TURNOS[min >= 300 && min < 870 ? 0 : min >= 870 && min < 1380 ? 1 : 2];
  };

  // O que mudou da versão anterior para a que valeu.
  const doMesTrocas = trocas.filter((t) => lista.includes(fim(t.de)));
  for (const { de, para: seguinte } of doMesTrocas) {
    const para = fim(seguinte);
    const campos: [string, unknown, unknown][] = [
      ["Motorista", limpa(de.l.motorista), limpa(para.l.motorista)],
      ["Conferente", limpa(de.l.conferente), limpa(para.l.conferente)],
      ["Transportadora", de.transportadora, para.transportadora],
      ["Placa do cavalo", de.l.placa_cavalo, para.l.placa_cavalo],
      ["Placa do baú", de.l.placa_bau, para.l.placa_bau],
      ["Lacre", limpa(de.l.lacre_1), limpa(para.l.lacre_1)],
      ["Paletes", de.l.paletes, para.l.paletes],
      ["Destino", de.l.destino, para.l.destino],
      ["Notas fiscais", [...de.chaves].sort().join(), [...para.chaves].sort().join()],
    ];
    const mudou = campos.filter(([, a, b]) => a !== b).map(([n]) => n);
    for (const n of mudou.length ? mudou : ["Nada (emitida de novo igual)"]) motivos.set(n, (motivos.get(n) ?? 0) + 1);
  }

  const porTurno = agrupar(turno);
  return {
    ano, mes, atual, diaDeHoje: hoje.getUTCDate(),
    resumo: resumir(lista),
    anterior: resumir(doMes(anoA, mesA, atual ? hoje.getUTCDate() : 31)),
    porDia,
    porTransportadora: agrupar((i) => i.transportadora),
    porDestino: agrupar((i) => (i.l.destino === "TERCEIRO" ? "Terceiro" : i.l.destino)),
    porTurno: TURNOS.map((nome) => porTurno.find((t) => t.nome === nome) ?? { nome, primeira: 0, refeita: 0 }),
    motivos: [...motivos].map(([nome, vezes]) => ({ nome, vezes })).sort((a, b) => b.vezes - a.vezes),
    versoesSubstituidas: doMesTrocas.length,
    paletesParaConferir: lista.filter((i) => !paletesOk(i)).length,
  };
}
