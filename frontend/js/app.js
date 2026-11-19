// Ponto de entrada: rotas (#/cartao, #/premios, #/staking, #/painel, #/cantina),
// barra superior com a carteira, aviso de pausa e rodapé.
import { REDE, IMPLANTACAO, linkExplorador } from "./config.js";
import { el, enderecoCurto, copiar } from "./formato.js";
import {
  carteira,
  aoMudarCarteira,
  carteirasDisponiveis,
  conectar,
  reconectar,
  desconectar,
  naRedeCerta,
  trocarDeRede,
  adicionarTokenNaCarteira,
} from "./carteira.js";
import { lerToken, mensagemDeErro } from "./contrato.js";
import { avisar } from "./avisos.js";
import * as cartao from "./telas/cartao.js";
import * as premios from "./telas/premios.js";
import * as staking from "./telas/staking.js";
import * as painel from "./telas/painel.js";
import * as cantina from "./telas/cantina.js";

const TELAS = { cartao, premios, staking, painel, cantina };
const TITULOS = { cartao: "Meu cartão", premios: "Prêmios", staking: "Staking", painel: "Painel", cantina: "Cantina" };

const estado = { token: null };
let vez = 0;

const igual = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const ehDono = () => igual(carteira.conta, estado.token?.dono);

// ───────────────────────────── Rotas ─────────────────────────────

function rotaAtual() {
  const rota = location.hash.replace(/^#\/?/, "").split("/")[0];
  return TELAS[rota] ? rota : "cartao";
}

async function rotear({ manterFoco = false } = {}) {
  const minhaVez = ++vez;
  const rota = rotaAtual();
  const main = document.getElementById("conteudo");

  document.querySelectorAll(".abas a").forEach((aba) => {
    if (aba.dataset.rota === rota) aba.setAttribute("aria-current", "page");
    else aba.removeAttribute("aria-current");
  });
  document.title = `${TITULOS[rota]} — Ponto Fiel`;

  if (!IMPLANTACAO) {
    main.replaceChildren(semContrato());
    return;
  }

  if (!main.firstElementChild || main.firstElementChild.dataset.rota !== rota) {
    main.replaceChildren(el("p", { class: "carregando" }, "Carregando…"));
  }
  try {
    const token = await lerToken();
    if (minhaVez !== vez) return;
    estado.token = token;
    desenharFaixaDePausa();
    desenharConta();

    const tela = el("div", { class: "tela", "data-rota": rota });
    // As telas montam listas com `condicao && elemento`; valores falsos não viram texto.
    const anexar = tela.append.bind(tela);
    tela.append = (...nos) => anexar(...nos.flat(Infinity).filter((n) => n != null && n !== false));
    await TELAS[rota].renderizar(tela, {
      conta: carteira.conta,
      token,
      ehDono: ehDono(),
      vigente: () => minhaVez === vez,
      recarregar: () => rotear({ manterFoco: true }),
      conectar: () => abrirConexao(),
    });
    if (minhaVez !== vez) return;
    main.replaceChildren(tela);
    if (!manterFoco) main.focus({ preventScroll: true });
  } catch (erro) {
    console.error(erro);
    if (minhaVez !== vez) return;
    main.replaceChildren(
      el(
        "div",
        { class: "quadro" },
        el("h2", {}, "Não foi possível carregar esta página"),
        el("p", {}, mensagemDeErro(erro)),
        el("button", { class: "botao botao--claro", type: "button", onclick: () => rotear() }, "Tentar de novo")
      )
    );
  }
}

function semContrato() {
  return el(
    "div",
    { class: "quadro" },
    el("h2", {}, `Nenhum token implantado na rede ${REDE.nome}`),
    el("p", {}, "Implante o contrato na Sepolia e recarregue a página:"),
    el("code", { class: "codigo-linha" }, "npm run deploy:sepolia"),
    el("p", {}, "Para testar na rede local, rode npm run node e, em outro terminal:"),
    el("code", { class: "codigo-linha" }, "npm run deploy:local"),
    el("p", { class: "discreto" }, "Para escolher a rede, acrescente ?rede=sepolia ou ?rede=localhost ao endereço.")
  );
}

function desenharFaixaDePausa() {
  const faixa = document.getElementById("faixa");
  if (estado.token?.pausado) {
    faixa.hidden = false;
    faixa.replaceChildren(
      el("strong", {}, "Programa pausado pela cantina."),
      " Transferências, trocas de prêmios, compras e staking estão suspensos até a cantina retomar."
    );
  } else {
    faixa.hidden = true;
    faixa.replaceChildren();
  }
}

// ───────────────────────────── Carteira ─────────────────────────────

let menuAberto = null;

function fecharMenu() {
  menuAberto?.remove();
  menuAberto = null;
  document.removeEventListener("click", cliqueFora, true);
  document.removeEventListener("keydown", teclaEsc);
}
function cliqueFora(evento) {
  if (menuAberto && !menuAberto.contains(evento.target) && !evento.target.closest("[data-abre-menu]")) fecharMenu();
}
function teclaEsc(evento) {
  if (evento.key === "Escape") fecharMenu();
}

function abrirMenu(itens) {
  if (menuAberto) return fecharMenu();
  menuAberto = el("div", { class: "menu", role: "menu" }, itens);
  document.getElementById("conta").append(menuAberto);
  menuAberto.querySelector("button, a")?.focus();
  setTimeout(() => {
    document.addEventListener("click", cliqueFora, true);
    document.addEventListener("keydown", teclaEsc);
  });
}

async function fazerConexao(rdns) {
  fecharMenu();
  try {
    await conectar(rdns);
    avisar({ titulo: "Carteira conectada", texto: enderecoCurto(carteira.conta), tipo: "ok", duracao: 3500 });
  } catch (erro) {
    avisar({ titulo: "Não foi possível conectar", texto: mensagemDeErro(erro), tipo: "erro" });
  }
}

/** Uma carteira instalada: conecta direto. Várias (EIP-6963): a pessoa escolhe. */
function abrirConexao() {
  const disponiveis = carteirasDisponiveis();
  if (disponiveis.length === 0) {
    window.open("https://metamask.io/download/", "_blank", "noopener");
    return;
  }
  if (disponiveis.length === 1) return fazerConexao(disponiveis[0].info.rdns);
  abrirMenu([
    el("p", {}, "Escolha a carteira"),
    disponiveis.map(({ info }) =>
      el(
        "button",
        { type: "button", role: "menuitem", onclick: () => fazerConexao(info.rdns) },
        info.icon && el("img", { src: info.icon, alt: "" }),
        info.name
      )
    ),
  ]);
}

async function adicionarToken() {
  fecharMenu();
  try {
    const ok = await adicionarTokenNaCarteira({
      endereco: IMPLANTACAO.endereco,
      simbolo: estado.token?.simbolo ?? "FIEL",
      decimais: estado.token?.decimais ?? 18,
    });
    if (ok) avisar({ titulo: `${estado.token?.simbolo ?? "FIEL"} adicionado à carteira`, tipo: "ok", duracao: 3500 });
  } catch (erro) {
    avisar({ titulo: "O token não foi adicionado", texto: mensagemDeErro(erro), tipo: "erro" });
  }
}

function desenharConta() {
  const area = document.getElementById("conta");
  fecharMenu();
  area.replaceChildren();

  if (!carteira.conta) {
    const instalada = carteirasDisponiveis().length > 0;
    area.append(
      instalada
        ? el("button", { class: "botao botao--sinal", type: "button", "data-abre-menu": true, onclick: abrirConexao }, "Conectar carteira")
        : el("a", { class: "botao botao--sinal", href: "https://metamask.io/download/", target: "_blank", rel: "noopener" }, "Instalar MetaMask")
    );
    return;
  }

  const rede = naRedeCerta()
    ? el("span", { class: "rede" }, REDE.nome)
    : el(
        "button",
        {
          class: "rede rede--errada",
          type: "button",
          onclick: async () => {
            try {
              await trocarDeRede();
            } catch (erro) {
              avisar({ titulo: "A rede não foi trocada", texto: mensagemDeErro(erro), tipo: "erro" });
            }
          },
        },
        `Trocar para ${REDE.nome}`
      );

  const botaoConta = el(
    "button",
    {
      class: "botao botao--sinal",
      type: "button",
      "aria-haspopup": "menu",
      "data-abre-menu": true,
      onclick: () =>
        abrirMenu([
          el("p", {}, carteira.info?.name ?? "Carteira", el("br"), el("span", { class: "mono" }, carteira.conta)),
          el(
            "button",
            {
              type: "button",
              role: "menuitem",
              onclick: async () => {
                fecharMenu();
                const ok = await copiar(carteira.conta);
                avisar({ titulo: ok ? "Endereço copiado" : "Não foi possível copiar", duracao: 2500 });
              },
            },
            "Copiar endereço"
          ),
          el("button", { type: "button", role: "menuitem", onclick: adicionarToken }, `Mostrar ${estado.token?.simbolo ?? "FIEL"} na carteira`),
          linkExplorador("address", carteira.conta) &&
            el("a", { role: "menuitem", href: linkExplorador("address", carteira.conta), target: "_blank", rel: "noopener" }, "Ver no Etherscan"),
          el("button", { type: "button", role: "menuitem", onclick: () => desconectar() }, "Desconectar"),
        ]),
    },
    el("span", { class: "mono" }, enderecoCurto(carteira.conta)),
    ehDono() && el("span", { class: "selo-cantina" }, "cantina")
  );

  area.append(rede, botaoConta);
}

function desenharRodape() {
  const rodape = document.getElementById("rodape");
  const endereco = IMPLANTACAO?.endereco;
  const href = endereco && linkExplorador("token", endereco);
  rodape.replaceChildren(
    el(
      "p",
      {},
      endereco
        ? [
            "Contrato ",
            href
              ? el("a", { href, target: "_blank", rel: "noopener" }, el("span", { class: "mono" }, endereco))
              : el("span", { class: "mono" }, endereco),
            ` na rede ${REDE.nome}`,
          ]
        : `Rede ${REDE.nome}`
    ),
    el("p", {}, "Projeto acadêmico de Blockchain, Ciência da Computação — UESPI. Os pontos não têm valor em dinheiro.")
  );
}

// ───────────────────────────── Início ─────────────────────────────

let contaAnterior = null;
aoMudarCarteira(() => {
  desenharConta();
  if (carteira.conta !== contaAnterior) {
    contaAnterior = carteira.conta;
    rotear({ manterFoco: true });
  }
});

window.addEventListener("hashchange", () => {
  fecharMenu();
  rotear();
  window.scrollTo({ top: 0 });
});

desenharConta();
desenharRodape();
rotear({ manterFoco: true });
reconectar().catch(() => {});
// Extensões que se anunciam depois do carregamento aparecem no botão de conexão.
setTimeout(() => {
  if (!carteira.conta) desenharConta();
}, 600);
