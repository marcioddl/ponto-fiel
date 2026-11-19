/**
 * Popula a rede LOCAL com uma movimentação de exemplo, para ver o painel cheio:
 * compras de três clientes, uma transferência com taxa, um resgate e um stake que já rendeu 30 dias.
 *
 *   npm run node            (terminal 1)
 *   npm run deploy:local    (terminal 2)
 *   npm run exemplo         (terminal 2)
 *
 * Contas do `npm run node`: #0 = cantina, #1 = Ana, #2 = Bruno, #3 = Carla.
 */
const hre = require("hardhat");
const { lerImplantacao } = require("./lib/implantacoes");

async function main() {
  const { ethers, network } = hre;
  if (network.name !== "localhost") throw new Error("Este script é só para a rede local (--network localhost).");

  const { endereco } = lerImplantacao("localhost");
  const [cantina, ana, bruno, carla] = await ethers.getSigners();
  const token = await ethers.getContractAt("PontoFiel", endereco, cantina);
  const FIEL = (n) => ethers.parseUnits(String(n), 18);
  const passo = async (texto, promessa) => {
    await (await promessa).wait();
    console.log(`  ✔ ${texto}`);
  };

  console.log(`\nToken em ${endereco}\n`);
  await passo("Ana comprou R$ 320,00 (3.200 FIEL)", token.registrarCompra(ana.address, 32_000));
  await passo("Bruno comprou R$ 85,50 (855 FIEL)", token.registrarCompra(bruno.address, 8_550));
  await passo("Carla comprou R$ 42,00 (420 FIEL)", token.registrarCompra(carla.address, 4_200));
  await passo("Ana mandou 200 FIEL para a Carla (2 FIEL de taxa)", token.connect(ana).transfer(carla.address, FIEL(200)));
  await passo("Bruno trocou 500 FIEL por um café", token.connect(bruno).resgatarPremio(0));
  await passo("Ana colocou 2.000 FIEL em staking", token.connect(ana).fazerStake(FIEL(2000)));

  await network.provider.send("evm_increaseTime", [30 * 24 * 60 * 60]);
  await network.provider.send("evm_mine");
  const [, rendimento] = await token.stakeDe(ana.address);
  console.log(`  ✔ 30 dias depois: a Ana já tem ${ethers.formatUnits(rendimento, 18).slice(0, 6)} FIEL de rendimento`);

  console.log("\nPronto. Rode `npm run frontend` e abra http://127.0.0.1:5173/?rede=localhost");
}

main().catch((erro) => {
  console.error(`\n✖ ${erro.shortMessage ?? erro.message}`);
  process.exitCode = 1;
});
