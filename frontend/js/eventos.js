// Histórico do token lido dos eventos (logs) da blockchain: extrato de cada conta,
// movimentações recentes e os números do painel. Nada disso fica guardado no contrato;
// os eventos são a "memória barata" da Ethereum.
import { JsonRpcProvider, Network, ZeroAddress } from "../vendor/ethers.min.js";
import { IMPLANTACAO, REDE } from "./config.js";
import { contrato, leitor } from "./contrato.js";

const BLOCOS_POR_CONSULTA = 9_000; // RPCs públicos limitam o intervalo de eth_getLogs

// Alguns nós de RPC público já apagaram o histórico antigo ("pruned history unavailable").
// Cada consulta ao histórico tenta os RPCs da rede em ordem, começando pelo último que funcionou.
const historico = (REDE.rpcsHistorico ?? [REDE.rpc]).map(
  (url) => new JsonRpcProvider(url, Network.from(REDE.chainId), { staticNetwork: true })
);
let preferido = 0;

async function doHistorico(consulta) {
  let ultimoErro;
  for (let i = 0; i < historico.length; i++) {
    const indice = (preferido + i) % historico.length;
    try {
      const resultado = await consulta(historico[indice]);
      preferido = indice;
      return resultado;
    } catch (erro) {
      ultimoErro = erro;
    }
  }
  throw ultimoErro;
}

const cache = { ate: null, eventos: [] };
const horarios = new Map(); // bloco -> timestamp
let emAndamento = null;

/** Todos os eventos do contrato desde o deploy, em ordem. Busca só os blocos novos a cada chamada. */
export function carregarEventos() {
  emAndamento ??= buscarNovos().finally(() => {
    emAndamento = null;
  });
  return emAndamento;
}

async function buscarNovos() {
  const ultimo = await leitor.getBlockNumber();
  const inicio = cache.ate === null ? IMPLANTACAO.bloco : cache.ate + 1;
  const novos = [];
  for (let de = inicio; de <= ultimo; de += BLOCOS_POR_CONSULTA) {
    const ate = Math.min(de + BLOCOS_POR_CONSULTA - 1, ultimo);
    const logs = await doHistorico((rpc) => rpc.getLogs({ address: IMPLANTACAO.endereco, fromBlock: de, toBlock: ate }));
    for (const log of logs) {
      let evento = null;
      try {
        evento = contrato.interface.parseLog(log);
      } catch {
        /* evento desconhecido */
      }
      if (evento) {
        novos.push({ nome: evento.name, args: evento.args, bloco: log.blockNumber, tx: log.transactionHash, indice: log.index });
      }
    }
  }
  cache.eventos.push(...novos);
  cache.ate = ultimo;
  return cache.eventos;
}

/** Horário (timestamp) de cada bloco pedido, com cache. */
export async function horarioDos(blocos) {
  const faltando = [...new Set(blocos)].filter((b) => !horarios.has(b));
  await Promise.all(
    faltando.map(async (b) => {
      const bloco = await doHistorico((rpc) => rpc.getBlock(b));
      horarios.set(b, bloco?.timestamp ?? null);
    })
  );
  return (b) => horarios.get(b) ?? null;
}

const igual = (a, b) => typeof a === "string" && typeof b === "string" && a.toLowerCase() === b.toLowerCase();

/**
 * Junta os eventos de cada transação em uma movimentação com nome legível:
 * compra, troca de prêmio, transferência (com taxa), stake...
 */
export function movimentacoes(eventos, { premios = [], conta = null } = {}) {
  const porTx = new Map();
  for (const e of eventos) {
    if (!porTx.has(e.tx)) porTx.set(e.tx, []);
    porTx.get(e.tx).push(e);
  }
  const lista = [];
  for (const [tx, grupo] of porTx) {
    const mov = descrever(grupo, premios);
    if (!mov) continue;
    if (conta) {
      // Efeito da transação no saldo da conta (soma dos Transfer que a envolvem).
      let efeito = 0n;
      for (const e of grupo.filter((g) => g.nome === "Transfer")) {
        if (igual(e.args.from, conta)) efeito -= e.args.value;
        if (igual(e.args.to, conta)) efeito += e.args.value;
      }
      const envolve = grupo.some((e) => Object.values(e.args.toObject?.() ?? {}).some((v) => igual(v, conta)));
      if (!envolve) continue;
      mov.efeito = efeito;
    }
    lista.push({ ...mov, tx, bloco: grupo[0].bloco });
  }
  return lista.reverse(); // mais recentes primeiro
}

function descrever(grupo, premios) {
  const achar = (nome) => grupo.find((e) => e.nome === nome);
  const compra = achar("CompraRegistrada");
  if (compra) return { tipo: "compra", titulo: "Compra na cantina", valor: compra.args.pontos, de: null, para: compra.args.cliente, centavos: compra.args.valorEmCentavos };
  const resgate = achar("PremioResgatado");
  if (resgate) {
    const premio = premios[Number(resgate.args.id)];
    return { tipo: "resgate", titulo: `Troca: ${premio?.nome ?? `prêmio ${resgate.args.id}`}`, valor: resgate.args.custo, de: resgate.args.cliente, para: null };
  }
  const stake = achar("StakeFeito");
  if (stake) return { tipo: "stake", titulo: "Pontos guardados no staking", valor: stake.args.valor, de: stake.args.conta, para: null };
  const retirada = achar("StakeRetirado");
  if (retirada) return { tipo: "retirada", titulo: "Pontos retirados do staking", valor: retirada.args.valor, de: null, para: retirada.args.conta };
  const rendimento = achar("RendimentoSacado");
  if (rendimento) return { tipo: "rendimento", titulo: "Rendimento do staking", valor: rendimento.args.valor, de: null, para: rendimento.args.conta };

  const transfers = grupo.filter((e) => e.nome === "Transfer");
  const taxa = achar("TaxaCobrada");
  if (taxa) {
    const principal = transfers.find((t) => igual(t.args.to, taxa.args.para));
    return { tipo: "transferencia", titulo: "Transferência", valor: principal?.args.value ?? 0n, taxa: taxa.args.valor, de: taxa.args.de, para: taxa.args.para };
  }
  if (transfers.length) {
    const t = transfers[transfers.length - 1];
    if (t.args.from === ZeroAddress) {
      const titulo = t.tx === IMPLANTACAO.tx ? "Supply inicial criado no deploy" : "Pontos emitidos pela cantina";
      return { tipo: "emissao", titulo, valor: t.args.value, de: null, para: t.args.to };
    }
    if (t.args.to === ZeroAddress) return { tipo: "queima", titulo: "Pontos queimados", valor: t.args.value, de: t.args.from, para: null };
    return { tipo: "transferencia", titulo: "Transferência", valor: t.args.value, taxa: 0n, de: t.args.from, para: t.args.to };
  }

  const config = grupo[0];
  const TITULOS = {
    PremioCadastrado: () => `Prêmio cadastrado: ${config.args.nome}`,
    PremioAlterado: () => (config.args.ativo ? "Prêmio voltou ao cardápio" : "Prêmio saiu do cardápio"),
    BloqueioAlterado: () => (config.args.bloqueado ? "Carteira bloqueada" : "Carteira desbloqueada"),
    Paused: () => "Programa pausado",
    Unpaused: () => "Programa retomado",
    ParametroAlterado: () => "Configuração alterada",
    TesourariaAlterada: () => "Tesouraria alterada",
    IsencaoAlterada: () => "Isenção de taxa alterada",
    OwnershipTransferred: () => "Dono do contrato definido",
  };
  const titulo = TITULOS[config.nome]?.();
  return titulo ? { tipo: "admin", titulo, valor: null, de: null, para: config.args.conta ?? null } : null;
}

/** Números do painel calculados a partir dos eventos. */
export function estatisticas(eventos, { tesouraria, contratoEndereco }) {
  const saldos = new Map();
  let queimado = 0n;
  let taxas = 0n;
  let porCompras = 0n;
  let rendimentoPago = 0n;
  let compras = 0;
  let resgates = 0;
  let transferencias = 0;
  const txs = new Set();

  for (const e of eventos) {
    txs.add(e.tx);
    switch (e.nome) {
      case "Transfer": {
        const { from, to, value } = e.args;
        if (from !== ZeroAddress) saldos.set(from, (saldos.get(from) ?? 0n) - value);
        if (to !== ZeroAddress) saldos.set(to, (saldos.get(to) ?? 0n) + value);
        if (to === ZeroAddress) queimado += value;
        break;
      }
      case "TaxaCobrada":
        taxas += e.args.valor;
        break;
      case "CompraRegistrada":
        porCompras += e.args.pontos;
        compras++;
        break;
      case "PremioResgatado":
        resgates++;
        break;
      case "RendimentoSacado":
        rendimentoPago += e.args.valor;
        break;
    }
  }
  // Transferências entre clientes: transações com Transfer que não são compra, resgate, stake...
  for (const mov of movimentacoes(eventos)) if (mov.tipo === "transferencia") transferencias++;

  const clientes = [...saldos.entries()]
    .filter(([conta, saldo]) => saldo > 0n && !igual(conta, tesouraria) && !igual(conta, contratoEndereco))
    .sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));

  return { queimado, taxas, porCompras, rendimentoPago, compras, resgates, transferencias, transacoes: txs.size, clientes };
}
