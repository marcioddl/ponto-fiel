// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Capped} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Capped.sol";
import {ERC20Pausable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Pausable.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @title PontoFiel (FIEL) — pontos de fidelidade da cantina do campus
/// @author Marcio Felipe da Silva Sousa — Ciência da Computação, UESPI
/// @notice Token ERC-20 de um programa de fidelidade. A cantina (dona do contrato) dá
///         pontos a cada compra; o cliente troca os pontos por prêmios, que são queimados.
///         Os pontos podem ser transferidos entre clientes, com uma taxa que volta para a
///         cantina, e podem ficar em staking rendendo mais pontos.
/// @dev Extras: mint, burn, taxa por transferência, blacklist, pausa e staking simples.
///      O supply máximo é fixo (ERC20Capped). Os structs e a configuração são empacotados
///      em poucos slots porque, depois do upgrade Glamsterdam (EIP-8037), cada slot novo
///      de armazenamento custa 97.920 gas.
contract PontoFiel is ERC20, ERC20Burnable, ERC20Capped, ERC20Pausable, Ownable {
    using SafeCast for uint256;

    // ───────────────────────────── Tipos ─────────────────────────────

    /// @dev 2 slots: o nome (até 31 bytes cabe em um) + custo e ativo juntos.
    struct Premio {
        string nome; // ex.: "Café expresso"
        uint96 custo; // em unidades do token (18 casas decimais)
        bool ativo;
    }

    /// @dev 1 slot: 96 + 96 + 64 bits. uint96 vai até 7,9 × 10^28, acima do supply máximo.
    struct Stake {
        uint96 valor; // pontos travados no contrato
        uint96 rendimentoAcumulado; // rendimento já calculado e ainda não sacado
        uint64 atualizadoEm; // último cálculo do rendimento
    }

    // ─────────────────────────── Constantes ───────────────────────────

    uint256 private constant BPS = 10_000; // 100% em pontos-base
    uint256 public constant TAXA_MAXIMA_BPS = 500; // a taxa nunca passa de 5%
    uint256 public constant RENDIMENTO_MAXIMO_BPS = 5_000; // nem o rendimento de 50% ao ano
    uint256 public constant MAX_PONTOS_POR_REAL = 1_000;
    uint256 public constant MAX_PREMIOS = 50; // limita o laço de listarPremios
    uint256 public constant MAX_BYTES_NOME = 64;

    // ───────────────────────────── Estado ─────────────────────────────

    // Estes quatro dividem um único slot (20 + 2 + 2 + 2 bytes).
    /// @notice Carteira da cantina que recebe as taxas de transferência.
    address public tesouraria;
    /// @notice Taxa sobre transferências entre clientes, em pontos-base (100 = 1%).
    uint16 public taxaTransferenciaBps;
    /// @notice Pontos inteiros dados por R$ 1,00 em compras.
    uint16 public pontosPorReal;
    /// @notice Rendimento do staking ao ano, em pontos-base (1200 = 12% a.a.).
    uint16 public rendimentoAnualBps;

    /// @notice Total de pontos travados em staking.
    uint256 public totalEmStake;

    mapping(address conta => bool) public bloqueado;
    mapping(address conta => bool) public isentoDeTaxa;
    mapping(address conta => Stake) private _stakes;
    Premio[] private _premios;

    // ───────────────────────────── Eventos ─────────────────────────────

    event CompraRegistrada(address indexed cliente, uint256 valorEmCentavos, uint256 pontos);
    event PremioCadastrado(uint256 indexed id, string nome, uint256 custo);
    event PremioAlterado(uint256 indexed id, bool ativo);
    event PremioResgatado(address indexed cliente, uint256 indexed id, uint256 custo);
    event TaxaCobrada(address indexed de, address indexed para, uint256 valor);
    event BloqueioAlterado(address indexed conta, bool bloqueado);
    event IsencaoAlterada(address indexed conta, bool isento);
    event TesourariaAlterada(address indexed nova);
    event ParametroAlterado(string nome, uint256 valor);
    event StakeFeito(address indexed conta, uint256 valor);
    event StakeRetirado(address indexed conta, uint256 valor);
    event RendimentoSacado(address indexed conta, uint256 valor);

    // ───────────────────────────── Erros ─────────────────────────────

    error CarteiraBloqueada(address conta);
    error EnderecoInvalido();
    error ValorInvalido();
    error TaxaAcimaDoLimite(uint256 maximo);
    error RendimentoAcimaDoLimite(uint256 maximo);
    error PremioInexistente(uint256 id);
    error PremioInativo(uint256 id);
    error NomeInvalido();
    error LimiteDePremios();
    error StakeInsuficiente(uint256 disponivel);
    error SemRendimento();
    error ContaProtegida(address conta);

    // ─────────────────────────── Construtor ───────────────────────────

    /// @param nome_ nome do token, ex.: "Ponto Fiel"
    /// @param simbolo_ símbolo, ex.: "FIEL"
    /// @param supplyMaximo supply máximo em pontos inteiros, ex.: 10.000.000
    /// @param supplyInicial pontos inteiros emitidos para a cantina no deploy
    constructor(string memory nome_, string memory simbolo_, uint256 supplyMaximo, uint256 supplyInicial)
        ERC20(nome_, simbolo_)
        ERC20Capped(supplyMaximo * 10 ** 18)
        Ownable(msg.sender)
    {
        // Os structs guardam valores em uint96, então o supply máximo precisa caber nele.
        require(supplyMaximo * 10 ** 18 <= type(uint96).max, ValorInvalido());
        require(supplyInicial <= supplyMaximo, ValorInvalido());

        tesouraria = msg.sender;
        taxaTransferenciaBps = 100; // 1%
        pontosPorReal = 10; // 10 pontos por R$ 1
        rendimentoAnualBps = 1_200; // 12% ao ano
        isentoDeTaxa[msg.sender] = true; // a cantina não paga taxa

        _mint(msg.sender, supplyInicial * 10 ** 18);
    }

    // ───────────────────── Cantina (onlyOwner) ─────────────────────

    /// @notice Emite pontos livremente (campanhas, bônus, correções). Respeita o supply máximo.
    function mint(address para, uint256 valor) external onlyOwner {
        require(para != address(0), EnderecoInvalido());
        require(valor > 0, ValorInvalido());
        _mint(para, valor);
    }

    /// @notice Dá os pontos de uma compra: valor em reais × pontosPorReal.
    /// @param valorEmCentavos R$ 12,50 = 1250
    function registrarCompra(address cliente, uint256 valorEmCentavos) external onlyOwner returns (uint256 pontos) {
        require(cliente != address(0), EnderecoInvalido());
        require(valorEmCentavos > 0, ValorInvalido());

        pontos = (valorEmCentavos * pontosPorReal * 10 ** decimals()) / 100;
        _mint(cliente, pontos);
        emit CompraRegistrada(cliente, valorEmCentavos, pontos);
    }

    /// @param custoEmPontos custo em pontos inteiros (500 = 500 FIEL)
    function cadastrarPremio(string calldata nome, uint256 custoEmPontos) external onlyOwner returns (uint256 id) {
        uint256 tamanho = bytes(nome).length;
        require(tamanho > 0 && tamanho <= MAX_BYTES_NOME, NomeInvalido());
        uint256 custo = custoEmPontos * 10 ** decimals();
        require(custo > 0 && custo <= cap(), ValorInvalido());
        require(_premios.length < MAX_PREMIOS, LimiteDePremios());

        id = _premios.length;
        _premios.push(Premio({nome: nome, custo: uint96(custo), ativo: true}));
        emit PremioCadastrado(id, nome, custo);
    }

    function definirPremioAtivo(uint256 id, bool ativo) external onlyOwner {
        require(id < _premios.length, PremioInexistente(id));
        _premios[id].ativo = ativo;
        emit PremioAlterado(id, ativo);
    }

    /// @notice Congela transferências, resgates, emissão e staking (emergência).
    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    /// @notice Blacklist: a carteira não envia nem recebe pontos enquanto estiver bloqueada.
    function definirBloqueio(address conta, bool bloquear) external onlyOwner {
        require(conta != address(0), EnderecoInvalido());
        require(conta != owner() && conta != tesouraria && conta != address(this), ContaProtegida(conta));
        bloqueado[conta] = bloquear;
        emit BloqueioAlterado(conta, bloquear);
    }

    function definirTaxaTransferencia(uint256 bps) external onlyOwner {
        require(bps <= TAXA_MAXIMA_BPS, TaxaAcimaDoLimite(TAXA_MAXIMA_BPS));
        taxaTransferenciaBps = uint16(bps);
        emit ParametroAlterado("taxaTransferenciaBps", bps);
    }

    function definirIsencao(address conta, bool isento) external onlyOwner {
        require(conta != address(0), EnderecoInvalido());
        isentoDeTaxa[conta] = isento;
        emit IsencaoAlterada(conta, isento);
    }

    function definirTesouraria(address nova) external onlyOwner {
        require(nova != address(0) && nova != address(this), EnderecoInvalido());
        require(!bloqueado[nova], CarteiraBloqueada(nova));
        tesouraria = nova;
        isentoDeTaxa[nova] = true;
        emit TesourariaAlterada(nova);
    }

    function definirPontosPorReal(uint256 pontos) external onlyOwner {
        require(pontos > 0 && pontos <= MAX_PONTOS_POR_REAL, ValorInvalido());
        pontosPorReal = uint16(pontos);
        emit ParametroAlterado("pontosPorReal", pontos);
    }

    /// @dev O novo valor também vale para o tempo ainda não contabilizado de cada stake.
    function definirRendimentoAnual(uint256 bps) external onlyOwner {
        require(bps <= RENDIMENTO_MAXIMO_BPS, RendimentoAcimaDoLimite(RENDIMENTO_MAXIMO_BPS));
        rendimentoAnualBps = uint16(bps);
        emit ParametroAlterado("rendimentoAnualBps", bps);
    }

    // ───────────────────────────── Cliente ─────────────────────────────

    /// @notice Troca pontos por um prêmio. Os pontos são queimados (burn) e a cantina
    ///         entrega o prêmio ao ver o evento PremioResgatado.
    function resgatarPremio(uint256 id) external {
        require(id < _premios.length, PremioInexistente(id));
        Premio storage item = _premios[id];
        require(item.ativo, PremioInativo(id));

        _burn(msg.sender, item.custo);
        emit PremioResgatado(msg.sender, id, item.custo);
    }

    /// @notice Trava pontos no contrato para render (staking simples).
    function fazerStake(uint256 valor) external {
        require(valor > 0, ValorInvalido());
        Stake storage s = _atualizarRendimento(msg.sender);
        s.valor += valor.toUint96();
        totalEmStake += valor;
        _transfer(msg.sender, address(this), valor); // movimentação do staking não paga taxa
        emit StakeFeito(msg.sender, valor);
    }

    /// @notice Devolve pontos do staking. O rendimento continua guardado para sacar depois.
    function retirarStake(uint256 valor) external {
        Stake storage s = _atualizarRendimento(msg.sender);
        require(valor > 0, ValorInvalido());
        require(valor <= s.valor, StakeInsuficiente(s.valor));
        s.valor -= uint96(valor);
        totalEmStake -= valor;
        _transfer(address(this), msg.sender, valor);
        emit StakeRetirado(msg.sender, valor);
    }

    /// @notice Recebe o rendimento acumulado, emitido como pontos novos (até o supply máximo).
    function sacarRendimento() external returns (uint256 pago) {
        Stake storage s = _atualizarRendimento(msg.sender);
        uint256 disponivel = cap() - totalSupply();
        pago = s.rendimentoAcumulado < disponivel ? s.rendimentoAcumulado : disponivel;
        require(pago > 0, SemRendimento());

        s.rendimentoAcumulado -= uint96(pago);
        _mint(msg.sender, pago);
        emit RendimentoSacado(msg.sender, pago);
    }

    // ───────────────────────────── Consultas ─────────────────────────────

    /// @return valor pontos em staking
    /// @return rendimento rendimento disponível para saque neste momento
    function stakeDe(address conta) external view returns (uint256 valor, uint256 rendimento) {
        Stake storage s = _stakes[conta];
        return (s.valor, s.rendimentoAcumulado + _rendimentoDesde(s));
    }

    /// @notice Quanto o destinatário recebe e quanto vai de taxa numa transferência.
    function simularTransferencia(address de, address para, uint256 valor)
        external
        view
        returns (uint256 recebido, uint256 taxa)
    {
        taxa = _taxaSobre(de, para, valor);
        recebido = valor - taxa;
    }

    function listarPremios() external view returns (Premio[] memory) {
        return _premios;
    }

    function totalPremios() external view returns (uint256) {
        return _premios.length;
    }

    // ───────────────────────────── Internas ─────────────────────────────

    /// @dev Toda movimentação passa por aqui: transferência, mint, burn e staking.
    ///      Ordem: blacklist → taxa → pausa e supply máximo (nas extensões) → saldo.
    function _update(address de, address para, uint256 valor)
        internal
        override(ERC20, ERC20Capped, ERC20Pausable)
    {
        require(de == address(0) || !bloqueado[de], CarteiraBloqueada(de));
        require(para == address(0) || !bloqueado[para], CarteiraBloqueada(para));

        uint256 taxa = _taxaSobre(de, para, valor);
        if (taxa > 0) {
            super._update(de, tesouraria, taxa);
            emit TaxaCobrada(de, para, taxa);
            valor -= taxa;
        }
        super._update(de, para, valor);
    }

    /// @dev Não pagam taxa: mint, burn, staking e movimentações de/para uma conta isenta.
    function _taxaSobre(address de, address para, uint256 valor) private view returns (uint256) {
        if (de == address(0) || para == address(0)) return 0;
        if (de == address(this) || para == address(this)) return 0;
        if (isentoDeTaxa[de] || isentoDeTaxa[para]) return 0;
        return (valor * taxaTransferenciaBps) / BPS;
    }

    function _atualizarRendimento(address conta) private returns (Stake storage s) {
        s = _stakes[conta];
        s.rendimentoAcumulado = (s.rendimentoAcumulado + _rendimentoDesde(s)).toUint96();
        s.atualizadoEm = uint64(block.timestamp);
    }

    /// @dev Juros simples: valor × taxa anual × tempo / 1 ano.
    function _rendimentoDesde(Stake storage s) private view returns (uint256) {
        if (s.valor == 0) return 0;
        return (uint256(s.valor) * rendimentoAnualBps * (block.timestamp - s.atualizadoEm)) / (BPS * 365 days);
    }
}
