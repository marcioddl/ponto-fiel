// Utilitários de interface: criação segura de elementos e formatação de valores.
import { formatUnits, parseUnits } from "../vendor/ethers.min.js";

export const DECIMAIS = 18;

/**
 * Cria um elemento. Textos entram como nós de texto (nunca como HTML), então dados
 * vindos da blockchain — como o nome de um prêmio — não executam código.
 */
export function el(tag, atributos = {}, ...filhos) {
  const no = document.createElement(tag);
  for (const [chave, valor] of Object.entries(atributos ?? {})) {
    if (valor === false || valor == null) continue;
    if (chave === "class") no.className = valor;
    else if (chave.startsWith("on") && typeof valor === "function") no.addEventListener(chave.slice(2), valor);
    else no.setAttribute(chave, valor === true ? "" : String(valor));
  }
  for (const filho of filhos.flat(Infinity)) {
    if (filho == null || filho === false) continue;
    no.append(filho instanceof Node ? filho : document.createTextNode(String(filho)));
  }
  return no;
}

/** Ícones SVG simples, desenhados à mão (sem biblioteca). */
export function icone(nome, tamanho = 20) {
  const SVG = "http://www.w3.org/2000/svg";
  const caminhos = {
    xicara: "M5 8h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V8Zm11 1h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2M11 3v2M14 3v2",
    seta: "M5 12h14M13 6l6 6-6 6",
    copiar: "M9 9h10v10H9zM5 15V5h10",
    externo: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
    cadeado: "M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3",
    pausa: "M9 5v14M15 5v14",
  };
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", tamanho);
  svg.setAttribute("height", tamanho);
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "icone");
  const caminho = document.createElementNS(SVG, "path");
  caminho.setAttribute("d", caminhos[nome]);
  svg.append(caminho);
  return svg;
}

/**
 * 2499500000000000000000n -> "2.499,5". Corta (não arredonda) as casas extras,
 * para nunca mostrar mais pontos do que a pessoa tem.
 */
export function pontos(valor, casas = 2) {
  const [inteira, fracao = ""] = formatUnits(valor, DECIMAIS).split(".");
  const negativo = inteira.startsWith("-");
  const digitos = negativo ? inteira.slice(1) : inteira;
  const milhares = digitos.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const decimais = fracao.slice(0, casas).replace(/0+$/, "");
  return `${negativo ? "-" : ""}${milhares}${decimais ? `,${decimais}` : ""}`;
}

/** Valor exato para preencher um campo (botão "Tudo"): 2499.5 -> "2499,5" */
export function pontosExatos(valor) {
  return formatUnits(valor, DECIMAIS).replace(/\.0$/, "").replace(".", ",");
}

/**
 * Lê uma quantidade digitada em português: "1.250,5", "1250,5", "1250.5" ou "1.250".
 * Devolve o valor em unidades do token (BigInt) ou null se não for um número válido.
 */
export function lerPontos(texto) {
  let t = String(texto ?? "").trim().replace(/\s/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  if (!/^\d+(\.\d{1,18})?$/.test(t)) return null;
  try {
    return parseUnits(t, DECIMAIS);
  } catch {
    return null;
  }
}

/** "12,50" ou "12.50" ou "12" (reais) -> 1250 centavos; null se inválido. */
export function lerReais(texto) {
  let t = String(texto ?? "").trim().replace(/^R\$\s*/i, "").replace(/\s/g, "");
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [reais, centavos = ""] = t.split(".");
  return Number(reais) * 100 + Number(centavos.padEnd(2, "0"));
}

export function reais(centavos) {
  return (Number(centavos) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** pontos-base -> "1%" / "12%" / "2,5%" */
export function porcento(bps) {
  return `${(Number(bps) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
}

export function enderecoCurto(endereco) {
  return `${endereco.slice(0, 6)}…${endereco.slice(-4)}`;
}

export function milhar(n) {
  return Number(n).toLocaleString("pt-BR");
}

/** timestamp em segundos -> "19/11/2026 14:30" */
export function dataHora(segundos) {
  return new Date(Number(segundos) * 1000).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export async function copiar(texto) {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Campo de formulário com rótulo, dica e mensagem de erro ligados por aria. */
export function campo({ rotulo, nome, dica, ...atributos }) {
  const id = `campo-${nome}`;
  const entrada = el("input", { id, name: nome, "aria-describedby": dica ? `${id}-dica` : null, ...atributos });
  const erro = el("p", { class: "campo__erro", id: `${id}-erro`, hidden: true });
  const caixa = el(
    "div",
    { class: "campo" },
    el("label", { for: id }, rotulo),
    entrada,
    dica && el("p", { class: "campo__dica", id: `${id}-dica` }, dica),
    erro
  );
  return {
    caixa,
    entrada,
    erro(texto) {
      erro.hidden = !texto;
      erro.textContent = texto ?? "";
      entrada.setAttribute("aria-invalid", texto ? "true" : "false");
      if (texto) entrada.setAttribute("aria-errormessage", erro.id);
    },
  };
}
