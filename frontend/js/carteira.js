// Conexão com carteiras (MetaMask e outras) pelo padrão EIP-6963: cada extensão instalada
// se anuncia, e a pessoa escolhe qual usar — sem conflito quando há mais de uma.
import { BrowserProvider, getAddress } from "../vendor/ethers.min.js";
import { REDE } from "./config.js";

const CHAVE_SALVA = "ponto-fiel:carteira";
const anunciadas = new Map(); // rdns -> { info, provider }
const ouvintes = new Set();

export const carteira = {
  info: null, // { name, icon, rdns }
  provedor: null, // objeto EIP-1193 da extensão
  conta: null, // endereço com checksum
  chainId: null,
};

window.addEventListener("eip6963:announceProvider", (evento) => {
  anunciadas.set(evento.detail.info.rdns, evento.detail);
  avisar();
});
window.dispatchEvent(new Event("eip6963:requestProvider"));

export function aoMudarCarteira(funcao) {
  ouvintes.add(funcao);
}

function avisar() {
  for (const funcao of ouvintes) funcao(carteira);
}

/** Carteiras disponíveis; se nenhuma usar EIP-6963, cai no window.ethereum antigo. */
export function carteirasDisponiveis() {
  const lista = [...anunciadas.values()];
  if (lista.length === 0 && window.ethereum) {
    lista.push({ info: { name: "Carteira do navegador", rdns: "window.ethereum", icon: null }, provider: window.ethereum });
  }
  return lista;
}

export const naRedeCerta = () => carteira.chainId === REDE.chainId;

export async function conectar(rdns) {
  const disponiveis = carteirasDisponiveis();
  const escolhida = disponiveis.find((c) => c.info.rdns === rdns) ?? disponiveis[0];
  if (!escolhida) throw new Error("Nenhuma carteira encontrada. Instale a MetaMask.");

  const contas = await escolhida.provider.request({ method: "eth_requestAccounts" });
  await usar(escolhida, contas);
  try {
    localStorage.setItem(CHAVE_SALVA, escolhida.info.rdns);
  } catch {
    /* navegação privada: só não lembra a escolha */
  }
}

/** Ao recarregar a página, reconecta sem abrir janela se a pessoa já tinha autorizado o site. */
export async function reconectar() {
  let rdns = null;
  try {
    rdns = localStorage.getItem(CHAVE_SALVA);
  } catch {
    return;
  }
  if (!rdns) return;
  await new Promise((resolve) => setTimeout(resolve, 300)); // espera as extensões se anunciarem
  const escolhida = carteirasDisponiveis().find((c) => c.info.rdns === rdns);
  if (!escolhida) return;
  const contas = await escolhida.provider.request({ method: "eth_accounts" });
  if (contas.length > 0) await usar(escolhida, contas);
}

export function desconectar() {
  soltarEventos();
  Object.assign(carteira, { info: null, provedor: null, conta: null, chainId: null });
  try {
    localStorage.removeItem(CHAVE_SALVA);
  } catch {
    /* ignora */
  }
  avisar();
}

const aoTrocarConta = (contas) => {
  if (!contas?.length) return desconectar();
  carteira.conta = getAddress(contas[0]);
  avisar();
};
const aoTrocarRede = (chainIdHex) => {
  carteira.chainId = Number(chainIdHex);
  avisar();
};

function soltarEventos() {
  carteira.provedor?.removeListener?.("accountsChanged", aoTrocarConta);
  carteira.provedor?.removeListener?.("chainChanged", aoTrocarRede);
}

async function usar(escolhida, contas) {
  soltarEventos();
  carteira.info = escolhida.info;
  carteira.provedor = escolhida.provider;
  carteira.conta = contas[0] ? getAddress(contas[0]) : null;
  carteira.chainId = Number(await escolhida.provider.request({ method: "eth_chainId" }));
  carteira.provedor.on?.("accountsChanged", aoTrocarConta);
  carteira.provedor.on?.("chainChanged", aoTrocarRede);
  avisar();
}

/** Pede à carteira para mudar para a rede do contrato (e adiciona a rede, se ela não conhecer). */
export async function trocarDeRede() {
  const chainId = "0x" + REDE.chainId.toString(16);
  try {
    await carteira.provedor.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
  } catch (erro) {
    const desconhecida = erro?.code === 4902 || erro?.data?.originalError?.code === 4902;
    if (!desconhecida) throw erro;
    await carteira.provedor.request({ method: "wallet_addEthereumChain", params: [{ chainId, ...REDE.paraCarteira }] });
  }
  carteira.chainId = REDE.chainId;
  avisar();
}

/** Quem assina as transações: a conta conectada, já na rede certa. */
export async function assinante() {
  if (!carteira.provedor || !carteira.conta) throw new Error("Conecte a carteira primeiro.");
  if (!naRedeCerta()) await trocarDeRede();
  const provedor = new BrowserProvider(carteira.provedor, "any");
  return provedor.getSigner(carteira.conta);
}

/** Mostra o token na lista de ativos da carteira (wallet_watchAsset, EIP-747). */
export async function adicionarTokenNaCarteira({ endereco, simbolo, decimais }) {
  if (!carteira.provedor) throw new Error("Conecte a carteira primeiro.");
  if (!naRedeCerta()) await trocarDeRede();
  return carteira.provedor.request({
    method: "wallet_watchAsset",
    params: { type: "ERC20", options: { address: endereco, symbol: simbolo, decimals: decimais } },
  });
}
