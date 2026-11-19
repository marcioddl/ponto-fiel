// Prêmios: o cardápio de trocas. Resgatar queima os pontos (burn) e emite PremioResgatado,
// que serve de comprovante para o balcão.
import { el, pontos, dataHora } from "../formato.js";
import { listarPremios, saldoDe } from "../contrato.js";
import { executar } from "../avisos.js";
import { pedirCarteira, linkTx } from "./comum.js";
import { linkExplorador } from "../config.js";

export async function renderizar(tela, ctx) {
  const { token, conta } = ctx;
  const [premios, saldo] = await Promise.all([listarPremios(), conta ? saldoDe(conta) : Promise.resolve(null)]);
  const ativos = premios.filter((p) => p.ativo);
  const comprovante = el("div", { class: "comprovante-area", "aria-live": "polite" });

  const itens = ativos.map((premio) => {
    let acao;
    if (!conta) {
      acao = el("span", { class: "cardapio__nota" }, "Conecte a carteira");
    } else if (saldo < premio.custo) {
      acao = el("span", { class: "cardapio__nota" }, `Faltam ${pontos(premio.custo - saldo)} ${token.simbolo}`);
    } else {
      const botao = el("button", { class: "botao botao--pequeno", type: "button", disabled: token.pausado }, "Trocar");
      botao.addEventListener("click", async () => {
        botao.disabled = true;
        const resultado = await executar("resgatarPremio", [premio.id], { sucesso: `${premio.nome}: troca confirmada` });
        botao.disabled = false;
        if (!resultado) return;
        await ctx.recarregar();
        mostrarComprovante(premio, resultado, ctx);
      });
      acao = botao;
    }
    return el(
      "li",
      { class: "cardapio__item" },
      el("span", { class: "cardapio__nome" }, premio.nome),
      el("span", { class: "cardapio__pontilhado", "aria-hidden": "true" }),
      el("span", { class: "cardapio__preco" }, pontos(premio.custo), el("small", {}, ` ${token.simbolo}`)),
      el("span", { class: "cardapio__acao" }, acao)
    );
  });

  tela.append(
    el(
      "section",
      { class: "quadro-cardapio", "aria-labelledby": "titulo-premios" },
      el("h1", { id: "titulo-premios" }, "Prêmios"),
      el(
        "p",
        { class: "quadro-cardapio__sub" },
        conta ? `Seu saldo: ${pontos(saldo)} ${token.simbolo}` : "Troque seus pontos por um lanche no balcão da cantina."
      ),
      itens.length
        ? el("ul", { class: "cardapio" }, itens)
        : el("p", { class: "cardapio__vazio" }, "A cantina ainda não cadastrou prêmios."),
      el(
        "p",
        { class: "quadro-cardapio__rodape" },
        "Na troca, os pontos são queimados: saem de circulação e o supply total diminui."
      )
    ),
    comprovante,
    !conta && pedirCarteira(ctx, "Conecte sua carteira para trocar pontos por prêmios.")
  );
}

/**
 * Comprovante mostrado depois da troca: o balcão confere a transação no Etherscan.
 * Entra na tela já recarregada (com o saldo novo), por isso procura a área no documento.
 */
function mostrarComprovante(premio, resultado, ctx) {
  const area = document.querySelector(".comprovante-area");
  if (!area) return;
  const evento = resultado.eventos.find((e) => e.name === "PremioResgatado");
  const href = linkExplorador("tx", resultado.tx.hash);
  area.replaceChildren(
    el(
      "div",
      { class: "comprovante", role: "status" },
      el("h2", {}, "Comprovante de troca"),
      el(
        "dl",
        {},
        el("dt", {}, "Prêmio"),
        el("dd", {}, premio.nome),
        el("dt", {}, "Pontos queimados"),
        el("dd", {}, `${pontos(evento?.args.custo ?? premio.custo)} ${ctx.token.simbolo}`),
        el("dt", {}, "Quando"),
        el("dd", {}, dataHora(Math.floor(Date.now() / 1000))),
        el("dt", {}, "Bloco"),
        el("dd", {}, String(resultado.recibo.blockNumber)),
        el("dt", {}, "Transação"),
        el("dd", { class: "mono quebra" }, resultado.tx.hash)
      ),
      el("p", {}, "Mostre esta tela no balcão para retirar o prêmio. ", href ? linkTx(resultado.tx.hash, "Abrir a transação no Etherscan") : null)
    )
  );
  area.scrollIntoView({ block: "nearest", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
