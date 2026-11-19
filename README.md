# Ponto Fiel (FIEL) — token de fidelidade da cantina

Token ERC-20 na Ethereum (rede de teste Sepolia) que funciona como programa de pontos da cantina do campus. A cada compra, a cantina dá **10 FIEL por real gasto** (cashback de 10%); o cliente troca os pontos por prêmios no balcão, manda pontos para colegas ou deixa rendendo no staking. Tudo fica registrado na blockchain e qualquer pessoa confere no Etherscan.

Projeto da Prova Prática 2 de Blockchain, Smart Contracts e Web3 (Criação de um novo token ERC-20), Ciência da Computação, UESPI.

## Tokenomics

| | |
|---|---|
| Nome e símbolo | Ponto Fiel (FIEL) |
| Casas decimais | 18 |
| Supply inicial | 1.000.000 FIEL, emitidos para a cantina no deploy |
| Supply máximo | 10.000.000 FIEL (fixo, `ERC20Capped`) |
| Como os pontos entram em circulação | compras na cantina (`registrarCompra`, 10 FIEL por R$ 1), bônus da cantina (`mint`) e rendimento do staking |
| Como saem | troca por prêmios (`resgatarPremio` queima os pontos) e `burn` |
| Utilidade | Café expresso 500 FIEL, Salgado + suco 800 FIEL, Almoço completo 2.500 FIEL (a cantina cadastra outros) |
| Taxa de transferência | 1% entre clientes, vai para a tesouraria da cantina (máximo 5%) |
| Staking | 12% ao ano, juros simples por segundo, pagos com pontos novos até o supply máximo (máximo 50%) |

O supply inicial fica com a cantina para campanhas e para repassar a clientes; os outros 9 milhões só passam a existir conforme os clientes compram e fazem staking, e nunca passam do teto. Como os prêmios queimam pontos, o supply em circulação sobe com as compras e desce com as trocas.

## Requisitos do enunciado

| Requisito | Onde está |
|---|---|
| Nome, símbolo, supply total | `constructor(nome, simbolo, supplyMaximo, supplyInicial)`; `name()`, `symbol()`, `totalSupply()`, `cap()` |
| Transferência e controle de saldo | `transfer`, `transferFrom`, `approve`, `balanceOf` (ERC-20 do OpenZeppelin) |
| `constructor`, `mapping`, `require`, funções públicas | `contracts/PontoFiel.sol`: mappings `bloqueado`, `isentoDeTaxa`, `_stakes`; `require` com erros customizados |
| Extra: Mint | `mint` e `registrarCompra` (só a cantina), limitados pelo supply máximo |
| Extra: Burn | `burn`, `burnFrom` e `resgatarPremio` |
| Extra: Taxa por transferência | 1% para a tesouraria em transferências entre clientes, evento `TaxaCobrada` |
| Extra: Blacklist | `definirBloqueio`: carteira bloqueada não envia, não recebe, não troca nem faz staking |
| Extra: Pause | `pause` / `unpause` (`ERC20Pausable`) |
| Extra: Staking simples | `fazerStake`, `retirarStake`, `sacarRendimento`, `stakeDe` |
| Frontend: conectar MetaMask, saldo, transferir | aba **Meu cartão** |
| Bônus | OpenZeppelin, painel (dashboard) com tokenomics ao vivo, propósito real, testes de segurança, otimização de gas |

## Estrutura

```
contracts/PontoFiel.sol        o token (ERC20 + Burnable + Capped + Pausable + Ownable)
test/PontoFiel.test.js         47 testes automatizados
scripts/
  deploy.js                    deploy + prêmios iniciais + verificação no Etherscan + configura o frontend
  verificar.js                 verificação do código no Etherscan (se precisar repetir)
  custos.js                    gas e custo real de cada transação feita com o token
  exemplo-local.js             popula a rede local com compras, transferência, troca e staking
frontend/                      site (HTML + CSS + JavaScript puro, ethers.js v6)
deployments/                   endereço, bloco, gas e custo de cada deploy
```

## Como rodar

Pré-requisitos: [Node.js](https://nodejs.org) 20 ou mais novo e a extensão [MetaMask](https://metamask.io/download/).

### 1. Instalar e testar

Dentro da pasta do projeto (não em `C:\Windows\system32`):

```bash
npm install
npm test               # 47 testes do contrato
npm run test:gas       # mesmos testes + gas de cada função e do deploy
npm run coverage       # cobertura de código dos testes
```

### 2. Testar localmente (opcional, sem gastar nada)

Em um terminal:

```bash
npm run node
```

Em outro:

```bash
npm run deploy:local
npm run exemplo        # compras, transferência, troca e staking de exemplo
npm run frontend
```

Abra http://127.0.0.1:5173/?rede=localhost. Para usar a MetaMask na rede local, importe as chaves privadas que o `npm run node` imprime: a conta #0 é a cantina e as contas #1 a #3 são os clientes Ana, Bruno e Carla. Essas chaves são públicas: use só na rede local.

### 3. Deploy na Sepolia (entregável)

1. Use uma conta da MetaMask **só para testes**, com "Mostrar redes de teste" ligado.
2. Confira o saldo de Sepolia ETH: o deploy com os três prêmios iniciais usa perto de 16 milhões de gas (≈ 0,016 ETH a 1 gwei). Com menos de 0,02 ETH, pegue mais no [faucet do Google Cloud](https://cloud.google.com/application/web3/faucet/ethereum/sepolia) ou no [PoW faucet](https://sepolia-faucet.pk910.de/).
3. Crie o `.env` a partir do modelo e preencha `PRIVATE_KEY` e, de preferência, `ETHERSCAN_API_KEY`:
   ```bash
   copy .env.example .env     # Windows
   cp .env.example .env       # Linux/macOS
   ```
4. Implante:
   ```bash
   npm run deploy:sepolia
   ```
   O script mostra o **endereço do contrato**, o **hash do deploy**, o gas e o custo, cadastra os prêmios iniciais, salva tudo em `deployments/sepolia.json`, verifica o código no Etherscan e aponta o frontend para o token.
5. Depois de fazer algumas transferências e trocas pelo site, levante o custo real de cada uma:
   ```bash
   npm run custos
   ```

Rode o deploy **uma vez só**: cada execução cria um token novo, com outro endereço.

### 4. Frontend

```bash
npm run frontend
```

Abra http://127.0.0.1:5173. Sem carteira dá para ver o painel e os prêmios; conectada, a carteira vê o saldo, transfere e troca pontos. A carteira que fez o deploy é a da cantina e enxerga a aba **Cantina** (registrar compra, emitir, prêmios, bloqueio, pausa e parâmetros). No menu da conta, "Mostrar FIEL na carteira" adiciona o token à lista de ativos da MetaMask.

## Token implantado

| | |
|---|---|
| Endereço | `0xf847a73fB60D806c8573674325Cd2D25CF691c01` |
| Rede | Ethereum Sepolia (chain ID 11155111) |
| Token no Etherscan | https://sepolia.etherscan.io/token/0xf847a73fB60D806c8573674325Cd2D25CF691c01 |
| Código verificado | https://sepolia.etherscan.io/address/0xf847a73fB60D806c8573674325Cd2D25CF691c01#code |
| Transação de deploy | `0x4d34e57b9f82aa6081e80530cc640eb06fb4d1ffc0aceea13cb2e800a4261996` (bloco 12.168.299) |
| Gas do deploy | 15.164.350 (a 1 gwei, seriam 0,0152 ETH; no momento do deploy o gas da Sepolia estava em 0,000000024 gwei) |

## Custos em gas

Medidos na rede local (Solidity 0.8.30, otimizador ligado, `npm run test:gas`). Na Sepolia os números são maiores: desde o upgrade Glamsterdam (EIP-8037), gravar estado novo custa 1.530 gas por byte, então o deploy (9.144 bytes de código) e as operações que criam um saldo ou um stake novo pagam mais. Os valores reais da Sepolia saem do `npm run deploy:sepolia` e do `npm run custos`.

| Operação | Gas (rede local) |
|---|---|
| Deploy do token | 2.230.374 |
| `transfer` entre clientes (com taxa) | ~58 mil |
| `transfer` da cantina (sem taxa) | ~44 mil |
| `transferFrom` | ~59 mil |
| `registrarCompra` | ~61 mil |
| `resgatarPremio` (burn) | ~45 mil |
| `fazerStake` | ~57–105 mil |
| `retirarStake` / `sacarRendimento` | ~47–57 mil |
| `cadastrarPremio` | ~78–95 mil |
| Consultas (`balanceOf`, `totalSupply`…) | grátis (só leitura) |

Otimizações: os structs `Stake` (1 slot) e `Premio` (2 slots) e a configuração do programa (tesouraria + taxa + pontos por real + rendimento em 1 slot) são empacotados, porque cada slot novo custa 97.920 gas na Sepolia atual; erros customizados em vez de strings; o histórico (extrato e painel) vem dos eventos, sem guardar listas no contrato.

## Segurança

- Só a cantina (`onlyOwner`) emite, pausa, bloqueia e muda parâmetros; os limites (taxa até 5%, rendimento até 50% ao ano, supply máximo) estão no contrato, então nem a cantina passa deles.
- A cantina, a tesouraria e o próprio contrato não podem ser bloqueados (evita travar o staking).
- O rendimento do staking nunca passa do supply máximo; os valores em `uint96` usam `SafeCast`.
- O frontend escreve dados da blockchain só como texto (nunca como HTML) e recusa enviar pontos para o endereço do próprio contrato.
- O `.env` com a chave privada fica fora do Git (`.gitignore`). Nunca mostre a chave nem a frase de recuperação em vídeos ou prints.
