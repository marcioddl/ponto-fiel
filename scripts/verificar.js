/**
 * Publica o código-fonte do token no Etherscan ("Contract ✔ Verified"),
 * liberando as abas Read/Write Contract para qualquer pessoa.
 *
 *   npm run verificar          (usa deployments/sepolia.json)
 */
const hre = require("hardhat");
const { lerImplantacao } = require("./lib/implantacoes");

async function verificar(dados) {
  console.log("\nVerificando o código no Etherscan...");
  const { nome, simbolo, supplyMaximo, supplyInicial } = dados.token;
  try {
    await hre.run("verify:verify", {
      address: dados.endereco,
      constructorArguments: [nome, simbolo, supplyMaximo, supplyInicial],
    });
    console.log(`✔ Código verificado: https://sepolia.etherscan.io/address/${dados.endereco}#code`);
  } catch (erro) {
    if (/already (been )?verified/i.test(erro.message)) {
      console.log("✔ O contrato já estava verificado.");
    } else {
      console.log(`✖ A verificação falhou: ${erro.message}`);
      console.log("  Espere um minuto e tente de novo com `npm run verificar`.");
    }
  }
}

if (require.main === module) {
  verificar(lerImplantacao(hre.network.name)).catch((erro) => {
    console.error(erro.message);
    process.exitCode = 1;
  });
}

module.exports = { verificar };
