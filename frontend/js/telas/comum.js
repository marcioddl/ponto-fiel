// Peças repetidas entre as telas: campos de endereço e de pontos, botões ocupados,
// linhas de movimentação e o aviso para conectar a carteira.
import { getAddress, isAddress } from "../../vendor/ethers.min.js";
import { el, campo, lerPontos, pontos, pontosExatos, enderecoCurto, dataHora } from "../formato.js";
import { linkExplorador } from "../config.js";
import { ENDERECO } from "../contrato.js";
import { executar } from "../avisos.js";

const igual = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** Campo de endereço: devolve o endereço com checksum ou mostra o erro. */
export function campoEndereco({ nome, rotulo, dica, proprio = null }) {
  const c = campo({
    rotulo,
    nome,
    dica,
    type: "text",
    inputmode: "text",
    autocomplete: "off",
    spellcheck: "false",
    placeholder: "0x…",
    class: "mono",
  });
  c.ler = () => {
    const texto = c.entrada.value.trim();
    if (!texto) return c.erro("Cole o endereço da carteira (começa com 0x)."), null;
    if (!isAddress(texto)) return c.erro("Esse não é um endereço válido. Confira se copiou inteiro (42 caracteres)."), null;
    const endereco = getAddress(texto);
    if (igual(endereco, ENDERECO)) {
      return c.erro("Esse é o endereço do próprio contrato do token; pontos enviados para ele ficariam presos."), null;
    }
    if (proprio && igual(endereco, proprio)) return c.erro("Esse é o seu próprio endereço."), null;
    c.erro(null);
    return endereco;
  };
  return c;
}

/** Campo de quantidade de pontos, com botão "Tudo" quando há um máximo conhecido. */
export function campoPontos({ nome, rotulo, dica, maximo = null, simbolo = "FIEL" }) {
  const c = campo({ rotulo, nome, dica, type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "0" });
  c.entrada.after(el("span", { class: "campo__sufixo" }, simbolo));
  c.entrada.parentElement.classList.add("campo--pontos");
  if (maximo !== null) {
    const tudo = el(
      "button",
      {
        class: "botao-texto",
        type: "button",
        onclick: () => {
          c.entrada.value = pontosExatos(maximo);
          c.entrada.dispatchEvent(new Event("input", { bubbles: true }));
          c.entrada.focus();
        },
      },
      `Tudo (${pontos(maximo)})`
    );
    c.entrada.parentElement.querySelector("label").after(tudo);
  }
  c.ler = () => {
    const valor = lerPontos(c.entrada.value);
    if (valor === null || valor === 0n) return c.erro("Digite uma quantidade maior que zero (ex.: 150 ou 12,5)."), null;
    if (maximo !== null && valor > maximo) return c.erro(`Você tem ${pontos(maximo)} ${simbolo}.`), null;
    c.erro(null);
    return valor;
  };
  return c;
}

/**
 * Formulário que envia uma transação: valida, desabilita o botão enquanto a carteira
 * e a rede respondem e, se confirmar, chama `depois` (normalmente recarregar a tela).
 */
export function formulario({ classe = "", campos = [], botao, extra = null, preparar, sucesso, depois }) {
  const enviarBotao = el("button", { class: "botao", type: "submit" }, botao);
  const form = el("form", { class: `formulario ${classe}`.trim(), novalidate: true }, campos.map((c) => c.caixa ?? c), extra, enviarBotao);
  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const pedido = await preparar();
    if (!pedido) return;
    enviarBotao.disabled = true;
    const original = enviarBotao.textContent;
    enviarBotao.textContent = "Aguardando a carteira…";
    const resultado = await executar(pedido.metodo, pedido.args, { sucesso: typeof sucesso === "function" ? sucesso(pedido) : sucesso });
    enviarBotao.disabled = false;
    enviarBotao.textContent = original;
    if (resultado) await depois?.(resultado, pedido);
  });
  return form;
}

/** Botão que envia uma transação sem campos (pausar, sacar rendimento…). */
export function botaoAcao({ texto, classe = "botao", metodo, args = [], sucesso, depois, desabilitado = false }) {
  const botao = el("button", { class: classe, type: "button", disabled: desabilitado }, texto);
  botao.addEventListener("click", async () => {
    botao.disabled = true;
    const resultado = await executar(metodo, typeof args === "function" ? args() : args, { sucesso });
    botao.disabled = false;
    if (resultado) await depois?.(resultado);
  });
  return botao;
}

export function pedirCarteira(ctx, texto) {
  return el(
    "div",
    { class: "pedir-carteira" },
    el("p", {}, texto),
    el("button", { class: "botao", type: "button", onclick: () => ctx.conectar() }, "Conectar carteira")
  );
}

export function linkTx(hash, texto = "Ver no Etherscan") {
  const href = linkExplorador("tx", hash);
  return href ? el("a", { class: "link-externo", href, target: "_blank", rel: "noopener" }, texto) : null;
}

export function linkEndereco(endereco, { conta = null, nomes = {} } = {}) {
  const nome = igual(endereco, conta) ? "você" : nomes[endereco?.toLowerCase()] ?? enderecoCurto(endereco);
  const href = linkExplorador("address", endereco);
  const texto = el("span", { class: nome.startsWith("0x") ? "mono" : null }, nome);
  return href ? el("a", { href, target: "_blank", rel: "noopener", title: endereco }, texto) : el("span", { title: endereco }, texto);
}

/** Uma linha do extrato ou da lista de movimentações. */
export function linhaMovimentacao(mov, { conta = null, nomes = {}, horario, simbolo = "FIEL" }) {
  const quando = horario(mov.bloco);
  const detalhes = [];
  if (mov.tipo === "transferencia") {
    detalhes.push("de ", linkEndereco(mov.de, { conta, nomes }), " para ", linkEndereco(mov.para, { conta, nomes }));
    if (mov.taxa > 0n) detalhes.push(`, taxa de ${pontos(mov.taxa)} ${simbolo}`);
  } else if (mov.tipo === "compra" || mov.tipo === "emissao" || mov.tipo === "retirada" || mov.tipo === "rendimento") {
    if (!conta) detalhes.push("para ", linkEndereco(mov.para, { conta, nomes }));
  } else if (mov.tipo === "resgate" || mov.tipo === "stake" || mov.tipo === "queima") {
    if (!conta) detalhes.push("por ", linkEndereco(mov.de, { conta, nomes }));
  }

  let valor = null;
  if (conta && mov.efeito !== undefined && mov.efeito !== 0n) {
    valor = el(
      "span",
      { class: `mov__valor ${mov.efeito > 0n ? "mov__valor--entrada" : "mov__valor--saida"}` },
      `${mov.efeito > 0n ? "+" : "−"}${pontos(mov.efeito > 0n ? mov.efeito : -mov.efeito)}`
    );
  } else if (!conta && mov.valor) {
    valor = el("span", { class: "mov__valor" }, `${pontos(mov.valor)} ${simbolo}`);
  }

  return el(
    "li",
    { class: `mov mov--${mov.tipo}` },
    el(
      "div",
      { class: "mov__texto" },
      el("strong", {}, mov.titulo),
      el(
        "span",
        { class: "mov__detalhe" },
        detalhes.length ? detalhes : null,
        detalhes.length && quando ? el("br") : null,
        quando ? dataHora(quando) : null,
        " ",
        linkTx(mov.tx, "transação")
      )
    ),
    valor
  );
}
