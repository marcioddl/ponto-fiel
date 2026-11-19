/**
 * Implanta o token PontoFiel (FIEL), cadastra os prêmios iniciais e aponta o frontend para ele.
 *
 *   npm run deploy:sepolia     (= npx hardhat run scripts/deploy.js --network sepolia)
 *   npm run deploy:local       (com `npm run node` rodando em outro terminal)
 *
 * Configuração opcional no .env: NOME_TOKEN, SIMBOLO_TOKEN, SUPPLY_MAXIMO e SUPPLY_INICIAL
 * (em pontos inteiros) e, para verificar o código no Etherscan, ETHERSCAN_API_KEY.
 */
const hre = require("hardhat");
const { salvarImplantacao } = require("./lib/implantacoes");
const { verificar } = require("./verificar");

const EXPLORADORES = { sepolia: "https://sepolia.etherscan.io" };

// Cashback de 10%: 10 FIEL por R$ 1, então 500 FIEL equivalem a R$ 50 gastos na cantina.
const PREMIOS_INICIAIS = [
  ["Café expresso", 500],
  ["Salgado + suco", 800],
  ["Almoço completo", 2500],
];

function inteiro(nome, padrao) {
  const texto = process.env[nome]?.trim().replace(/[._\s]/g, "");
  if (!texto) return padrao;
  if (!/^\d+$/.test(texto)) throw new Error(`${nome} no .env precisa ser um número inteiro (ex.: 10000000).`);
  return BigInt(texto);
}

async function main() {
  const { ethers, network } = hre;
  const nome = process.env.NOME_TOKEN?.trim() || "Ponto Fiel";
  const simbolo = process.env.SIMBOLO_TOKEN?.trim() || "FIEL";
  const supplyMaximo = inteiro("SUPPLY_MAXIMO", 10_000_000n);
  const supplyInicial = inteiro("SUPPLY_INICIAL", 1_000_000n);
  const local = ["hardhat", "localhost"].includes(network.name);

  const [conta] = await ethers.getSigners();
  if (!conta) {
    throw new Error("Nenhuma conta para assinar o deploy. Preencha PRIVATE_KEY no arquivo .env.");
  }
  const { chainId } = await ethers.provider.getNetwork();
  const saldo = await ethers.provider.getBalance(conta.address);
  const fmt = (n) => Number(n).toLocaleString("pt-BR");

  console.log(`\nRede ......... ${network.name} (chainId ${chainId})`);
  console.log(`Conta ........ ${conta.address}`);
  console.log(`Saldo ........ ${ethers.formatEther(saldo)} ETH`);
  console.log(`Token ........ ${nome} (${simbolo})`);
  console.log(`Supply ....... ${fmt(supplyInicial)} iniciais, máximo ${fmt(supplyMaximo)}\n`);
  if (saldo === 0n) {
    throw new Error("Saldo zerado: pegue ETH de teste em um faucet da Sepolia (veja o README).");
  }

  const Token = await ethers.getContractFactory("PontoFiel");
  const token = await Token.deploy(nome, simbolo, supplyMaximo, supplyInicial);
  const tx = token.deploymentTransaction();
  console.log(`Transação de deploy: ${tx.hash}`);

  // Na Sepolia, esperar alguns blocos dá tempo de o Etherscan indexar o contrato antes da verificação.
  const confirmacoes = local ? 1 : 5;
  console.log(`Aguardando ${confirmacoes} confirmação(ões)...`);
  const recibo = await tx.wait(confirmacoes);
  const endereco = await token.getAddress();

  const dados = {
    rede: network.name,
    chainId: Number(chainId),
    endereco,
    bloco: recibo.blockNumber,
    tx: tx.hash,
    dono: conta.address,
    token: { nome, simbolo, supplyMaximo: supplyMaximo.toString(), supplyInicial: supplyInicial.toString() },
    gasUsado: recibo.gasUsed.toString(),
    precoGasGwei: ethers.formatUnits(recibo.gasPrice, "gwei"),
    custoEth: ethers.formatEther(recibo.fee),
    data: new Date().toISOString(),
    premios: [],
  };

  const explorador = EXPLORADORES[network.name];
  console.log("\n✔ Token implantado");
  console.log(`  Endereço ..... ${endereco}`);
  console.log(`  Bloco ........ ${dados.bloco}`);
  console.log(`  Gas usado .... ${fmt(dados.gasUsado)}`);
  console.log(`  Preço do gas . ${dados.precoGasGwei} gwei`);
  console.log(`  Custo ........ ${dados.custoEth} ETH`);
  if (explorador) {
    console.log(`  Etherscan .... ${explorador}/token/${endereco}`);
  }

  if (network.name === "hardhat") {
    console.log("\n(rede temporária: nada foi salvo — use --network localhost ou --network sepolia)");
    return;
  }
  salvarImplantacao(dados);

  console.log("\nCadastrando os prêmios iniciais...");
  for (const [premio, custo] of PREMIOS_INICIAIS) {
    try {
      const txPremio = await token.cadastrarPremio(premio, custo);
      const r = await txPremio.wait();
      dados.premios.push({ nome: premio, custo, tx: txPremio.hash, gasUsado: r.gasUsed.toString() });
      console.log(`  ✔ ${premio} — ${fmt(custo)} ${simbolo} (gas ${fmt(r.gasUsed)})`);
    } catch (erro) {
      console.log(`  ✖ ${premio}: ${erro.shortMessage ?? erro.message}`);
      console.log("    Cadastre pelo site, na aba Cantina.");
      break;
    }
  }
  salvarImplantacao(dados);
  console.log(`\nSalvo em deployments/${network.name}.json e frontend/js/gerado/`);

  if (network.name === "sepolia") {
    if (process.env.ETHERSCAN_API_KEY) {
      await verificar(dados);
    } else {
      console.log("\nSem ETHERSCAN_API_KEY: a verificação do código foi pulada (rode `npm run verificar` depois).");
    }
  }
}

main().catch((erro) => {
  console.error(`\n✖ ${erro.shortMessage ?? erro.message}`);
  process.exitCode = 1;
});
