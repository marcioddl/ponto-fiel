// Painel público: tokenomics ao vivo (supply e distribuição), números do programa e
// movimentações recentes. Funciona sem carteira.
import { el, pontos, porcento, milhar } from "../formato.js";
import { listarPremios, saldoDe, ENDERECO } from "../contrato.js";
import { carregarEventos, horarioDos, movimentacoes, estatisticas } from "../eventos.js";
import { linhaMovimentacao, linkEndereco } from "./comum.js";
import { nomesConhecidos } from "./cartao.js";
import { REDE, IMPLANTACAO, linkExplorador } from "../config.js";

export async function renderizar(tela, ctx) {
  const { token } = ctx;
  const [eventos, premios, saldoCantina] = await Promise.all([carregarEventos(), listarPremios(), saldoDe(token.tesouraria)]);
  const est = estatisticas(eventos, { tesouraria: token.tesouraria, contratoEndereco: ENDERECO });
  const nomes = nomesConhecidos(token);

  const clientes = token.supply - saldoCantina - token.totalEmStake;
  const naoEmitido = token.supplyMaximo - token.supply;
  const fatias = [
    { nome: "Com os clientes", valor: clientes > 0n ? clientes : 0n, classe: "clientes" },
    { nome: "Em staking", valor: token.totalEmStake, classe: "staking" },
    { nome: "Com a cantina", valor: saldoCantina, classe: "cantina" },
    { nome: "Ainda não emitido", valor: naoEmitido, classe: "livre" },
  ];

  tela.append(
    el(
      "header",
      { class: "cabecalho" },
      el("h1", {}, "Painel do programa"),
      el("p", {}, "Tudo aqui é lido direto do contrato e dos eventos da blockchain; qualquer pessoa pode conferir no Etherscan.")
    ),
    distribuicao(token, fatias),
    el(
      "div",
      { class: "colunas colunas--painel" },
      numeros(token, est, premios),
      ficha(token)
    ),
    el(
      "div",
      { class: "colunas colunas--painel" },
      await recentes(eventos, premios, nomes, token),
      maioresSaldos(est.clientes, token, nomes)
    )
  );
}

function distribuicao(token, fatias) {
  const total = token.supplyMaximo;
  const pct = (v) => (total === 0n ? 0 : Number((v * 10_000n) / total) / 100);
  return el(
    "section",
    { class: "distribuicao", "aria-labelledby": "titulo-distribuicao" },
    el("h2", { id: "titulo-distribuicao" }, `Onde estão os ${pontos(total)} ${token.simbolo} do supply máximo`),
    el(
      "div",
      { class: "barra", role: "img", "aria-label": fatias.map((f) => `${f.nome}: ${pct(f.valor)}%`).join("; ") },
      fatias.map((f) => el("span", { class: `barra__fatia barra__fatia--${f.classe}`, style: `flex-grow: ${Math.max(pct(f.valor), 0)}` }))
    ),
    el(
      "ul",
      { class: "legenda" },
      fatias.map((f) =>
        el(
          "li",
          {},
          el("span", { class: `legenda__cor barra__fatia--${f.classe}`, "aria-hidden": "true" }),
          el("span", { class: "legenda__nome" }, f.nome),
          el("span", { class: "legenda__valor" }, `${pontos(f.valor, 0)} ${token.simbolo}`),
          el("span", { class: "legenda__pct" }, `${pct(f.valor).toLocaleString("pt-BR")}%`)
        )
      )
    ),
    el(
      "p",
      { class: "discreto" },
      `Em circulação: ${pontos(token.supply)} ${token.simbolo} (totalSupply). Pontos queimados em trocas voltam a contar como "ainda não emitido".`
    )
  );
}

function numeros(token, est, premios) {
  const s = token.simbolo;
  const linha = (rotulo, valor, detalhe) =>
    el("div", { class: "numeros__linha" }, el("dt", {}, rotulo), el("dd", {}, el("strong", {}, valor), detalhe && el("span", {}, detalhe)));
  return el(
    "section",
    { class: "folha", "aria-labelledby": "titulo-numeros" },
    el("h2", { id: "titulo-numeros" }, "Números do programa"),
    el(
      "dl",
      { class: "numeros" },
      linha("Compras registradas", milhar(est.compras), `${pontos(est.porCompras)} ${s} dados como cashback`),
      linha("Prêmios trocados", milhar(est.resgates), `${pontos(est.queimado)} ${s} queimados`),
      linha("Transferências entre clientes", milhar(est.transferencias), `${pontos(est.taxas)} ${s} de taxa para a cantina`),
      linha("Rendimento de staking pago", `${pontos(est.rendimentoPago)} ${s}`, null),
      linha("Clientes com pontos", milhar(est.clientes.length), null),
      linha("Prêmios no cardápio", milhar(premios.filter((p) => p.ativo).length), null),
      linha("Transações com o contrato", milhar(est.transacoes), "inclui o deploy")
    )
  );
}

function ficha(token) {
  const item = (rotulo, valor) => [el("dt", {}, rotulo), el("dd", {}, valor)];
  const contrato = linkExplorador("token", ENDERECO);
  const deploy = linkExplorador("tx", IMPLANTACAO.tx);
  return el(
    "section",
    { class: "folha", "aria-labelledby": "titulo-ficha" },
    el("h2", { id: "titulo-ficha" }, "Ficha do token"),
    el(
      "dl",
      { class: "ficha" },
      item("Nome", token.nome),
      item("Símbolo", token.simbolo),
      item("Padrão", "ERC-20 (OpenZeppelin 5)"),
      item("Casas decimais", String(token.decimais)),
      item("Supply total", `${pontos(token.supply)} ${token.simbolo}`),
      item("Supply máximo", `${pontos(token.supplyMaximo)} ${token.simbolo}`),
      item("Cashback", `${token.pontosPorReal} ${token.simbolo} por real`),
      item("Taxa de transferência", porcento(token.taxaBps)),
      item("Rendimento do staking", `${porcento(token.rendimentoBps)} ao ano`),
      item("Situação", token.pausado ? "Pausado" : "Funcionando"),
      item("Dono (cantina)", linkEndereco(token.dono)),
      item("Tesouraria", linkEndereco(token.tesouraria)),
      item("Rede", REDE.nome),
      item(
        "Contrato",
        contrato
          ? el("a", { href: contrato, target: "_blank", rel: "noopener", class: "mono quebra" }, ENDERECO)
          : el("span", { class: "mono quebra" }, ENDERECO)
      ),
      item(
        "Deploy",
        deploy
          ? el("a", { href: deploy, target: "_blank", rel: "noopener" }, `bloco ${milhar(IMPLANTACAO.bloco)}`)
          : `bloco ${milhar(IMPLANTACAO.bloco)}`
      )
    )
  );
}

async function recentes(eventos, premios, nomes, token) {
  const movs = movimentacoes(eventos, { premios }).filter((m) => m.tipo !== "admin").slice(0, 12);
  const horario = await horarioDos(movs.map((m) => m.bloco));
  return el(
    "section",
    { class: "folha", "aria-labelledby": "titulo-recentes" },
    el("h2", { id: "titulo-recentes" }, "Movimentações recentes"),
    movs.length
      ? el("ol", { class: "movs" }, movs.map((m) => linhaMovimentacao(m, { nomes, horario, simbolo: token.simbolo })))
      : el("p", { class: "discreto" }, "Nenhuma movimentação ainda.")
  );
}

function maioresSaldos(clientes, token, nomes) {
  return el(
    "section",
    { class: "folha", "aria-labelledby": "titulo-saldos" },
    el("h2", { id: "titulo-saldos" }, "Maiores saldos"),
    el("p", { class: "discreto" }, "Sem contar a cantina e o staking."),
    clientes.length
      ? el(
          "ol",
          { class: "ranking" },
          clientes.slice(0, 8).map(([conta, saldo]) =>
            el("li", {}, linkEndereco(conta, { nomes }), el("span", {}, `${pontos(saldo)} ${token.simbolo}`))
          )
        )
      : el("p", { class: "discreto" }, "Nenhum cliente com pontos ainda.")
  );
}
