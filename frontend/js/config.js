// Redes suportadas e escolha da rede ativa.
import { IMPLANTACOES } from "./gerado/implantacoes.js";

export const REDES = {
  sepolia: {
    chave: "sepolia",
    chainId: 11155111,
    nome: "Sepolia",
    // RPC público usado só para LEITURA (consultas não precisam de carteira).
    // Se ele sair do ar, troque por outro (ex.: https://sepolia.drpc.org) ou pelo seu da Alchemy/Infura.
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    // RPCs do HISTÓRICO (eventos antigos e horário dos blocos), tentados em ordem. Alguns nós
    // do RPC acima já apagam logs com mais de alguns dias ("pruned history unavailable").
    rpcsHistorico: ["https://sepolia.gateway.tenderly.co", "https://ethereum-sepolia-rpc.publicnode.com"],
    explorador: "https://sepolia.etherscan.io",
    paraCarteira: {
      chainName: "Sepolia",
      nativeCurrency: { name: "Sepolia Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: ["https://ethereum-sepolia-rpc.publicnode.com"],
      blockExplorerUrls: ["https://sepolia.etherscan.io"],
    },
  },
  localhost: {
    chave: "localhost",
    chainId: 31337,
    nome: "Hardhat local",
    rpc: "http://127.0.0.1:8545",
    explorador: null,
    paraCarteira: {
      chainName: "Hardhat local",
      nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
      rpcUrls: ["http://127.0.0.1:8545"],
    },
  },
};

/** ?rede=localhost ou ?rede=sepolia na URL; sem parâmetro, usa a Sepolia se já houver deploy lá. */
function escolherRede() {
  const pedida = new URLSearchParams(location.search).get("rede");
  if (pedida && REDES[pedida]) return REDES[pedida];
  return IMPLANTACOES.sepolia ? REDES.sepolia : REDES.localhost;
}

export const REDE = escolherRede();
export const IMPLANTACAO = IMPLANTACOES[REDE.chave] ?? null;

export function linkExplorador(tipo, valor) {
  return REDE.explorador ? `${REDE.explorador}/${tipo}/${valor}` : null;
}
