/**
 * Levanta o gas e o custo real de todas as transações feitas com o token: o deploy e
 * cada transferência, compra, resgate, stake… Serve de evidência para o relatório.
 *
 *   npm run custos             (Sepolia; usa deployments/sepolia.json)
 *
 * Salva tudo em deployments/custos-sepolia.json.
 */
const fs = require("fs");
const path = require("path");
const hre = require("hardhat");
const { lerImplantacao } = require("./lib/implantacoes");

const BLOCOS_POR_CONSULTA = 5_000; // RPCs públicos limitam o intervalo de getLogs
// Alguns nós do RPC público já apagaram logs e recibos antigos ("pruned history unavailable"
// ou recibo vazio). Nesses casos a consulta é repetida nestes RPCs, que guardam o histórico.
const RPCS_HISTORICO = { sepolia: ["https://sepolia.gateway.tenderly.co"] };

async function main() {
  const { ethers, network } = hre;
  const dados = lerImplantacao(network.name);
  const token = await ethers.getContractAt("PontoFiel", dados.endereco);
  const provedor = ethers.provider;
  const { chainId } = await provedor.getNetwork();
  const provedores = [
    provedor,
    ...(RPCS_HISTORICO[network.name] ?? []).map(
      (url) => new ethers.JsonRpcProvider(url, Number(chainId), { staticNetwork: true })
    ),
  ];
  const doHistorico = async (consulta) => {
    let ultimoErro = new Error("Nenhum RPC devolveu o histórico do token.");
    for (const p of provedores) {
      try {
        const resultado = await consulta(p);
        if (resultado != null) return resultado;
      } catch (erro) {
        ultimoErro = erro;
      }
    }
    throw ultimoErro;
  };
  const ultimo = await provedor.getBlockNumber();
  const fmt = (n) => Number(n).toLocaleString("pt-BR");

  console.log(`\nToken ${dados.token.simbolo} em ${dados.endereco} (${network.name})`);
  console.log(`Procurando transações do bloco ${fmt(dados.bloco)} ao ${fmt(ultimo)}...`);

  const hashes = new Set();
  for (let de = dados.bloco; de <= ultimo; de += BLOCOS_POR_CONSULTA) {
    const ate = Math.min(de + BLOCOS_POR_CONSULTA - 1, ultimo);
    const logs = await doHistorico((p) => p.getLogs({ address: dados.endereco, fromBlock: de, toBlock: ate }));
    for (const log of logs) hashes.add(log.transactionHash);
  }
  hashes.delete(dados.tx);

  const linhas = [
    {
      funcao: "deploy (constructor)",
      gas: BigInt(dados.gasUsado),
      precoGwei: dados.precoGasGwei,
      custoEth: dados.custoEth,
      bloco: dados.bloco,
      tx: dados.tx,
    },
  ];
  for (const hash of hashes) {
    const [tx, recibo] = await Promise.all([
      doHistorico((p) => p.getTransaction(hash)),
      doHistorico((p) => p.getTransactionReceipt(hash)),
    ]);
    if (tx.to?.toLowerCase() !== dados.endereco.toLowerCase()) continue;
    const chamada = token.interface.parseTransaction({ data: tx.data, value: tx.value });
    linhas.push({
      funcao: chamada?.name ?? tx.data.slice(0, 10),
      gas: recibo.gasUsed,
      precoGwei: ethers.formatUnits(recibo.gasPrice, "gwei"),
      custoEth: ethers.formatEther(recibo.fee),
      bloco: recibo.blockNumber,
      tx: hash,
    });
  }
  linhas.sort((a, b) => a.bloco - b.bloco);

  console.log("\nTransação por transação:");
  for (const l of linhas) {
    console.log(
      `  ${l.funcao.padEnd(24)} gas ${fmt(l.gas).padStart(11)}   ${l.custoEth.padEnd(22)} ETH   bloco ${l.bloco}   ${l.tx}`
    );
  }

  const porFuncao = new Map();
  for (const l of linhas) {
    const g = porFuncao.get(l.funcao) ?? { vezes: 0, min: l.gas, max: l.gas, soma: 0n };
    g.vezes++;
    g.soma += l.gas;
    if (l.gas < g.min) g.min = l.gas;
    if (l.gas > g.max) g.max = l.gas;
    porFuncao.set(l.funcao, g);
  }
  console.log("\nResumo por função (gas usado):");
  console.log(`  ${"Função".padEnd(24)} ${"Vezes".padStart(5)} ${"Mínimo".padStart(12)} ${"Máximo".padStart(12)} ${"Média".padStart(12)}`);
  for (const [funcao, g] of porFuncao) {
    console.log(
      `  ${funcao.padEnd(24)} ${String(g.vezes).padStart(5)} ${fmt(g.min).padStart(12)} ${fmt(g.max).padStart(12)} ${fmt(g.soma / BigInt(g.vezes)).padStart(12)}`
    );
  }

  const arquivo = path.join(__dirname, "..", "deployments", `custos-${network.name}.json`);
  fs.writeFileSync(
    arquivo,
    JSON.stringify(linhas.map((l) => ({ ...l, gas: l.gas.toString() })), null, 2) + "\n"
  );
  console.log(`\nSalvo em deployments/custos-${network.name}.json`);
}

main().catch((erro) => {
  console.error(`\n✖ ${erro.shortMessage ?? erro.message}`);
  process.exitCode = 1;
});
