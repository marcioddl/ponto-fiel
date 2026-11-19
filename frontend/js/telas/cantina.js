// Área da cantina (dona do contrato): registrar compras (mint), emitir pontos, cardápio de
// prêmios, blacklist, parâmetros do programa e pausa de emergência.
import { el, campo, pontos, porcento, reais, lerReais, enderecoCurto } from "../formato.js";
import { listarPremios } from "../contrato.js";
import { carregarEventos } from "../eventos.js";
import { executar } from "../avisos.js";
import { campoEndereco, campoPontos, formulario, botaoAcao, pedirCarteira, linkEndereco } from "./comum.js";

export async function renderizar(tela, ctx) {
  const { token, conta, ehDono } = ctx;
  const cabecalho = el(
    "header",
    { class: "cabecalho" },
    el("h1", {}, "Cantina"),
    el("p", {}, "Registre compras, cuide do cardápio de prêmios e dos parâmetros do programa. Só a carteira dona do contrato consegue fazer estas operações.")
  );
  if (!conta) {
    tela.append(cabecalho, pedirCarteira(ctx, "Conecte a carteira da cantina para continuar."));
    return;
  }
  if (!ehDono) {
    tela.append(
      cabecalho,
      el(
        "div",
        { class: "quadro" },
        el("h2", {}, "Esta carteira não é a da cantina"),
        el("p", {}, "A carteira conectada é ", el("span", { class: "mono" }, enderecoCurto(conta)), ". A da cantina é ", linkEndereco(token.dono), "."),
        el("p", {}, "Troque de conta na MetaMask para usar esta área. Os clientes usam as abas Meu cartão, Prêmios e Staking.")
      )
    );
    return;
  }

  const [premios, bloqueadas] = await Promise.all([listarPremios(), carteirasBloqueadas()]);
  const recarregar = () => ctx.recarregar();

  tela.append(
    cabecalho,
    el(
      "div",
      { class: "colunas" },
      secao("Registrar compra", `O cliente ganha ${token.pontosPorReal} ${token.simbolo} por real gasto.`, registrarCompra(token, recarregar), "destaque"),
      secao("Emitir pontos", `Bônus e campanhas. Ainda dá para emitir ${pontos(token.supplyMaximo - token.supply)} ${token.simbolo} até o supply máximo.`, emitir(token, recarregar))
    ),
    secao("Cardápio de prêmios", "Prêmios fora do cardápio continuam registrados, mas não podem ser trocados.", cardapio(token, premios, recarregar)),
    el(
      "div",
      { class: "colunas" },
      secao("Bloquear carteira", "Uma carteira bloqueada não envia, não recebe nem troca pontos (blacklist).", bloqueio(token, bloqueadas, recarregar)),
      secao("Pausa de emergência", "Congela transferências, trocas, compras e staking de todo mundo.", pausa(token, recarregar))
    ),
    secao("Parâmetros do programa", "Mudanças valem a partir da próxima transação.", parametros(token, recarregar))
  );
}

function secao(titulo, texto, conteudo, variante = "") {
  const id = `titulo-${titulo.toLowerCase().normalize("NFD").replace(/[^a-z]+/g, "-")}`;
  return el(
    "section",
    { class: `folha ${variante ? `folha--${variante}` : ""}`.trim(), "aria-labelledby": id },
    el("h2", { id }, titulo),
    texto && el("p", { class: "discreto" }, texto),
    conteudo
  );
}

// ───────────────────────────── Compras e emissão ─────────────────────────────

function registrarCompra(token, recarregar) {
  const cliente = campoEndereco({ nome: "cliente", rotulo: "Carteira do cliente" });
  const valor = campo({ rotulo: "Valor da compra (R$)", nome: "valor", type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "12,50" });
  const previa = el("p", { class: "previa", "aria-live": "polite" });
  const atualizar = () => {
    const centavos = lerReais(valor.entrada.value);
    previa.textContent = centavos
      ? `${reais(centavos)} viram ${pontos((BigInt(centavos) * BigInt(token.pontosPorReal) * 10n ** 18n) / 100n)} ${token.simbolo}.`
      : "";
  };
  valor.entrada.addEventListener("input", atualizar);

  return formulario({
    campos: [cliente, valor],
    extra: previa,
    botao: "Registrar compra",
    preparar: () => {
      const endereco = cliente.ler();
      const centavos = lerReais(valor.entrada.value);
      if (!centavos) valor.erro("Digite o valor em reais, por exemplo 12,50.");
      else valor.erro(null);
      if (!endereco || !centavos) return null;
      return { metodo: "registrarCompra", args: [endereco, centavos], endereco, centavos };
    },
    sucesso: (p) => `Compra de ${reais(p.centavos)} registrada para ${enderecoCurto(p.endereco)}`,
    depois: recarregar,
  });
}

function emitir(token, recarregar) {
  const para = campoEndereco({ nome: "mint-para", rotulo: "Para" });
  const quantidade = campoPontos({ nome: "mint-quantidade", rotulo: "Quantidade", simbolo: token.simbolo });
  return formulario({
    campos: [para, quantidade],
    botao: "Emitir pontos",
    preparar: () => {
      const endereco = para.ler();
      const valor = quantidade.ler();
      return endereco && valor && { metodo: "mint", args: [endereco, valor], endereco, valor };
    },
    sucesso: (p) => `${pontos(p.valor)} ${token.simbolo} emitidos para ${enderecoCurto(p.endereco)}`,
    depois: recarregar,
  });
}

// ───────────────────────────── Prêmios ─────────────────────────────

function cardapio(token, premios, recarregar) {
  const lista = premios.length
    ? el(
        "ul",
        { class: "lista-premios" },
        premios.map((p) =>
          el(
            "li",
            { class: p.ativo ? "" : "inativo" },
            el("span", { class: "lista-premios__nome" }, p.nome),
            el("span", { class: "lista-premios__custo" }, `${pontos(p.custo)} ${token.simbolo}`),
            botaoAcao({
              texto: p.ativo ? "Tirar do cardápio" : "Voltar ao cardápio",
              classe: "botao botao--claro botao--pequeno",
              metodo: "definirPremioAtivo",
              args: [p.id, !p.ativo],
              sucesso: p.ativo ? `${p.nome} saiu do cardápio` : `${p.nome} voltou ao cardápio`,
              depois: recarregar,
            })
          )
        )
      )
    : el("p", { class: "discreto" }, "Nenhum prêmio cadastrado.");

  const nome = campo({ rotulo: "Nome do prêmio", nome: "premio-nome", type: "text", maxlength: 64, autocomplete: "off", placeholder: "Pão de queijo" });
  const custo = campo({ rotulo: `Custo (${token.simbolo})`, nome: "premio-custo", type: "text", inputmode: "numeric", autocomplete: "off", placeholder: "300" });
  const form = formulario({
    classe: "formulario--premio",
    campos: [nome, custo],
    botao: "Cadastrar prêmio",
    preparar: () => {
      const texto = nome.entrada.value.trim();
      const bytes = new TextEncoder().encode(texto).length;
      nome.erro(bytes === 0 ? "Dê um nome ao prêmio." : bytes > 64 ? "Use no máximo 64 caracteres." : null);
      const pontosInteiros = custo.entrada.value.trim().replace(/\./g, "");
      const valido = /^[1-9]\d{0,8}$/.test(pontosInteiros);
      custo.erro(valido ? null : "Use um número inteiro de pontos, como 300.");
      if (!bytes || bytes > 64 || !valido) return null;
      return { metodo: "cadastrarPremio", args: [texto, BigInt(pontosInteiros)], texto };
    },
    sucesso: (p) => `${p.texto} entrou no cardápio`,
    depois: recarregar,
  });
  return [lista, el("h3", {}, "Novo prêmio"), form];
}

// ───────────────────────────── Blacklist e pausa ─────────────────────────────

/** Estado atual de cada carteira que já teve o bloqueio alterado (último evento vale). */
async function carteirasBloqueadas() {
  const estado = new Map();
  for (const e of await carregarEventos()) {
    if (e.nome === "BloqueioAlterado") estado.set(e.args.conta, e.args.bloqueado);
  }
  return [...estado.entries()].filter(([, bloqueada]) => bloqueada).map(([conta]) => conta);
}

function bloqueio(token, bloqueadas, recarregar) {
  const alvo = campoEndereco({ nome: "bloqueio", rotulo: "Carteira" });
  const enviar = async (bloquear) => {
    const endereco = alvo.ler();
    if (!endereco) return;
    const resultado = await executar("definirBloqueio", [endereco, bloquear], {
      sucesso: bloquear ? `${enderecoCurto(endereco)} bloqueada` : `${enderecoCurto(endereco)} desbloqueada`,
    });
    if (resultado) await recarregar();
  };
  return [
    el(
      "form",
      { class: "formulario", novalidate: true, onsubmit: (e) => (e.preventDefault(), enviar(true)) },
      alvo.caixa,
      el(
        "div",
        { class: "botoes" },
        el("button", { class: "botao botao--perigo", type: "submit" }, "Bloquear"),
        el("button", { class: "botao botao--claro", type: "button", onclick: () => enviar(false) }, "Desbloquear")
      )
    ),
    el("h3", {}, "Bloqueadas agora"),
    bloqueadas.length
      ? el(
          "ul",
          { class: "lista-simples" },
          bloqueadas.map((c) =>
            el(
              "li",
              {},
              linkEndereco(c),
              botaoAcao({
                texto: "Desbloquear",
                classe: "botao botao--claro botao--pequeno",
                metodo: "definirBloqueio",
                args: [c, false],
                sucesso: `${enderecoCurto(c)} desbloqueada`,
                depois: recarregar,
              })
            )
          )
        )
      : el("p", { class: "discreto" }, "Nenhuma carteira bloqueada."),
  ];
}

function pausa(token, recarregar) {
  return [
    el("p", { class: token.pausado ? "situacao situacao--pausado" : "situacao" }, token.pausado ? "O programa está pausado." : "O programa está funcionando."),
    botaoAcao({
      texto: token.pausado ? "Retomar o programa" : "Pausar o programa",
      classe: token.pausado ? "botao" : "botao botao--perigo",
      metodo: token.pausado ? "unpause" : "pause",
      sucesso: token.pausado ? "Programa retomado" : "Programa pausado",
      depois: recarregar,
    }),
  ];
}

// ───────────────────────────── Parâmetros ─────────────────────────────

function parametros(token, recarregar) {
  const percentual = (nome, rotulo, atualBps, maximoBps, metodo, sucesso) => {
    const c = campo({ rotulo, nome, type: "text", inputmode: "decimal", autocomplete: "off", value: (atualBps / 100).toLocaleString("pt-BR"), dica: `Atual: ${porcento(atualBps)}. Máximo: ${porcento(maximoBps)}.` });
    return formulario({
      classe: "formulario--linha",
      campos: [c],
      botao: "Salvar",
      preparar: () => {
        const texto = c.entrada.value.trim().replace("%", "").replace(",", ".");
        const bps = Math.round(Number(texto) * 100);
        const ok = texto !== "" && Number.isFinite(bps) && bps >= 0 && bps <= maximoBps && /^\d+(\.\d{1,2})?$/.test(texto);
        c.erro(ok ? null : `Use um valor de 0 a ${porcento(maximoBps)}, com até duas casas.`);
        return ok && { metodo, args: [bps], bps };
      },
      sucesso: (p) => `${sucesso}: ${porcento(p.bps)}`,
      depois: recarregar,
    });
  };

  const porReal = campo({ rotulo: `${token.simbolo} por real`, nome: "por-real", type: "text", inputmode: "numeric", autocomplete: "off", value: String(token.pontosPorReal), dica: "De 1 a 1.000." });
  const formPorReal = formulario({
    classe: "formulario--linha",
    campos: [porReal],
    botao: "Salvar",
    preparar: () => {
      const n = Number(porReal.entrada.value.trim());
      const ok = Number.isInteger(n) && n >= 1 && n <= 1000;
      porReal.erro(ok ? null : "Use um número inteiro de 1 a 1.000.");
      return ok && { metodo: "definirPontosPorReal", args: [n], n };
    },
    sucesso: (p) => `Agora são ${p.n} ${token.simbolo} por real`,
    depois: recarregar,
  });

  const isencao = campoEndereco({ nome: "isencao", rotulo: "Carteira parceira", dica: "Transferências de ou para ela não pagam taxa." });
  const enviarIsencao = async (isento) => {
    const endereco = isencao.ler();
    if (!endereco) return;
    const r = await executar("definirIsencao", [endereco, isento], {
      sucesso: isento ? `${enderecoCurto(endereco)} isenta de taxa` : `${enderecoCurto(endereco)} volta a pagar taxa`,
    });
    if (r) await recarregar();
  };

  const tesouraria = campoEndereco({ nome: "tesouraria", rotulo: "Nova tesouraria", dica: `Recebe as taxas. Atual: ${enderecoCurto(token.tesouraria)}.` });
  const formTesouraria = formulario({
    classe: "formulario--linha",
    campos: [tesouraria],
    botao: "Trocar tesouraria",
    preparar: () => {
      const endereco = tesouraria.ler();
      return endereco && { metodo: "definirTesouraria", args: [endereco], endereco };
    },
    sucesso: (p) => `Taxas agora vão para ${enderecoCurto(p.endereco)}`,
    depois: recarregar,
  });

  return el(
    "div",
    { class: "parametros" },
    percentual("taxa", "Taxa de transferência (%)", token.taxaBps, 500, "definirTaxaTransferencia", "Nova taxa de transferência"),
    percentual("rendimento", "Rendimento do staking (% ao ano)", token.rendimentoBps, 5000, "definirRendimentoAnual", "Novo rendimento do staking"),
    formPorReal,
    formTesouraria,
    el(
      "form",
      { class: "formulario formulario--linha", novalidate: true, onsubmit: (e) => (e.preventDefault(), enviarIsencao(true)) },
      isencao.caixa,
      el(
        "div",
        { class: "botoes" },
        el("button", { class: "botao", type: "submit" }, "Isentar"),
        el("button", { class: "botao botao--claro", type: "button", onclick: () => enviarIsencao(false) }, "Remover isenção")
      )
    )
  );
}
