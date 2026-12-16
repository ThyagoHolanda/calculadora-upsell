const painelResultado = document.getElementById("painel-resultado");
const resultadoConteudo = document.getElementById("resultado-conteudo");
const formulario = document.getElementById("form-calculadora");
const btnLimpar = document.getElementById("btn-limpar");
const selectOrigem = document.getElementById("apto-original");
const selectDestino = document.getElementById("apto-destino");
const dotSincronizacao = document.getElementById("dot-sincronizacao");
const textoSincronizacao = document.getElementById("texto-sincronizacao");
const btnAtualizar = document.getElementById("btn-atualizar");

const URL_API_TARIFARIO = "https://script.google.com/macros/s/AKfycbzVkXNRj9yJAHEb8-RyUstwCtMXg4vQsBl-2AXBNBgWFm3Pqip6CY0dRX9YXL-fnz3fPg/exec";

let valoresBase = {};
let acrescPax = {};

const nomesEstacao = {
    baixa: "Baixa Temporada",
    alta: "Alta / Feriados",
    reveillon: "Réveillon"
};

const rotulosOcupacao = ["DBL", "TPL", "QDP"];

function atualizarStatusSincronizacao(estado, mensagem) {
    dotSincronizacao.className = `status-dot ${estado}`;
    textoSincronizacao.textContent = mensagem;
}

function obterHoraAtual() {
    return new Date().toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit"
    });
}

async function carregarTarifario(manual = false) {
    const primeiroCarregamento = Object.keys(valoresBase).length === 0;

    try {
        if (primeiroCarregamento) {
            exibirNeutro("Carregando tabela de tarifas...");
        }
        atualizarStatusSincronizacao("carregando", manual ? "Atualizando tarifas..." : "Sincronizando...");
        btnAtualizar.disabled = true;
        btnAtualizar.classList.add("girando");

        const urlAtualizada = `${URL_API_TARIFARIO}?t=${Date.now()}`;
        const resposta = await fetch(urlAtualizada);
        if (!resposta.ok) throw new Error("Falha ao acessar a API da planilha.");

        const dados = await resposta.json();

        const novoValoresBase = {};
        const novoAcrescPax = {};

        for (const registro of dados) {
            const estacao = String(registro.estacao ?? "").trim().toLowerCase();
            const categoria = String(registro.categoria ?? "").trim().toLowerCase();

            if (!estacao || !categoria) continue;

            if (!novoValoresBase[estacao]) novoValoresBase[estacao] = {};
            if (!novoAcrescPax[estacao]) novoAcrescPax[estacao] = {};

            novoValoresBase[estacao][categoria] = Number(registro.valor_base);

            const listaPax = [];
            if (registro.pax_2_dbl !== "" && registro.pax_2_dbl !== null && registro.pax_2_dbl !== undefined) {
                listaPax.push(Number(registro.pax_2_dbl));
            }
            if (registro.pax_3_tpl !== "" && registro.pax_3_tpl !== null && registro.pax_3_tpl !== undefined) {
                listaPax.push(Number(registro.pax_3_tpl));
            }
            if (registro.pax_4_qdp !== "" && registro.pax_4_qdp !== null && registro.pax_4_qdp !== undefined) {
                listaPax.push(Number(registro.pax_4_qdp));
            }

            novoAcrescPax[estacao][categoria] = listaPax;
        }

        if (Object.keys(novoValoresBase).length === 0) {
            throw new Error("Nenhuma tarifa encontrada na planilha.");
        }

        valoresBase = novoValoresBase;
        acrescPax = novoAcrescPax;
        atualizarStatusSincronizacao("online", `Tarifário sincronizado às ${obterHoraAtual()}`);
        calcular();
    } catch (erro) {
        if (primeiroCarregamento) {
            exibirErro("Erro ao carregar tarifas", "Verifique a conexão ou a permissão do Apps Script.");
            atualizarStatusSincronizacao("erro", "Falha ao conectar ao tarifário");
        } else {
            atualizarStatusSincronizacao("erro", "Falha ao atualizar (usando dados anteriores)");
        }
        console.error(erro);
    } finally {
        btnAtualizar.disabled = false;
        btnAtualizar.classList.remove("girando");
    }
}

carregarTarifario();

function formatarMoeda(valor) {
    return new Intl.NumberFormat("pt-BR", {
        style: "currency",
        currency: "BRL"
    }).format(valor);
}

function exibirNeutro(mensagem) {
    painelResultado.className = "resultado-box neutro";
    resultadoConteudo.innerHTML = `<p>${mensagem}</p>`;
}

function exibirErro(titulo, descricao) {
    painelResultado.className = "resultado-box erro";
    resultadoConteudo.innerHTML = `
        <div class="erro-titulo">${titulo}</div>
        <div class="erro-desc">${descricao}</div>
    `;
}

// Bloqueia categorias inferiores no select de destino para evitar cliques em downgrade
function atualizarOpcoesDestino(aptoOrigem, estacao) {
    const tabelaEstacao = valoresBase[estacao];
    const baseOrigem = aptoOrigem && tabelaEstacao ? tabelaEstacao[aptoOrigem] : null;

    for (const opcao of selectDestino.options) {
        if (opcao.value === "") continue;

        if (!opcao.dataset.labelOriginal) {
            opcao.dataset.labelOriginal = opcao.textContent;
        }

        if (baseOrigem === null || !tabelaEstacao) {
            opcao.disabled = false;
            opcao.textContent = opcao.dataset.labelOriginal;
        } else {
            const baseOpcao = tabelaEstacao[opcao.value];
            if (baseOpcao < baseOrigem) {
                opcao.disabled = true;
                opcao.textContent = `${opcao.dataset.labelOriginal} (inferior)`;
            } else {
                opcao.disabled = false;
                opcao.textContent = opcao.dataset.labelOriginal;
            }
        }
    }

    // Se o destino atualmente selecionado ficou bloqueado, volta para "Manter o mesmo apto"
    const opcaoSelecionada = selectDestino.selectedOptions[0];
    if (opcaoSelecionada && opcaoSelecionada.disabled) {
        selectDestino.value = "";
    }
}

// Desativa e desmarca botões de pax incompatíveis com a categoria final
function atualizarOpcoesPax(aptoFinal, estacao) {
    const tabelaPaxDestino = aptoFinal && acrescPax[estacao]
        ? (acrescPax[estacao][aptoFinal] || [])
        : null;

    const checkboxes = document.querySelectorAll('input[name="pax-extra"]');

    for (const cb of checkboxes) {
        const idx = Number(cb.value);
        const card = cb.closest(".check-card");

        if (!tabelaPaxDestino) {
            cb.disabled = false;
            if (card) card.removeAttribute("title");
        } else if (tabelaPaxDestino[idx] === undefined) {
            cb.disabled = true;
            cb.checked = false;
            if (card) card.title = `Ocupação indisponível para ${aptoFinal.toUpperCase()}`;
        } else {
            cb.disabled = false;
            if (card) card.removeAttribute("title");
        }
    }
}

function calcular() {
    const aptoOrigem = selectOrigem.value;
    const estacao = document.querySelector('input[name="estacao"]:checked')?.value;
    const diarias = Number(document.getElementById("diarias").value) || 1;

    // Atualiza bloqueios visuais antes de ler destino e pax
    atualizarOpcoesDestino(aptoOrigem, estacao);

    const aptoDestinoInput = selectDestino.value;
    const aptoFinal = aptoDestinoInput || aptoOrigem;

    atualizarOpcoesPax(aptoFinal, estacao);

    const checkboxesPax = document.querySelectorAll('input[name="pax-extra"]:checked');
    const indicesPaxSelecionados = Array.from(checkboxesPax).map(cb => Number(cb.value)).sort((a, b) => a - b);

    if (!aptoOrigem) {
        exibirNeutro("Selecione o apartamento original para calcular.");
        return;
    }

    if (!valoresBase[estacao]) {
        exibirNeutro("Aguarde, carregando tabela de tarifas...");
        return;
    }

    if (diarias < 1) {
        exibirErro("Quantidade de diárias inválida", "Informe pelo menos 1 diária.");
        return;
    }

    const baseOrigem = valoresBase[estacao][aptoOrigem];
    const baseFinal = valoresBase[estacao][aptoFinal];

    if (baseFinal < baseOrigem) {
        exibirErro(
            "Downgrade não permitido",
            `Não é possível alterar de ${aptoOrigem.toUpperCase()} (${formatarMoeda(baseOrigem)}) para ${aptoFinal.toUpperCase()} (${formatarMoeda(baseFinal)}).`
        );
        return;
    }

    const upsellDiaria = baseFinal - baseOrigem;
    const tabelaPaxOrigem = acrescPax[estacao][aptoOrigem] || [];
    const tabelaPaxDestino = acrescPax[estacao][aptoFinal] || [];

    let paxDiaria = 0;
    const itensRecibo = [];
    const linhasTextoCopia = [];
    const nomesPaxBadge = [];

    if (upsellDiaria > 0) {
        itensRecibo.push({
            titulo: "Upsell de categoria",
            tag: `${aptoOrigem.toUpperCase()} → ${aptoFinal.toUpperCase()}`,
            valor: upsellDiaria
        });
        linhasTextoCopia.push(`• Upsell (${aptoOrigem.toUpperCase()} → ${aptoFinal.toUpperCase()}): ${formatarMoeda(upsellDiaria)}/diária`);
    }

    for (const idx of indicesPaxSelecionados) {
        const numeroPax = idx + 2;
        const ocupacao = rotulosOcupacao[idx];

        if (tabelaPaxDestino[idx] === undefined) {
            exibirErro(
                "Ocupação não permitida",
                `A categoria ${aptoFinal.toUpperCase()} não comporta ${numeroPax}º Pax (${ocupacao}).`
            );
            return;
        }

        const usaOrigem = tabelaPaxOrigem[idx] !== undefined;
        const valorItem = usaOrigem ? tabelaPaxOrigem[idx] : tabelaPaxDestino[idx];
        const catReferencia = usaOrigem ? aptoOrigem.toUpperCase() : aptoFinal.toUpperCase();

        paxDiaria += valorItem;
        nomesPaxBadge.push(`${numeroPax}º Pax (${ocupacao})`);

        itensRecibo.push({
            titulo: `${numeroPax}º Pax (${ocupacao})`,
            tag: `Base ${catReferencia}`,
            valor: valorItem
        });
        linhasTextoCopia.push(`• ${numeroPax}º Pax (${ocupacao} - Base ${catReferencia}): ${formatarMoeda(valorItem)}/diária`);
    }

    const subtotalDiaria = upsellDiaria + paxDiaria;
    const totalGeral = subtotalDiaria * diarias;

    if (totalGeral === 0) {
        exibirNeutro(`Sem acréscimos para ${aptoOrigem.toUpperCase()} (mesmo apartamento e nenhum pax extra marcado).`);
        return;
    }

    const badges = [
        nomesEstacao[estacao],
        aptoFinal !== aptoOrigem ? `${aptoOrigem.toUpperCase()} → ${aptoFinal.toUpperCase()}` : `Mesmo apto (${aptoOrigem.toUpperCase()})`,
        nomesPaxBadge.length > 0 ? nomesPaxBadge.join(" + ") : "Sem pax extra",
        `${diarias} ${diarias === 1 ? "diária" : "diárias"}`
    ];

    const htmlItens = itensRecibo.map(item => `
        <div class="detalhe-linha">
            <div class="detalhe-info">
                <span>${item.titulo}</span>
                <span class="detalhe-tag">${item.tag}</span>
            </div>
            <span class="detalhe-valor">${formatarMoeda(item.valor)}</span>
        </div>
    `).join("");

    const htmlMultiplicador = diarias > 1 ? `
        <div class="detalhe-rodape">
            <span>Subtotal por diária (${formatarMoeda(subtotalDiaria)}) × ${diarias} diárias</span>
            <span>${formatarMoeda(totalGeral)}</span>
        </div>
    ` : "";

    painelResultado.className = "resultado-box sucesso";
    resultadoConteudo.innerHTML = `
        <div class="resultado-topo">
            <div>
                <div class="resultado-rotulo">Total a Cobrar</div>
                <div class="resultado-valor-principal">${formatarMoeda(totalGeral)}</div>
                ${diarias > 1 ? `<div class="resultado-diaria-sub">${formatarMoeda(subtotalDiaria)} / diária</div>` : ""}
            </div>
            <button type="button" id="btn-copiar" class="btn-copiar">Copiar resumo</button>
        </div>

        <div class="resultado-badges">
            ${badges.map(b => `<span class="badge">${b}</span>`).join("")}
        </div>

        <div class="detalhamento-lista">
            ${htmlItens}
            ${htmlMultiplicador}
        </div>
    `;

    const btnCopiar = document.getElementById("btn-copiar");
    btnCopiar.addEventListener("click", () => {
        const textoResumo = [
            `*Simulação de Alteração (${nomesEstacao[estacao]})*`,
            ...linhasTextoCopia,
            diarias > 1 ? `Período: ${diarias} diárias (${formatarMoeda(subtotalDiaria)}/diária)` : null,
            `*Total a cobrar: ${formatarMoeda(totalGeral)}*`
        ].filter(Boolean).join("\n");

        navigator.clipboard.writeText(textoResumo).then(() => {
            btnCopiar.textContent = "Copiado!";
            setTimeout(() => {
                btnCopiar.textContent = "Copiar resumo";
            }, 1800);
        });
    });
}

btnLimpar.addEventListener("click", () => {
    formulario.reset();
    calcular();
});

btnAtualizar.addEventListener("click", () => {
    carregarTarifario(true);
});

formulario.addEventListener("input", calcular);
formulario.addEventListener("change", calcular);

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        carregarTarifario();
    }
});