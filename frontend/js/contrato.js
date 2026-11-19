// Acesso ao token: LEITURA por um RPC público (funciona sem carteira e sempre na rede
// certa) e ESCRITA pela carteira conectada (MetaMask), que assina as transações.
import { Contract, JsonRpcProvider, Network } from "../vendor/ethers.min.js";
import { ABI } from "./gerado/abi.js";
import { REDE, IMPLANTACAO } from "./config.js";
import { assinante } from "./carteira.js";
import { pontos, porcento } from "./formato.js";

export const leitor = new JsonRpcProvider(REDE.rpc, Network.from(REDE.chainId), { staticNetwork: true });
export const contrato = IMPLANTACAO ? new Contract(IMPLANTACAO.endereco, ABI, leitor) : null;
export const ENDERECO = IMPLANTACAO?.endereco ?? null;

// ───────────────────────────── Leitura ─────────────────────────────

/** Dados gerais do token e parâmetros do programa (uma ida ao RPC por campo, em paralelo). */
export async function lerToken() {
  const campos = [
    "name", "symbol", "decimals", "totalSupply", "cap", "paused", "owner", "tesouraria",
    "taxaTransferenciaBps", "pontosPorReal", "rendimentoAnualBps", "totalEmStake",
  ];
  const valores = await Promise.all(campos.map((c) => contrato[c]()));
  const t = Object.fromEntries(campos.map((c, i) => [c, valores[i]]));
  return {
    nome: t.name,
    simbolo: t.symbol,
    decimais: Number(t.decimals),
    supply: t.totalSupply,
    supplyMaximo: t.cap,
    pausado: t.paused,
    dono: t.owner,
    tesouraria: t.tesouraria,
    taxaBps: Number(t.taxaTransferenciaBps),
    pontosPorReal: Number(t.pontosPorReal),
    rendimentoBps: Number(t.rendimentoAnualBps),
    totalEmStake: t.totalEmStake,
  };
}

/** Tudo o que a tela "Meu cartão" e a de staking precisam saber de uma conta. */
export async function lerConta(conta) {
  const [saldo, stake, bloqueado, isento] = await Promise.all([
    contrato.balanceOf(conta),
    contrato.stakeDe(conta),
    contrato.bloqueado(conta),
    contrato.isentoDeTaxa(conta),
  ]);
  return { saldo, emStake: stake.valor, rendimento: stake.rendimento, bloqueado, isento, lidoEm: Date.now() };
}

export async function listarPremios() {
  const lista = await contrato.listarPremios();
  return lista.map((p, id) => ({ id, nome: p.nome, custo: p.custo, ativo: p.ativo }));
}

export async function simularTransferencia(de, para, valor) {
  const [recebido, taxa] = await contrato.simularTransferencia(de, para, valor);
  return { recebido, taxa };
}

export const saldoDe = (conta) => contrato.balanceOf(conta);

// ───────────────────────────── Escrita ─────────────────────────────

/** Envia uma transação assinada pela carteira e espera a confirmação. */
export async function enviar(metodo, args, { aoEnviar } = {}) {
  const comAssinatura = contrato.connect(await assinante());
  const tx = await comAssinatura[metodo](...args);
  aoEnviar?.(tx);
  const recibo = await tx.wait();
  await aguardarLeitura(tx.hash);
  const eventos = recibo.logs
    .map((log) => {
      try {
        return contrato.interface.parseLog(log);
      } catch {
        return null;
      }
    })
    .filter(Boolean);
  return { tx, recibo, eventos };
}

/**
 * A carteira e o RPC de leitura são servidores diferentes, e um pode ver o bloco novo
 * alguns segundos antes do outro. Espera o de leitura enxergar a transação para que as
 * telas recarregadas logo depois já mostrem o saldo novo.
 */
async function aguardarLeitura(hash) {
  for (let tentativa = 0; tentativa < 20; tentativa++) {
    try {
      if (await leitor.getTransactionReceipt(hash)) return;
    } catch {
      /* falha passageira do RPC: tenta de novo */
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

// ───────────────────────────── Erros ─────────────────────────────

const MENSAGENS = {
  CarteiraBloqueada: "Esta carteira está bloqueada pela cantina e não pode enviar nem receber pontos.",
  EnderecoInvalido: "Endereço de carteira inválido.",
  ValorInvalido: "Confira o valor digitado.",
  TaxaAcimaDoLimite: (a) => `A taxa não pode passar de ${porcento(a[0])}.`,
  RendimentoAcimaDoLimite: (a) => `O rendimento não pode passar de ${porcento(a[0])} ao ano.`,
  PremioInexistente: "Esse prêmio não existe.",
  PremioInativo: "Esse prêmio está fora do cardápio no momento.",
  NomeInvalido: "O nome do prêmio precisa ter de 1 a 64 caracteres.",
  LimiteDePremios: "O cardápio já tem o máximo de 50 prêmios.",
  StakeInsuficiente: (a) => `Você só tem ${pontos(a[0])} pontos em staking.`,
  SemRendimento: "Ainda não há rendimento para sacar.",
  ContaProtegida: "A carteira da cantina, a tesouraria e o próprio contrato não podem ser bloqueados.",
  OwnableUnauthorizedAccount: "Só a carteira da cantina pode fazer isso.",
  EnforcedPause: "O programa está pausado pela cantina. Tente mais tarde.",
  ExpectedPause: "O programa não está pausado.",
  ERC20InsufficientBalance: "Saldo de pontos insuficiente.",
  ERC20ExceededCap: "Isso passaria do supply máximo do token.",
  ERC20InvalidReceiver: "Endereço de destino inválido.",
  ERC20InsufficientAllowance: "Aprovação insuficiente para movimentar esses pontos.",
};

/** Traduz erros da carteira, da rede e do contrato para mensagens em português. */
export function mensagemDeErro(erro) {
  if (foiCancelado(erro)) return "Você cancelou a operação na carteira.";

  const revert = erro?.revert ?? procurarRevert(erro);
  if (revert) {
    const mensagem = MENSAGENS[revert.name];
    return typeof mensagem === "function"
      ? mensagem(revert.args)
      : mensagem ?? `O contrato recusou a operação (${revert.name}).`;
  }
  const texto = `${erro?.shortMessage ?? ""} ${erro?.message ?? ""}`;
  if (erro?.code === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test(texto)) {
    return "Saldo de ETH insuficiente para pagar o gas. Pegue ETH de teste em um faucet da Sepolia.";
  }
  if (["NETWORK_ERROR", "TIMEOUT", "SERVER_ERROR"].includes(erro?.code) || /failed to fetch/i.test(texto)) {
    return "Não foi possível falar com a rede. Verifique a conexão e tente de novo.";
  }
  if (erro?.code === "CALL_EXCEPTION") return "O contrato recusou a operação.";
  return erro?.shortMessage ?? erro?.message ?? "Algo deu errado.";
}

function foiCancelado(erro) {
  return [erro?.code, erro?.info?.error?.code, erro?.error?.code].some((c) => c === "ACTION_REJECTED" || c === 4001);
}

/** Algumas carteiras devolvem os dados do revert em lugares diferentes do objeto de erro. */
function procurarRevert(erro) {
  const vistos = new Set();
  const pilha = [erro];
  while (pilha.length) {
    const atual = pilha.pop();
    if (!atual || typeof atual !== "object" || vistos.has(atual)) continue;
    vistos.add(atual);
    for (const valor of Object.values(atual)) {
      if (typeof valor === "string" && /^0x[0-9a-f]{8}/i.test(valor)) {
        try {
          const decodificado = contrato.interface.parseError(valor);
          if (decodificado) return decodificado;
        } catch {
          /* não é um erro do contrato */
        }
      } else if (valor && typeof valor === "object") {
        pilha.push(valor);
      }
    }
  }
  return null;
}
