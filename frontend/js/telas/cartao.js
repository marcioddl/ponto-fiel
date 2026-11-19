// Meu cartão: saldo (balanceOf), progresso até o próximo prêmio, transferência e extrato.
import { el, pontos, porcento, enderecoCurto, lerPontos } from "../formato.js";
import { lerConta, listarPremios, simularTransferencia, ENDERECO } from "../contrato.js";
import { carregarEventos, horarioDos, movimentacoes } from "../eventos.js";
import { campoEndereco, campoPontos, formulario, linhaMovimentacao } from "./comum.js";
import { linkExplorador } from "../config.js";

const SELOS = 10;

export async function renderizar(tela, ctx) {
  const { token, conta } = ctx;
  const premios = (await listarPremios()).filter((p) => p.ativo).sort((a, b) => (a.custo < b.custo ? -1 : 1));

  if (!conta) {
    tela.append(cartaoVazio(ctx, premios), comoFunciona(token));
    return;
  }

  const dados = await lerConta(conta);
  tela.append(
    el(
      "div",
      { class: "mesa" },
      cartaoFidelidade(ctx, dados, premios),
      el("section", { class: "painel-lateral", "aria-labelledby": "titulo-transferir" }, transferir(ctx, dados))
    ),
    extrato(ctx)
  );
}

// ───────────────────────────── Cartão ─────────────────────────────

function cartaoFidelidade(ctx, dados, premios) {
  const { token, conta, ehDono } = ctx;
  const proximo = premios.find((p) => p.custo > dados.saldo) ?? null;
  const alcancaveis = premios.filter((p) => p.custo <= dados.saldo);

  let cheios = SELOS;
  let legenda;
  if (proximo) {
    cheios = Number((dados.saldo * BigInt(SELOS)) / proximo.custo);
    legenda = [`Faltam ${pontos(proximo.custo - dados.saldo)} ${token.simbolo} para `, el("strong", {}, proximo.nome), "."];
  } else if (premios.length) {
    legenda = "Seus pontos já dão para qualquer prêmio do cardápio.";
  } else {
    cheios = 0;
    legenda = "A cantina ainda não cadastrou prêmios.";
  }

  const marcas = [];
  if (ehDono) marcas.push(el("span", { class: "marca-conta" }, "Carteira da cantina"));
  if (dados.bloqueado) marcas.push(el("span", { class: "marca-conta marca-conta--alerta" }, "Bloqueada pela cantina"));
  else if (dados.isento && !ehDono) marcas.push(el("span", { class: "marca-conta" }, "Isenta de taxa"));

  return el(
    "section",
    { class: "cartao", "aria-labelledby": "titulo-saldo" },
    el(
      "div",
      { class: "cartao__topo" },
      el("span", { class: "cartao__programa" }, token.nome),
      el("span", { class: "cartao__dono mono", title: conta }, enderecoCurto(conta))
    ),
    el("h1", { class: "cartao__rotulo", id: "titulo-saldo" }, "Seu saldo"),
    el(
      "p",
      { class: "cartao__saldo" },
      el("span", { class: "cartao__numero" }, pontos(dados.saldo)),
      el("span", { class: "cartao__simbolo" }, token.simbolo)
    ),
    dados.emStake > 0n &&
      el("p", { class: "cartao__extra" }, `Mais ${pontos(dados.emStake)} ${token.simbolo} guardados no staking.`, " ", el("a", { href: "#/staking" }, "Ver staking")),
    el(
      "ol",
      { class: "selos", "aria-label": `${Math.min(cheios, SELOS)} de ${SELOS} selos até o próximo prêmio` },
      Array.from({ length: SELOS }, (_, i) => el("li", { class: i < cheios ? "selo selo--cheio" : "selo" }))
    ),
    el("p", { class: "cartao__legenda" }, legenda),
    alcancaveis.length > 0 &&
      el(
        "p",
        { class: "cartao__legenda" },
        "Já dá para trocar: ",
        alcancaveis.map((p, i) => [i ? ", " : "", p.nome]),
        ". ",
        el("a", { href: "#/premios" }, "Ver prêmios")
      ),
    marcas.length > 0 && el("div", { class: "cartao__marcas" }, marcas)
  );
}

// ───────────────────────────── Transferir ─────────────────────────────

function transferir(ctx, dados) {
  const { token, conta } = ctx;
  const para = campoEndereco({ nome: "para", rotulo: "Para", proprio: conta, dica: "Endereço da carteira de quem vai receber." });
  const quantidade = campoPontos({ nome: "quantidade", rotulo: "Quantidade", maximo: dados.saldo, simbolo: token.simbolo });
  const previa = el("p", { class: "previa", "aria-live": "polite" });

  let espera;
  const atualizarPrevia = () => {
    clearTimeout(espera);
    espera = setTimeout(async () => {
      const valor = lerPontos(quantidade.entrada.value);
      const destino = para.entrada.value.trim();
      if (!valor || !/^0x[0-9a-fA-F]{40}$/.test(destino)) {
        previa.textContent = token.taxaBps
          ? `Transferências entre clientes pagam ${porcento(token.taxaBps)} de taxa, que vai para a cantina.`
          : "As transferências estão sem taxa.";
        return;
      }
      try {
        const { recebido, taxa } = await simularTransferencia(conta, destino, valor);
        previa.replaceChildren(
          `Quem recebe fica com ${pontos(recebido)} ${token.simbolo}. `,
          taxa > 0n ? `${pontos(taxa)} ${token.simbolo} (${porcento(token.taxaBps)}) ficam com a cantina como taxa.` : "Esta transferência não paga taxa."
        );
      } catch {
        previa.textContent = "";
      }
    }, 250);
  };
  para.entrada.addEventListener("input", atualizarPrevia);
  quantidade.entrada.addEventListener("input", atualizarPrevia);
  atualizarPrevia();

  const bloqueios = [];
  if (token.pausado) bloqueios.push("O programa está pausado: transferências suspensas.");
  if (dados.bloqueado) bloqueios.push("Sua carteira está bloqueada e não pode enviar pontos.");
  if (dados.saldo === 0n) bloqueios.push("Você ainda não tem pontos para transferir.");

  const form = formulario({
    classe: "formulario--transferir",
    campos: [para, quantidade],
    extra: previa,
    botao: "Transferir",
    preparar: () => {
      const destino = para.ler();
      const valor = quantidade.ler();
      if (!destino || !valor) return null;
      return { metodo: "transfer", args: [destino, valor], valor, destino };
    },
    sucesso: (p) => `${pontos(p.valor)} ${token.simbolo} transferidos para ${enderecoCurto(p.destino)}`,
    depois: () => ctx.recarregar(),
  });
  if (bloqueios.length) form.querySelectorAll("input, button").forEach((c) => (c.disabled = true));

  return [
    el("h2", { id: "titulo-transferir" }, "Transferir pontos"),
    el("p", { class: "discreto" }, "Mande pontos para um colega. A transação é assinada na sua carteira."),
    bloqueios.length > 0 && el("p", { class: "alerta" }, bloqueios[0]),
    form,
  ];
}

// ───────────────────────────── Extrato ─────────────────────────────

function extrato(ctx) {
  const lista = el("ol", { class: "movs" }, el("li", { class: "movs__vazio" }, "Carregando o extrato…"));
  const secao = el(
    "section",
    { class: "extrato", "aria-labelledby": "titulo-extrato" },
    el("h2", { id: "titulo-extrato" }, "Extrato"),
    el("p", { class: "discreto" }, "Lido dos eventos do contrato na blockchain, do mais recente para o mais antigo."),
    lista
  );

  (async () => {
    try {
      const todos = await listarPremios(); // todos, pelo id (inclusive os fora do cardápio)
      const movs = movimentacoes(await carregarEventos(), { premios: todos, conta: ctx.conta }).slice(0, 20);
      if (!ctx.vigente()) return;
      if (!movs.length) {
        lista.replaceChildren(el("li", { class: "movs__vazio" }, "Nenhuma movimentação ainda. Compre na cantina para ganhar seus primeiros pontos."));
        return;
      }
      const horario = await horarioDos(movs.map((m) => m.bloco));
      const nomes = nomesConhecidos(ctx.token);
      lista.replaceChildren(...movs.map((m) => linhaMovimentacao(m, { conta: ctx.conta, nomes, horario, simbolo: ctx.token.simbolo })));
    } catch (erro) {
      console.error(erro);
      lista.replaceChildren(el("li", { class: "movs__vazio" }, "Não foi possível carregar o extrato agora."));
    }
  })();
  return secao;
}

export function nomesConhecidos(token) {
  const nomes = { [token.tesouraria.toLowerCase()]: "cantina", [token.dono.toLowerCase()]: "cantina" };
  if (ENDERECO) nomes[ENDERECO.toLowerCase()] = "contrato (staking)";
  return nomes;
}

// ───────────────────────────── Sem carteira ─────────────────────────────

function cartaoVazio(ctx, premios) {
  const { token } = ctx;
  const menor = premios[0];
  return el(
    "div",
    { class: "mesa mesa--vazia" },
    el(
      "section",
      { class: "cartao cartao--vazio", "aria-labelledby": "titulo-boas-vindas" },
      el("div", { class: "cartao__topo" }, el("span", { class: "cartao__programa" }, token.nome)),
      el("h1", { class: "cartao__chamada", id: "titulo-boas-vindas" }, "Cada compra na cantina vira ponto. Junte e troque por um lanche."),
      el(
        "ol",
        { class: "selos", "aria-hidden": "true" },
        Array.from({ length: SELOS }, () => el("li", { class: "selo" }))
      ),
      el(
        "p",
        { class: "cartao__legenda" },
        `${token.pontosPorReal} ${token.simbolo} por real gasto`,
        menor ? `; o ${menor.nome.toLowerCase()} sai por ${pontos(menor.custo)} ${token.simbolo}.` : "."
      ),
      el("button", { class: "botao botao--grande", type: "button", onclick: () => ctx.conectar() }, "Conectar carteira para ver meu saldo")
    )
  );
}

function comoFunciona(token) {
  const contrato = linkExplorador("token", ENDERECO);
  return el(
    "section",
    { class: "como", "aria-labelledby": "titulo-como" },
    el("h2", { id: "titulo-como" }, "Como funciona"),
    el(
      "ol",
      { class: "passos" },
      el("li", {}, el("strong", {}, "Compre e informe sua carteira."), ` No caixa, a cantina registra a compra e você recebe ${token.pontosPorReal} ${token.simbolo} por real.`),
      el("li", {}, el("strong", {}, "Junte ou guarde rendendo."), ` Deixe pontos no staking a ${porcento(token.rendimentoBps)} ao ano ou mande para colegas (taxa de ${porcento(token.taxaBps)}).`),
      el("li", {}, el("strong", {}, "Troque por um prêmio."), " Os pontos usados são queimados e o comprovante fica na blockchain para o balcão conferir.")
    ),
    el(
      "p",
      { class: "discreto" },
      `${token.nome} (${token.simbolo}) é um token ERC-20 com supply máximo de ${pontos(token.supplyMaximo)} pontos; ${pontos(token.supply)} estão em circulação. `,
      contrato ? el("a", { href: contrato, target: "_blank", rel: "noopener" }, "Ver o token no Etherscan") : `Contrato ${ENDERECO}.`,
      " ",
      el("a", { href: "#/painel" }, "Ver o painel do programa")
    )
  );
}
