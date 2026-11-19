// Guarda os dados de cada deploy e gera os arquivos que o frontend importa.
const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..", "..");
const PASTA_DEPLOYS = path.join(RAIZ, "deployments");
const PASTA_FRONT = path.join(RAIZ, "frontend", "js", "gerado");
const ARTEFATO = path.join(RAIZ, "artifacts", "contracts", "PontoFiel.sol", "PontoFiel.json");

const AVISO = "// ARQUIVO GERADO por scripts/deploy.js — não edite à mão.\n";

function lerImplantacao(rede) {
  const arquivo = path.join(PASTA_DEPLOYS, `${rede}.json`);
  if (!fs.existsSync(arquivo)) {
    throw new Error(`Nenhum deploy registrado para "${rede}". Rode antes: npx hardhat run scripts/deploy.js --network ${rede}`);
  }
  return JSON.parse(fs.readFileSync(arquivo, "utf8"));
}

/** Salva deployments/<rede>.json e atualiza frontend/js/gerado/{implantacoes,abi}.js */
function salvarImplantacao(dados) {
  fs.mkdirSync(PASTA_DEPLOYS, { recursive: true });
  fs.writeFileSync(path.join(PASTA_DEPLOYS, `${dados.rede}.json`), JSON.stringify(dados, null, 2) + "\n");
  atualizarFrontend();
}

function atualizarFrontend() {
  fs.mkdirSync(PASTA_FRONT, { recursive: true });

  const implantacoes = {};
  if (fs.existsSync(PASTA_DEPLOYS)) {
    for (const nome of fs.readdirSync(PASTA_DEPLOYS).filter((n) => n.endsWith(".json")).sort()) {
      const d = JSON.parse(fs.readFileSync(path.join(PASTA_DEPLOYS, nome), "utf8"));
      implantacoes[d.rede] = { chainId: d.chainId, endereco: d.endereco, bloco: d.bloco, tx: d.tx };
    }
  }
  fs.writeFileSync(
    path.join(PASTA_FRONT, "implantacoes.js"),
    `${AVISO}export const IMPLANTACOES = ${JSON.stringify(implantacoes, null, 2)};\n`
  );

  const { abi } = JSON.parse(fs.readFileSync(ARTEFATO, "utf8"));
  fs.writeFileSync(path.join(PASTA_FRONT, "abi.js"), `${AVISO}export const ABI = ${JSON.stringify(abi, null, 2)};\n`);
}

module.exports = { lerImplantacao, salvarImplantacao, atualizarFrontend };
