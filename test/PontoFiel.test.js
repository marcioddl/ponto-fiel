const { expect } = require("chai");
const { ethers } = require("hardhat");
const { loadFixture, time } = require("@nomicfoundation/hardhat-network-helpers");

const FIEL = (n) => ethers.parseUnits(String(n), 18);
const UM_ANO = 365 * 24 * 60 * 60;

const NOME = "Ponto Fiel";
const SIMBOLO = "FIEL";
const SUPPLY_MAXIMO = 10_000_000n;
const SUPPLY_INICIAL = 1_000_000n;

// ───────────────────────────── Fixtures ─────────────────────────────

async function implantar() {
  const [cantina, ana, bruno, carla, estranho] = await ethers.getSigners();
  const Token = await ethers.getContractFactory("PontoFiel");
  const token = await Token.deploy(NOME, SIMBOLO, SUPPLY_MAXIMO, SUPPLY_INICIAL);
  return { token, cantina, ana, bruno, carla, estranho };
}

/** Ana e Bruno compraram na cantina e há três prêmios cadastrados. */
async function comClientes() {
  const ctx = await implantar();
  const { token, ana, bruno } = ctx;
  await token.registrarCompra(ana.address, 25_000); // R$ 250,00 → 2.500 FIEL
  await token.registrarCompra(bruno.address, 10_000); // R$ 100,00 → 1.000 FIEL
  await token.cadastrarPremio("Café expresso", 500);
  await token.cadastrarPremio("Salgado + suco", 800);
  await token.cadastrarPremio("Almoço completo", 2_500);
  return ctx;
}

// ───────────────────────────── Testes ─────────────────────────────

describe("PontoFiel", function () {
  describe("Deploy (constructor)", function () {
    it("define nome, símbolo, casas decimais e supply", async function () {
      const { token, cantina } = await loadFixture(implantar);
      expect(await token.name()).to.equal(NOME);
      expect(await token.symbol()).to.equal(SIMBOLO);
      expect(await token.decimals()).to.equal(18);
      expect(await token.totalSupply()).to.equal(FIEL(SUPPLY_INICIAL));
      expect(await token.cap()).to.equal(FIEL(SUPPLY_MAXIMO));
      expect(await token.balanceOf(cantina.address)).to.equal(FIEL(SUPPLY_INICIAL));
    });

    it("a carteira que implanta vira dona, tesouraria e isenta de taxa", async function () {
      const { token, cantina } = await loadFixture(implantar);
      expect(await token.owner()).to.equal(cantina.address);
      expect(await token.tesouraria()).to.equal(cantina.address);
      expect(await token.isentoDeTaxa(cantina.address)).to.equal(true);
    });

    it("começa com taxa de 1%, 10 pontos por real e rendimento de 12% a.a.", async function () {
      const { token } = await loadFixture(implantar);
      expect(await token.taxaTransferenciaBps()).to.equal(100);
      expect(await token.pontosPorReal()).to.equal(10);
      expect(await token.rendimentoAnualBps()).to.equal(1200);
      expect(await token.paused()).to.equal(false);
    });

    it("emite Transfer do endereço zero para a cantina", async function () {
      const { token, cantina } = await loadFixture(implantar);
      await expect(token.deploymentTransaction())
        .to.emit(token, "Transfer")
        .withArgs(ethers.ZeroAddress, cantina.address, FIEL(SUPPLY_INICIAL));
    });

    it("recusa supply inicial maior que o máximo ou máximo que não cabe em uint96", async function () {
      const Token = await ethers.getContractFactory("PontoFiel");
      await expect(Token.deploy(NOME, SIMBOLO, 100, 101)).to.be.revertedWithCustomError(Token, "ValorInvalido");
      await expect(Token.deploy(NOME, SIMBOLO, 100_000_000_000n, 0)).to.be.revertedWithCustomError(
        Token,
        "ValorInvalido"
      );
      await expect(Token.deploy(NOME, SIMBOLO, 0, 0)).to.be.revertedWithCustomError(Token, "ERC20InvalidCap");
    });
  });

  describe("Transferências (transfer, approve, transferFrom)", function () {
    it("a cantina transfere sem taxa", async function () {
      const { token, cantina, ana } = await loadFixture(implantar);
      await expect(token.transfer(ana.address, FIEL(100))).to.changeTokenBalances(
        token,
        [cantina, ana],
        [FIEL(-100), FIEL(100)]
      );
    });

    it("entre clientes cobra 1% para a tesouraria e emite TaxaCobrada", async function () {
      const { token, cantina, ana, bruno } = await loadFixture(comClientes);
      const tx = token.connect(ana).transfer(bruno.address, FIEL(1000));
      await expect(tx).to.changeTokenBalances(token, [ana, bruno, cantina], [FIEL(-1000), FIEL(990), FIEL(10)]);
      await expect(tx).to.emit(token, "TaxaCobrada").withArgs(ana.address, bruno.address, FIEL(10));
      await expect(tx).to.emit(token, "Transfer").withArgs(ana.address, cantina.address, FIEL(10));
      await expect(tx).to.emit(token, "Transfer").withArgs(ana.address, bruno.address, FIEL(990));
    });

    it("a taxa não muda o supply total", async function () {
      const { token, ana, bruno } = await loadFixture(comClientes);
      const antes = await token.totalSupply();
      await token.connect(ana).transfer(bruno.address, FIEL(1000));
      expect(await token.totalSupply()).to.equal(antes);
    });

    it("simularTransferencia mostra o que chega e a taxa", async function () {
      const { token, cantina, ana, bruno } = await loadFixture(comClientes);
      expect(await token.simularTransferencia(ana.address, bruno.address, FIEL(200))).to.deep.equal([
        FIEL(198),
        FIEL(2),
      ]);
      expect(await token.simularTransferencia(cantina.address, bruno.address, FIEL(200))).to.deep.equal([
        FIEL(200),
        0n,
      ]);
    });

    it("transferFrom com aprovação também cobra a taxa", async function () {
      const { token, cantina, ana, bruno, carla } = await loadFixture(comClientes);
      await token.connect(ana).approve(carla.address, FIEL(500));
      expect(await token.allowance(ana.address, carla.address)).to.equal(FIEL(500));
      await expect(token.connect(carla).transferFrom(ana.address, bruno.address, FIEL(500))).to.changeTokenBalances(
        token,
        [ana, bruno, cantina],
        [FIEL(-500), FIEL(495), FIEL(5)]
      );
      expect(await token.allowance(ana.address, carla.address)).to.equal(0);
    });

    it("recusa transferência sem saldo ou sem aprovação", async function () {
      const { token, ana, bruno, carla } = await loadFixture(comClientes);
      await expect(token.connect(carla).transfer(ana.address, 1)).to.be.revertedWithCustomError(
        token,
        "ERC20InsufficientBalance"
      );
      await expect(token.connect(carla).transferFrom(ana.address, bruno.address, 1)).to.be.revertedWithCustomError(
        token,
        "ERC20InsufficientAllowance"
      );
    });

    it("conta isenta (parceiro) envia sem taxa; a isenção pode ser retirada", async function () {
      const { token, ana, bruno } = await loadFixture(comClientes);
      await expect(token.definirIsencao(ana.address, true))
        .to.emit(token, "IsencaoAlterada")
        .withArgs(ana.address, true);
      await expect(token.connect(ana).transfer(bruno.address, FIEL(100))).to.changeTokenBalances(
        token,
        [ana, bruno],
        [FIEL(-100), FIEL(100)]
      );
      await token.definirIsencao(ana.address, false);
      await expect(token.connect(ana).transfer(bruno.address, FIEL(100))).to.changeTokenBalance(
        token,
        bruno,
        FIEL(99)
      );
    });

    it("com taxa zero, nada é cobrado", async function () {
      const { token, ana, bruno } = await loadFixture(comClientes);
      await token.definirTaxaTransferencia(0);
      const tx = token.connect(ana).transfer(bruno.address, FIEL(100));
      await expect(tx).to.changeTokenBalance(token, bruno, FIEL(100));
      await expect(tx).not.to.emit(token, "TaxaCobrada");
    });
  });

  describe("Mint", function () {
    it("registrarCompra dá 10 pontos por real (R$ 12,50 → 125 FIEL)", async function () {
      const { token, ana } = await loadFixture(implantar);
      await expect(token.registrarCompra(ana.address, 1250))
        .to.emit(token, "CompraRegistrada")
        .withArgs(ana.address, 1250, FIEL(125));
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(125));
    });

    it("respeita a nova proporção de pontos por real", async function () {
      const { token, ana } = await loadFixture(implantar);
      await expect(token.definirPontosPorReal(20))
        .to.emit(token, "ParametroAlterado")
        .withArgs("pontosPorReal", 20);
      await token.registrarCompra(ana.address, 1000);
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(200));
    });

    it("mint livre aumenta saldo e supply", async function () {
      const { token, ana } = await loadFixture(implantar);
      await token.mint(ana.address, FIEL(42));
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(42));
      expect(await token.totalSupply()).to.equal(FIEL(SUPPLY_INICIAL + 42n));
    });

    it("não passa do supply máximo", async function () {
      const { token, ana } = await loadFixture(implantar);
      const restante = FIEL(SUPPLY_MAXIMO - SUPPLY_INICIAL);
      await token.mint(ana.address, restante);
      expect(await token.totalSupply()).to.equal(await token.cap());
      await expect(token.mint(ana.address, 1)).to.be.revertedWithCustomError(token, "ERC20ExceededCap");
      await expect(token.registrarCompra(ana.address, 1)).to.be.revertedWithCustomError(token, "ERC20ExceededCap");
    });

    it("só a cantina emite pontos", async function () {
      const { token, ana } = await loadFixture(implantar);
      await expect(token.connect(ana).mint(ana.address, 1))
        .to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount")
        .withArgs(ana.address);
      await expect(token.connect(ana).registrarCompra(ana.address, 100)).to.be.revertedWithCustomError(
        token,
        "OwnableUnauthorizedAccount"
      );
    });

    it("valida endereço, valor e proporção", async function () {
      const { token, ana } = await loadFixture(implantar);
      await expect(token.mint(ethers.ZeroAddress, 1)).to.be.revertedWithCustomError(token, "EnderecoInvalido");
      await expect(token.mint(ana.address, 0)).to.be.revertedWithCustomError(token, "ValorInvalido");
      await expect(token.registrarCompra(ethers.ZeroAddress, 1)).to.be.revertedWithCustomError(
        token,
        "EnderecoInvalido"
      );
      await expect(token.registrarCompra(ana.address, 0)).to.be.revertedWithCustomError(token, "ValorInvalido");
      await expect(token.definirPontosPorReal(0)).to.be.revertedWithCustomError(token, "ValorInvalido");
      await expect(token.definirPontosPorReal(1001)).to.be.revertedWithCustomError(token, "ValorInvalido");
    });
  });

  describe("Burn e prêmios", function () {
    it("cadastra prêmios e lista todos", async function () {
      const { token } = await loadFixture(comClientes);
      expect(await token.totalPremios()).to.equal(3);
      const premios = await token.listarPremios();
      expect(premios.map((p) => [p.nome, p.custo, p.ativo])).to.deep.equal([
        ["Café expresso", FIEL(500), true],
        ["Salgado + suco", FIEL(800), true],
        ["Almoço completo", FIEL(2500), true],
      ]);
    });

    it("emite PremioCadastrado com o id", async function () {
      const { token } = await loadFixture(comClientes);
      await expect(token.cadastrarPremio("Pão de queijo", 300))
        .to.emit(token, "PremioCadastrado")
        .withArgs(3, "Pão de queijo", FIEL(300));
    });

    it("resgatar um prêmio queima os pontos e emite PremioResgatado", async function () {
      const { token, ana } = await loadFixture(comClientes);
      const supply = await token.totalSupply();
      const tx = token.connect(ana).resgatarPremio(0);
      await expect(tx).to.emit(token, "PremioResgatado").withArgs(ana.address, 0, FIEL(500));
      await expect(tx).to.emit(token, "Transfer").withArgs(ana.address, ethers.ZeroAddress, FIEL(500));
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(2000));
      expect(await token.totalSupply()).to.equal(supply - FIEL(500));
    });

    it("não resgata sem pontos, prêmio inexistente ou desativado", async function () {
      const { token, bruno } = await loadFixture(comClientes);
      await expect(token.connect(bruno).resgatarPremio(2)).to.be.revertedWithCustomError(
        token,
        "ERC20InsufficientBalance"
      );
      await expect(token.connect(bruno).resgatarPremio(9))
        .to.be.revertedWithCustomError(token, "PremioInexistente")
        .withArgs(9);
      await expect(token.definirPremioAtivo(0, false)).to.emit(token, "PremioAlterado").withArgs(0, false);
      await expect(token.connect(bruno).resgatarPremio(0))
        .to.be.revertedWithCustomError(token, "PremioInativo")
        .withArgs(0);
      await token.definirPremioAtivo(0, true);
      await expect(token.connect(bruno).resgatarPremio(0)).to.emit(token, "PremioResgatado");
    });

    it("burn e burnFrom (ERC20Burnable) queimam sem taxa", async function () {
      const { token, ana, carla } = await loadFixture(comClientes);
      await token.connect(ana).burn(FIEL(100));
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(2400));
      await token.connect(ana).approve(carla.address, FIEL(50));
      await token.connect(carla).burnFrom(ana.address, FIEL(50));
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(2350));
    });

    it("valida o cadastro de prêmios", async function () {
      const { token, ana } = await loadFixture(implantar);
      await expect(token.cadastrarPremio("", 10)).to.be.revertedWithCustomError(token, "NomeInvalido");
      await expect(token.cadastrarPremio("x".repeat(65), 10)).to.be.revertedWithCustomError(token, "NomeInvalido");
      await expect(token.cadastrarPremio("Café", 0)).to.be.revertedWithCustomError(token, "ValorInvalido");
      await expect(token.cadastrarPremio("Café", SUPPLY_MAXIMO + 1n)).to.be.revertedWithCustomError(
        token,
        "ValorInvalido"
      );
      await expect(token.definirPremioAtivo(0, false)).to.be.revertedWithCustomError(token, "PremioInexistente");
      await expect(token.connect(ana).cadastrarPremio("Café", 10)).to.be.revertedWithCustomError(
        token,
        "OwnableUnauthorizedAccount"
      );
    });

    it("aceita no máximo 50 prêmios", async function () {
      const { token } = await loadFixture(implantar);
      for (let i = 0; i < 50; i++) await token.cadastrarPremio(`Prêmio ${i}`, 1);
      await expect(token.cadastrarPremio("Mais um", 1)).to.be.revertedWithCustomError(token, "LimiteDePremios");
    });
  });

  describe("Pausa", function () {
    it("pausado, nada se move: transferência, compra, resgate e staking", async function () {
      const { token, cantina, ana, bruno } = await loadFixture(comClientes);
      await expect(token.pause()).to.emit(token, "Paused").withArgs(cantina.address);
      expect(await token.paused()).to.equal(true);
      const erro = "EnforcedPause";
      await expect(token.connect(ana).transfer(bruno.address, 1)).to.be.revertedWithCustomError(token, erro);
      await expect(token.transfer(bruno.address, 1)).to.be.revertedWithCustomError(token, erro);
      await expect(token.registrarCompra(ana.address, 100)).to.be.revertedWithCustomError(token, erro);
      await expect(token.connect(ana).resgatarPremio(0)).to.be.revertedWithCustomError(token, erro);
      await expect(token.connect(ana).fazerStake(FIEL(1))).to.be.revertedWithCustomError(token, erro);
      await expect(token.connect(ana).burn(1)).to.be.revertedWithCustomError(token, erro);
    });

    it("leituras e aprovações continuam funcionando, e unpause libera tudo", async function () {
      const { token, cantina, ana, bruno } = await loadFixture(comClientes);
      await token.pause();
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(2500));
      await token.connect(ana).approve(bruno.address, 10);
      await expect(token.unpause()).to.emit(token, "Unpaused").withArgs(cantina.address);
      await expect(token.connect(ana).transfer(bruno.address, FIEL(100))).to.changeTokenBalance(
        token,
        bruno,
        FIEL(99)
      );
    });

    it("só a cantina pausa e despausa", async function () {
      const { token, ana } = await loadFixture(implantar);
      await expect(token.connect(ana).pause()).to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount");
      await token.pause();
      await expect(token.connect(ana).unpause()).to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount");
      await expect(token.pause()).to.be.revertedWithCustomError(token, "EnforcedPause");
    });
  });

  describe("Blacklist", function () {
    it("carteira bloqueada não envia, não recebe, não resgata e não ganha pontos", async function () {
      const { token, ana, bruno } = await loadFixture(comClientes);
      await expect(token.definirBloqueio(ana.address, true))
        .to.emit(token, "BloqueioAlterado")
        .withArgs(ana.address, true);
      expect(await token.bloqueado(ana.address)).to.equal(true);

      for (const enviar of [
        () => token.connect(ana).transfer(bruno.address, 1),
        () => token.connect(bruno).transfer(ana.address, 1),
        () => token.connect(ana).resgatarPremio(0),
        () => token.connect(ana).fazerStake(FIEL(1)),
        () => token.registrarCompra(ana.address, 100),
      ]) {
        await expect(enviar()).to.be.revertedWithCustomError(token, "CarteiraBloqueada").withArgs(ana.address);
      }
    });

    it("bloqueio também impede transferFrom feito por terceiros", async function () {
      const { token, ana, bruno, carla } = await loadFixture(comClientes);
      await token.connect(ana).approve(carla.address, FIEL(10));
      await token.definirBloqueio(ana.address, true);
      await expect(token.connect(carla).transferFrom(ana.address, bruno.address, FIEL(10)))
        .to.be.revertedWithCustomError(token, "CarteiraBloqueada")
        .withArgs(ana.address);
    });

    it("desbloquear devolve o acesso", async function () {
      const { token, ana, bruno } = await loadFixture(comClientes);
      await token.definirBloqueio(ana.address, true);
      await token.definirBloqueio(ana.address, false);
      await expect(token.connect(ana).transfer(bruno.address, FIEL(10))).to.changeTokenBalance(
        token,
        bruno,
        FIEL(9.9)
      );
    });

    it("não bloqueia a cantina, a tesouraria, o contrato ou o endereço zero", async function () {
      const { token, cantina, ana, bruno } = await loadFixture(implantar);
      await expect(token.definirBloqueio(cantina.address, true))
        .to.be.revertedWithCustomError(token, "ContaProtegida")
        .withArgs(cantina.address);
      await expect(token.definirBloqueio(await token.getAddress(), true)).to.be.revertedWithCustomError(
        token,
        "ContaProtegida"
      );
      await expect(token.definirBloqueio(ethers.ZeroAddress, true)).to.be.revertedWithCustomError(
        token,
        "EnderecoInvalido"
      );
      await token.definirTesouraria(bruno.address);
      await expect(token.definirBloqueio(bruno.address, true)).to.be.revertedWithCustomError(token, "ContaProtegida");
      await expect(token.connect(ana).definirBloqueio(bruno.address, true)).to.be.revertedWithCustomError(
        token,
        "OwnableUnauthorizedAccount"
      );
    });
  });

  describe("Taxa e tesouraria", function () {
    it("a taxa pode mudar até 5%, nunca acima", async function () {
      const { token, cantina, ana, bruno } = await loadFixture(comClientes);
      await expect(token.definirTaxaTransferencia(500))
        .to.emit(token, "ParametroAlterado")
        .withArgs("taxaTransferenciaBps", 500);
      await expect(token.connect(ana).transfer(bruno.address, FIEL(100))).to.changeTokenBalances(
        token,
        [bruno, cantina],
        [FIEL(95), FIEL(5)]
      );
      await expect(token.definirTaxaTransferencia(501))
        .to.be.revertedWithCustomError(token, "TaxaAcimaDoLimite")
        .withArgs(500);
    });

    it("trocar a tesouraria redireciona as taxas e a torna isenta", async function () {
      const { token, ana, bruno, carla } = await loadFixture(comClientes);
      await expect(token.definirTesouraria(carla.address))
        .to.emit(token, "TesourariaAlterada")
        .withArgs(carla.address);
      expect(await token.isentoDeTaxa(carla.address)).to.equal(true);
      await expect(token.connect(ana).transfer(bruno.address, FIEL(100))).to.changeTokenBalance(
        token,
        carla,
        FIEL(1)
      );
    });

    it("recusa tesouraria inválida ou bloqueada", async function () {
      const { token, ana } = await loadFixture(implantar);
      await expect(token.definirTesouraria(ethers.ZeroAddress)).to.be.revertedWithCustomError(
        token,
        "EnderecoInvalido"
      );
      await expect(token.definirTesouraria(await token.getAddress())).to.be.revertedWithCustomError(
        token,
        "EnderecoInvalido"
      );
      await token.definirBloqueio(ana.address, true);
      await expect(token.definirTesouraria(ana.address)).to.be.revertedWithCustomError(token, "CarteiraBloqueada");
      await expect(token.definirIsencao(ethers.ZeroAddress, true)).to.be.revertedWithCustomError(
        token,
        "EnderecoInvalido"
      );
    });

    it("só a cantina muda taxa, isenção e tesouraria", async function () {
      const { token, ana } = await loadFixture(implantar);
      const erro = "OwnableUnauthorizedAccount";
      await expect(token.connect(ana).definirTaxaTransferencia(0)).to.be.revertedWithCustomError(token, erro);
      await expect(token.connect(ana).definirIsencao(ana.address, true)).to.be.revertedWithCustomError(token, erro);
      await expect(token.connect(ana).definirTesouraria(ana.address)).to.be.revertedWithCustomError(token, erro);
      await expect(token.connect(ana).definirPontosPorReal(5)).to.be.revertedWithCustomError(token, erro);
      await expect(token.connect(ana).definirRendimentoAnual(5)).to.be.revertedWithCustomError(token, erro);
    });
  });

  describe("Staking simples", function () {
    it("fazer stake trava os pontos no contrato, sem taxa", async function () {
      const { token, ana } = await loadFixture(comClientes);
      const contrato = await token.getAddress();
      const tx = token.connect(ana).fazerStake(FIEL(1000));
      await expect(tx).to.emit(token, "StakeFeito").withArgs(ana.address, FIEL(1000));
      await expect(tx).to.changeTokenBalances(token, [ana, contrato], [FIEL(-1000), FIEL(1000)]);
      await expect(tx).not.to.emit(token, "TaxaCobrada");
      expect(await token.totalEmStake()).to.equal(FIEL(1000));
      expect((await token.stakeDe(ana.address)).valor).to.equal(FIEL(1000));
    });

    it("rende 12% ao ano (juros simples, proporcional ao tempo)", async function () {
      const { token, ana } = await loadFixture(comClientes);
      await token.connect(ana).fazerStake(FIEL(1000));
      await time.increase(UM_ANO / 2);
      const [, rendimento] = await token.stakeDe(ana.address);
      expect(rendimento).to.be.closeTo(FIEL(60), FIEL(0.001));
    });

    it("sacarRendimento emite pontos novos e zera o acumulado", async function () {
      const { token, ana } = await loadFixture(comClientes);
      await token.connect(ana).fazerStake(FIEL(1000));
      await time.increase(UM_ANO - 1);
      const supply = await token.totalSupply();
      await expect(token.connect(ana).sacarRendimento())
        .to.emit(token, "RendimentoSacado")
        .withArgs(ana.address, FIEL(120));
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(1500 + 120));
      expect(await token.totalSupply()).to.equal(supply + FIEL(120));
      expect((await token.stakeDe(ana.address)).rendimento).to.equal(0);
    });

    it("retirar devolve os pontos e guarda o rendimento para depois", async function () {
      const { token, ana } = await loadFixture(comClientes);
      await token.connect(ana).fazerStake(FIEL(1000));
      await time.increase(UM_ANO - 1);
      await expect(token.connect(ana).retirarStake(FIEL(1000)))
        .to.emit(token, "StakeRetirado")
        .withArgs(ana.address, FIEL(1000));
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(2500));
      expect(await token.totalEmStake()).to.equal(0);
      const [valor, rendimento] = await token.stakeDe(ana.address);
      expect(valor).to.equal(0);
      expect(rendimento).to.equal(FIEL(120));
      await time.increase(UM_ANO); // sem pontos travados, não rende mais
      expect((await token.stakeDe(ana.address)).rendimento).to.equal(FIEL(120));
      await token.connect(ana).sacarRendimento();
      expect(await token.balanceOf(ana.address)).to.equal(FIEL(2620));
    });

    it("stakes sucessivos somam e preservam o rendimento já acumulado", async function () {
      const { token, ana } = await loadFixture(comClientes);
      await token.connect(ana).fazerStake(FIEL(1000));
      await time.increase(UM_ANO / 2 - 1);
      await token.connect(ana).fazerStake(FIEL(1000)); // 60 FIEL já acumulados
      await time.increase(UM_ANO / 2 - 1);
      await token.connect(ana).retirarStake(FIEL(500)); // + 2.000 × 6% = 120
      const [valor, rendimento] = await token.stakeDe(ana.address);
      expect(valor).to.equal(FIEL(1500));
      expect(rendimento).to.be.closeTo(FIEL(180), FIEL(0.001));
    });

    it("o rendimento segue a taxa vigente", async function () {
      const { token, ana } = await loadFixture(comClientes);
      await expect(token.definirRendimentoAnual(0))
        .to.emit(token, "ParametroAlterado")
        .withArgs("rendimentoAnualBps", 0);
      await token.connect(ana).fazerStake(FIEL(1000));
      await time.increase(UM_ANO);
      expect((await token.stakeDe(ana.address)).rendimento).to.equal(0);
      await expect(token.connect(ana).sacarRendimento()).to.be.revertedWithCustomError(token, "SemRendimento");
      await expect(token.definirRendimentoAnual(5001))
        .to.be.revertedWithCustomError(token, "RendimentoAcimaDoLimite")
        .withArgs(5000);
    });

    it("rendimento para no supply máximo", async function () {
      const { token, ana, bruno } = await loadFixture(comClientes);
      await token.connect(ana).fazerStake(FIEL(1000));
      await time.increase(UM_ANO - 1);
      const faltam = (await token.cap()) - (await token.totalSupply()) - FIEL(50);
      await token.mint(bruno.address, faltam); // sobram só 50 FIEL até o limite
      await expect(token.connect(ana).sacarRendimento())
        .to.emit(token, "RendimentoSacado")
        .withArgs(ana.address, FIEL(50));
      expect(await token.totalSupply()).to.equal(await token.cap());
      expect((await token.stakeDe(ana.address)).rendimento).to.be.closeTo(FIEL(70), FIEL(0.001));
      await expect(token.connect(ana).sacarRendimento()).to.be.revertedWithCustomError(token, "SemRendimento");
    });

    it("valida valores do staking", async function () {
      const { token, ana, carla } = await loadFixture(comClientes);
      await expect(token.connect(ana).fazerStake(0)).to.be.revertedWithCustomError(token, "ValorInvalido");
      await expect(token.connect(ana).retirarStake(0)).to.be.revertedWithCustomError(token, "ValorInvalido");
      await expect(token.connect(carla).fazerStake(FIEL(1))).to.be.revertedWithCustomError(
        token,
        "ERC20InsufficientBalance"
      );
      await token.connect(ana).fazerStake(FIEL(100));
      await expect(token.connect(ana).retirarStake(FIEL(101)))
        .to.be.revertedWithCustomError(token, "StakeInsuficiente")
        .withArgs(FIEL(100));
      await expect(token.connect(carla).sacarRendimento()).to.be.revertedWithCustomError(token, "SemRendimento");
    });

    it("carteira bloqueada não retira nem saca, e volta a poder depois do desbloqueio", async function () {
      const { token, ana } = await loadFixture(comClientes);
      await token.connect(ana).fazerStake(FIEL(100));
      await time.increase(UM_ANO);
      await token.definirBloqueio(ana.address, true);
      await expect(token.connect(ana).retirarStake(FIEL(100))).to.be.revertedWithCustomError(
        token,
        "CarteiraBloqueada"
      );
      await expect(token.connect(ana).sacarRendimento()).to.be.revertedWithCustomError(token, "CarteiraBloqueada");
      await token.definirBloqueio(ana.address, false);
      await token.connect(ana).retirarStake(FIEL(100));
      await token.connect(ana).sacarRendimento();
      expect(await token.balanceOf(ana.address)).to.be.closeTo(FIEL(2512), FIEL(0.001));
    });
  });

  describe("Dono do contrato", function () {
    it("transferOwnership passa o controle para outra carteira", async function () {
      const { token, cantina, ana } = await loadFixture(implantar);
      await expect(token.transferOwnership(ana.address))
        .to.emit(token, "OwnershipTransferred")
        .withArgs(cantina.address, ana.address);
      await expect(token.mint(ana.address, 1)).to.be.revertedWithCustomError(token, "OwnableUnauthorizedAccount");
      await token.connect(ana).mint(ana.address, 1);
    });
  });
});
