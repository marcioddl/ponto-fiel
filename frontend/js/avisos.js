// Avisos temporários no canto da tela e execução de transações com acompanhamento.
import { formatEther } from "../vendor/ethers.min.js";
import { el, milhar } from "./formato.js";
import { enviar, mensagemDeErro } from "./contrato.js";
import { linkExplorador } from "./config.js";

/** Mostra um aviso; devolve funções para atualizá-lo ou fechá-lo. */
export function avisar(dados) {
  const caixa = el("div", { class: "aviso", role: "status" });
  document.getElementById("avisos").append(caixa);
  let temporizador;

  function atualizar({ titulo, texto, tipo = "info", link, duracao = 6000 }) {
    caixa.className = `aviso${tipo === "info" ? "" : ` aviso--${tipo}`}`;
    caixa.replaceChildren(
      ...[
        el("strong", {}, titulo),
        texto && el("span", {}, texto),
        link && el("a", { href: link.href, target: "_blank", rel: "noopener" }, link.texto),
      ].filter(Boolean)
    );
    clearTimeout(temporizador);
    if (duracao > 0) temporizador = setTimeout(fechar, duracao);
  }
  function fechar() {
    clearTimeout(temporizador);
    caixa.remove();
  }

  atualizar(dados);
  return { atualizar, fechar };
}

/**
 * Envia a transação mostrando cada etapa: assinar na carteira → enviada → confirmada.
 * Devolve o resultado ou null se algo falhar (a mensagem de erro já é exibida).
 */
export async function executar(metodo, args, { sucesso }) {
  const aviso = avisar({
    titulo: "Confirme na carteira",
    texto: "Revise e assine a transação na sua carteira.",
    duracao: 0,
  });
  try {
    const resultado = await enviar(metodo, args, {
      aoEnviar: (tx) =>
        aviso.atualizar({
          titulo: "Transação enviada",
          texto: "Aguardando a confirmação na blockchain…",
          link: acompanhar(tx.hash),
          duracao: 0,
        }),
    });
    aviso.atualizar({
      titulo: sucesso,
      texto: `Confirmado no bloco ${milhar(resultado.recibo.blockNumber)}. Gas usado: ${milhar(resultado.recibo.gasUsed)} (${custoEth(resultado.recibo)} ETH).`,
      tipo: "ok",
      link: acompanhar(resultado.tx.hash),
      duracao: 8000,
    });
    return resultado;
  } catch (erro) {
    console.error(erro);
    aviso.atualizar({ titulo: "Não foi possível concluir", texto: mensagemDeErro(erro), tipo: "erro", duracao: 10000 });
    return null;
  }
}

/** Custo da transação em ETH com até 8 casas (gas usado × preço efetivo do gas). */
function custoEth(recibo) {
  const [inteira, fracao = ""] = formatEther(recibo.fee ?? recibo.gasUsed * (recibo.gasPrice ?? 0n)).split(".");
  return `${inteira},${fracao.slice(0, 8).padEnd(1, "0")}`.replace(/,?0+$/, "") || "0";
}

function acompanhar(hash) {
  const href = linkExplorador("tx", hash);
  return href ? { href, texto: "Ver a transação no Etherscan" } : null;
}
