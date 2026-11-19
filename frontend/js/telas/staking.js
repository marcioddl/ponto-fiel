// Staking simples: pontos travados no contrato rendem juros simples ao ano, pagos com
// pontos novos (mint) até o supply máximo.
import { el, pontos, porcento, lerPontos } from "../formato.js";
import { lerConta } from "../contrato.js";
import { campoPontos, formulario, botaoAcao, pedirCarteira } from "./comum.js";

const UM_ANO = 365n * 24n * 60n * 60n;
const UM_MES = 30n * 24n * 60n * 60n;

export async function renderizar(tela, ctx) {
  const { token, conta } = ctx;
  const cabecalho = el(
    "header",
    { class: "cabecalho" },
    el("h1", {}, "Staking"),
    el(
      "p",
      {},
      `Deixe pontos guardados no contrato e ganhe ${porcento(token.rendimentoBps)} ao ano, calculados por segundo. `,
      "Retire quando quiser; o rendimento fica separado, esperando você sacar."
    )
  );

  if (!conta) {
    tela.append(cabecalho, pedirCarteira(ctx, "Conecte a carteira para guardar pontos no staking."), totalPrograma(token));
    return;
  }

  const dados = await lerConta(conta);
  const rendimentoAoVivo = el("span", { class: "poupanca__numero" }, pontos(dados.rendimento, 6));
  const porSegundo = (dados.emStake * BigInt(token.rendimentoBps)) / (10_000n * UM_ANO);

  // O rendimento cresce a cada segundo no contrato; aqui a conta é refeita no navegador
  // a partir da última leitura, sem consultar a rede de novo.
  const relogio = setInterval(() => {
    if (!rendimentoAoVivo.isConnected) return clearInterval(relogio);
    const passados = BigInt(Math.floor((Date.now() - dados.lidoEm) / 1000));
    rendimentoAoVivo.textContent = pontos(dados.rendimento + porSegundo * passados, 6);
  }, 1000);

  const bloqueado = token.pausado || dados.bloqueado;
  const motivo = token.pausado
    ? "O programa está pausado: o staking volta quando a cantina retomar."
    : dados.bloqueado
      ? "Sua carteira está bloqueada pela cantina."
      : null;

  const guardar = campoPontos({ nome: "guardar", rotulo: "Quanto guardar", maximo: dados.saldo, simbolo: token.simbolo });
  const simulacao = el("p", { class: "previa", "aria-live": "polite" });
  const simular = () => {
    const valor = lerPontos(guardar.entrada.value);
    const total = (valor ?? 0n) + dados.emStake;
    simulacao.textContent = total > 0n
      ? `Com ${pontos(total)} ${token.simbolo} no staking, você ganha cerca de ${pontos((total * BigInt(token.rendimentoBps) * UM_MES) / (10_000n * UM_ANO))} ${token.simbolo} por mês.`
      : `1.000 ${token.simbolo} no staking rendem cerca de ${pontos((10n ** 21n * BigInt(token.rendimentoBps) * UM_MES) / (10_000n * UM_ANO))} ${token.simbolo} por mês.`;
  };
  guardar.entrada.addEventListener("input", simular);
  simular();

  const retirar = campoPontos({ nome: "retirar", rotulo: "Quanto retirar", maximo: dados.emStake, simbolo: token.simbolo });

  const formGuardar = formulario({
    campos: [guardar],
    extra: simulacao,
    botao: "Guardar no staking",
    preparar: () => {
      const valor = guardar.ler();
      return valor && { metodo: "fazerStake", args: [valor], valor };
    },
    sucesso: (p) => `${pontos(p.valor)} ${token.simbolo} guardados no staking`,
    depois: () => ctx.recarregar(),
  });
  const formRetirar = formulario({
    campos: [retirar],
    botao: "Retirar do staking",
    preparar: () => {
      const valor = retirar.ler();
      return valor && { metodo: "retirarStake", args: [valor], valor };
    },
    sucesso: (p) => `${pontos(p.valor)} ${token.simbolo} voltaram para o seu saldo`,
    depois: () => ctx.recarregar(),
  });
  if (bloqueado || dados.saldo === 0n) desabilitar(formGuardar);
  if (bloqueado || dados.emStake === 0n) desabilitar(formRetirar);

  const sacar = botaoAcao({
    texto: "Sacar rendimento",
    metodo: "sacarRendimento",
    sucesso: "Rendimento sacado para o seu saldo",
    desabilitado: bloqueado || (dados.rendimento === 0n && dados.emStake === 0n),
    depois: () => ctx.recarregar(),
  });

  tela.append(
    cabecalho,
    motivo && el("p", { class: "alerta" }, motivo),
    el(
      "section",
      { class: "poupanca", "aria-label": "Seu staking" },
      el(
        "div",
        { class: "poupanca__bloco" },
        el("h2", {}, "Guardado"),
        el("p", {}, el("span", { class: "poupanca__numero" }, pontos(dados.emStake)), ` ${token.simbolo}`)
      ),
      el(
        "div",
        { class: "poupanca__bloco poupanca__bloco--rendimento" },
        el("h2", {}, "Rendimento para sacar"),
        el("p", {}, rendimentoAoVivo, ` ${token.simbolo}`),
        sacar
      ),
      el(
        "div",
        { class: "poupanca__bloco" },
        el("h2", {}, "Saldo livre"),
        el("p", {}, el("span", { class: "poupanca__numero" }, pontos(dados.saldo)), ` ${token.simbolo}`)
      )
    ),
    el(
      "div",
      { class: "colunas" },
      el("section", { class: "folha", "aria-labelledby": "titulo-guardar" }, el("h2", { id: "titulo-guardar" }, "Guardar pontos"), formGuardar),
      el("section", { class: "folha", "aria-labelledby": "titulo-retirar" }, el("h2", { id: "titulo-retirar" }, "Retirar pontos"), formRetirar)
    ),
    totalPrograma(token)
  );
}

function desabilitar(form) {
  form.querySelectorAll("input, button").forEach((c) => (c.disabled = true));
}

function totalPrograma(token) {
  return el(
    "p",
    { class: "discreto rodape-tela" },
    `No programa todo, ${pontos(token.totalEmStake)} ${token.simbolo} estão em staking. `,
    "O rendimento é pago com pontos novos e para quando o token chega ao supply máximo de ",
    `${pontos(token.supplyMaximo)} ${token.simbolo}.`
  );
}
