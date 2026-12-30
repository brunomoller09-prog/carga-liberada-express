// Prepara os dados do painel (/painel). Só contas, sem banco nem tela.
// Regras: ignora testes e, quando a mesma NF aparece em mais de uma liberação,
// vale só a última (as anteriores viram "versões" dela: liberação refeita).

export type LinhaBanco = {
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

export const MOTIVOS = [
  "Motorista", "Conferente", "Transportadora", "Placa do cavalo", "Placa do baú",
  "Lacre", "Paletes", "Destino", "Notas fiscais", "Nada (emitida de novo igual)",
];

// Trava contra erro de digitação (ex.: 2828): acima disso não entra na soma.
// Cargas de 103 a 105 paletes para Terceiro são reais (confirmado pelo Bruno).
export const MAX_PALETES = 200;

// Vai compactado para o navegador: textos repetidos viram número (posição na lista).
export type PacotePainel = {
  versao: string;
  textos: string[];
  // [dia (dias desde 1970), minuto do dia, transportadora, destino, motorista,
  //  conferente, placa do cavalo, notas, paletes, versões descartadas, motivos (bits)]
  linhas: number[][];
};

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
  l: LinhaBanco;
  quando: Date;
  chaves: string[];
  transportadora: string;
  versoes: number;
  motivos: number;
  substituida: boolean;
};

export function prepararPainel(linhas: LinhaBanco[], transportadorasConhecidas: string[], versao: string): PacotePainel {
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
      motivos: 0,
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
  const trocas: { de: Item; para: Item }[] = [];
  for (const i of itens) {
    const novas = i.chaves.map((c) => ultima.get(c)!).filter((u) => u !== i);
    if (novas.length !== i.chaves.length) continue;
    i.substituida = true;
    trocas.push({ de: i, para: novas.reduce((a, b) => (b.quando > a.quando ? b : a)) });
  }
  const final = new Map(trocas.map((t) => [t.de, t.para]));
  const fim = (i: Item): Item => { let x = i; while (final.has(x)) x = final.get(x)!; return x; };

  // Quantas versões cada liberação teve e o que mudou até a que valeu.
  for (const { de } of trocas) {
    const para = fim(de);
    para.versoes++;
    const mudou = [
      limpa(de.l.motorista) !== limpa(para.l.motorista),
      limpa(de.l.conferente) !== limpa(para.l.conferente),
      de.transportadora !== para.transportadora,
      de.l.placa_cavalo !== para.l.placa_cavalo,
      de.l.placa_bau !== para.l.placa_bau,
      limpa(de.l.lacre_1) !== limpa(para.l.lacre_1),
      de.l.paletes !== para.l.paletes,
      de.l.destino !== para.l.destino,
      [...de.chaves].sort().join() !== [...para.chaves].sort().join(),
    ];
    if (mudou.some(Boolean)) mudou.forEach((m, i) => { if (m) para.motivos |= 1 << i; });
    else para.motivos |= 1 << mudou.length;
  }

  const textos: string[] = [];
  const posicao = new Map<string, number>();
  const cod = (v: string) => {
    let i = posicao.get(v);
    if (i === undefined) posicao.set(v, (i = textos.push(v) - 1));
    return i;
  };
  return {
    versao,
    textos,
    linhas: itens.filter((i) => !i.substituida).map((i) => [
      Math.floor(i.quando.getTime() / 86_400_000),
      i.quando.getUTCHours() * 60 + i.quando.getUTCMinutes(),
      cod(i.transportadora),
      cod(i.l.destino),
      cod(limpa(i.l.motorista) || "-"),
      cod(limpa(i.l.conferente) || "-"),
      cod(i.l.placa_cavalo || "-"),
      i.chaves.filter((c) => ultima.get(c) === i).length,
      i.l.paletes ?? 0,
      i.versoes,
      i.motivos,
    ]),
  };
}
