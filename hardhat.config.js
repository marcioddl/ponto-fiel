require("@nomicfoundation/hardhat-toolbox");
require("dotenv").config({ quiet: true });

const { SEPOLIA_RPC_URL, PRIVATE_KEY, ETHERSCAN_API_KEY, REPORT_GAS } = process.env;

// Aceita a chave privada com ou sem o prefixo 0x (a MetaMask exporta sem).
const contas = PRIVATE_KEY
  ? [PRIVATE_KEY.startsWith("0x") ? PRIVATE_KEY : `0x${PRIVATE_KEY}`]
  : [];

/** @type {import("hardhat/config").HardhatUserConfig} */
module.exports = {
  solidity: {
    version: "0.8.30",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      // O OpenZeppelin 5.6 usa a instrução MCOPY (Cancun). A Sepolia já suporta.
      evmVersion: "cancun",
    },
  },

  networks: {
    // `npx hardhat node` sobe esta rede local em http://127.0.0.1:8545
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    sepolia: {
      url: SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
      chainId: 11155111,
      accounts: contas,
    },
  },

  // Verificação do código-fonte no Etherscan (API V2: uma chave serve para todas as redes)
  etherscan: {
    apiKey: ETHERSCAN_API_KEY || "",
  },
  sourcify: {
    enabled: false,
  },

  // `npm run test:gas` mostra o custo em gas de cada função e do deploy
  gasReporter: {
    enabled: REPORT_GAS === "true",
    reportPureAndViewMethods: false,
    showMethodSig: false,
    excludeContracts: [],
  },

  mocha: {
    timeout: 60000,
  },
};
