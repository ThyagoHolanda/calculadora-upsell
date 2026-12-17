const URL_API_TARIFARIO = "https://script.google.com/macros/s/AKfycbzVkXNRj9yJAHEb8-RyUstwCtMXg4vQsBl-2AXBNBgWFm3Pqip6CY0dRX9YXL-fnz3fPg/exec";

const INTERVALO_POLLING_COLETA_MS = 5000;
const TEMPO_MAX_COLETA_MS = 120000;
const INTERVALO_STATUS_VIGIA_MS = 30000;

// Elementos gerais e de sincronização
const dotSincronizacao = document.getElementById("dot-sincronizacao");
const textoSincronizacao = document.getElementById("texto-sincronizacao");
const badgeVigia = document.getElementById("badge-vigia");
const textoVigia = document.getElementById("texto-vigia");
const btnAtualizar = document.getElementById("btn-atualizar");
const btnColetarOmnibees = document.getElementById("btn-coletar-omnibees");

// Elementos Aba 1: Upsell & Pax
const painelResultado = document.getElementById("painel-resultado");
const resultadoConteudo = document.getElementById("resultado-conteudo");
const formulario = document.getElementById("form-calculadora");
const btnLimpar = document.getElementById("btn-limpar");
const selectOrigem = document.getElementById("apto-original");
const selectDestino = document.getElementById("apto-destino");

// Elementos Aba 2: Early Check-in / Late Check-out
const formHorarios = document.getElementById("form-horarios");
const selectAptoHorario = document.getElementById("apto-horario");
const selectFaixaHorario = document.getElementById("faixa-horario");
const inputValorDiariaHoje = document.getElementById("valor-diaria-hoje");
const dicaOrigemTarifa = document.getElementById("origem-tarifa-hoje");
const btnRestaurarOmnibees = document.getElementById("btn-restaurar-omnibees");
const painelResultadoHorario = document.getElementById("painel-resultado-horario");
const resultadoHorarioConteudo = document.getElementById("resultado-horario-conteudo");
const btnLimparHorario = document.getElementById("btn-limpar-horario");

let valoresBase = {};
let acrescPax = {};
let tarifaHoje = null;
let diariaEditadaManualmente = false;

// Estado da coleta remota e do computador servidor
let coletaEmAndamento = false;
let coletaConcluida = false;
let coletaRefSolicitadoMs = 0;
let statusVigiaAtual = null;
let verificacaoVigiaEmAndamento = false;

const nomesEstacao = {
    baixa: "Baixa Temporada",
    alta: "Alta / Feriados",
    reveillon: "Réveillon"
};

const nomesCategorias = {
    std: "STD - Standard",
    svl: "SVL - Superior Lateral",
    lvl: "LVL - Luxo Lateral",
    lvp: "LVP - Luxo Piscina",
    lvm: "LVM - Luxo Mar",
    svm: "SVM - Superior Mar",
    sui: "SUI - Suíte"
};

const rotulosOcupacao = ["DBL", "TPL", "QDP"];

const regrasHorarios = {
    early: [
        { fator: 0, rotulo: "09h00 às 14h00 — Cortesia (mediante disponibilidade)", curto: "09h00 às 14h00" },
        { fator: 0.5, rotulo: "05h00 às 09h00 — 50% da diária", curto: "05h00 às 09h00" },
        { fator: 1, rotulo: "Antes das 05h00 — 100% da diária", curto: "Antes das 05h00" }
    ],
    late: [
        { fator: 0, rotulo: "Até 14h00 — Cortesia (mediante disponibilidade)", curto: "Até 14h00" },
        { fator: 0.5, rotulo: "14h00 às 17h00 — 50% da diária", curto: "14h00 às 17h00" },
        { fator: 1, rotulo: "Após 17h00 — 100% da diária", curto: "Após 17h00" }
    ]
};

// Controle de Abas
document.querySelectorAll(".aba-btn").forEach(btn => {
    btn.addEventListener("click", () => {
        const alvo = btn.dataset.aba;

        document.querySelectorAll(".aba-btn").forEach(b => {
            b.classList.remove("ativa");
            b.setAttribute("aria-selected", "false");
        });
        btn.classList.add("ativa");
        btn.setAttribute("aria-selected", "true");

        formulario.classList.toggle("ativo", alvo === "upsell");
        formHorarios.classList.toggle("ativo", alvo === "horarios");
    });
});

function aguardar(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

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

function formatarUltimoSinal(ultimoPingMs) {
    const ms = Number(ultimoPingMs || 0);
    if (ms <= 0) return "";

    const data = new Date(ms);
    const agora = new Date();
    const mesmoDia =
        data.getDate() === agora.getDate() &&
        data.getMonth() === agora.getMonth() &&
        data.getFullYear() === agora.getFullYear();

    if (mesmoDia) {
        return data.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    }

    return data.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    }).replace(",", "");
}

function atualizarBotaoColeta() {
    if (coletaEmAndamento) {
        btnColetarOmnibees.disabled = true;
        return;
    }

    const online = Boolean(statusVigiaAtual && statusVigiaAtual.online === true);
    btnColetarOmnibees.disabled = !online;

    if (online) {
        btnColetarOmnibees.title = "Acionar o computador servidor para consultar os preços atuais na Omnibees";
    } else if (statusVigiaAtual && statusVigiaAtual.online === false) {
        btnColetarOmnibees.title = "Computador servidor offline — a coleta remota está indisponível no momento.";
    } else {
        btnColetarOmnibees.title = "Aguardando verificação de status do computador servidor.";
    }
}

function atualizarInterfaceVigia(vigia, falhaConexao = false) {
    if (falhaConexao) {
        badgeVigia.className = "badge-vigia desconhecido";
        textoVigia.textContent = "Status do PC indisponível";
        badgeVigia.title = "Não foi possível consultar o Apps Script para verificar o computador servidor.";
        statusVigiaAtual = null;
        atualizarBotaoColeta();
        return;
    }

    if (!vigia || typeof vigia.online !== "boolean") {
        badgeVigia.className = "badge-vigia desconhecido";
        textoVigia.textContent = "Status do PC indisponível";
        badgeVigia.title = "Publique a nova versão do Apps Script para ativar o indicador online/offline.";
        statusVigiaAtual = null;
        atualizarBotaoColeta();
        return;
    }

    statusVigiaAtual = vigia;
    const horarioSinal = formatarUltimoSinal(vigia.ultimo_ping_ms);

    if (vigia.online) {
        badgeVigia.className = "badge-vigia online";
        textoVigia.textContent = "PC servidor online";
        const detalheTempo = vigia.ha_segundos !== null && vigia.ha_segundos !== undefined
            ? `sinal há ${vigia.ha_segundos}s`
            : "conectado";
        badgeVigia.title = horarioSinal
            ? `Vigia ativo (${detalheTempo} • às ${horarioSinal}). Coleta remota disponível.`
            : `Vigia ativo (${detalheTempo}). Coleta remota disponível.`;
    } else {
        badgeVigia.className = "badge-vigia offline";
        textoVigia.textContent = horarioSinal
            ? `PC offline • último: ${horarioSinal}`
            : "PC offline (sem sinal)";
        badgeVigia.title = "Computador desligado, suspenso ou sem internet. A coleta volta automaticamente quando o vigia reconectar.";
    }

    atualizarBotaoColeta();
}

async function verificarStatusVigia() {
    if (document.visibilityState !== "visible" || coletaEmAndamento || verificacaoVigiaEmAndamento) {
        return;
    }

    verificacaoVigiaEmAndamento = true;
    try {
        const urlStatus = `${URL_API_TARIFARIO}?acao=status_vigia&t=${Date.now()}`;
        const resposta = await fetch(urlStatus);
        if (!resposta.ok) throw new Error("Falha ao consultar status do vigia.");
        const dados = await resposta.json();
        atualizarInterfaceVigia(dados.vigia || null);
    } catch (erro) {
        atualizarInterfaceVigia(null, true);
        console.error(erro);
    } finally {
        verificacaoVigiaEmAndamento = false;
    }
}

async function carregarTarifario(manual = false) {
    const primeiroCarregamento = Object.keys(valoresBase).length === 0;

    try {
        if (primeiroCarregamento) {
            exibirNeutro("Carregando tabela de tarifas...");
        }
        if (!coletaEmAndamento) {
            atualizarStatusSincronizacao("carregando", manual ? "Atualizando tarifas..." : "Sincronizando...");
        }
        btnAtualizar.disabled = true;
        btnAtualizar.classList.add("girando");

        const urlAtualizada = `${URL_API_TARIFARIO}?t=${Date.now()}`;
        const resposta = await fetch(urlAtualizada);
        if (!resposta.ok) throw new Error("Falha ao acessar a API da planilha.");

        const dados = await resposta.json();
        const listaTarifario = Array.isArray(dados) ? dados : (dados.tarifario || []);
        tarifaHoje = Array.isArray(dados) ? null : (dados.tarifa_hoje || null);
        const vigiaRecebido = Array.isArray(dados) ? null : (dados.vigia || null);

        atualizarInterfaceVigia(vigiaRecebido);

        const novoValoresBase = {};
        const novoAcrescPax = {};

        for (const registro of listaTarifario) {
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

        // Detecta conclusão de uma coleta solicitada pelo botão usando o relógio do servidor
        if (coletaEmAndamento) {
            const ultimaColetaMs = Number(tarifaHoje?.ultima_coleta_ms || 0);
            if (ultimaColetaMs > 0 && ultimaColetaMs >= coletaRefSolicitadoMs) {
                coletaConcluida = true;
            }
        } else {
            const infoExtra = tarifaHoje?.atualizado_em ? ` • Omnibees: ${tarifaHoje.atualizado_em}` : "";
            atualizarStatusSincronizacao("online", `Sincronizado às ${obterHoraAtual()}${infoExtra}`);
        }

        calcular();
        preencherDiariaAutomaticaHorario();
        calcularHorario();
        return true;
    } catch (erro) {
        if (!coletaEmAndamento) {
            if (primeiroCarregamento) {
                exibirErro("Erro ao carregar tarifas", "Verifique a conexão ou a permissão do Apps Script.");
                atualizarStatusSincronizacao("erro", "Falha ao conectar ao tarifário");
            } else {
                atualizarStatusSincronizacao("erro", "Falha ao atualizar (usando dados anteriores)");
            }
            atualizarInterfaceVigia(null, true);
        }
        console.error(erro);
        return false;
    } finally {
        btnAtualizar.disabled = false;
        btnAtualizar.classList.remove("girando");
    }
}

async function solicitarColetaOmnibees() {
    if (coletaEmAndamento) return;

    if (statusVigiaAtual && statusVigiaAtual.online === false) {
        atualizarStatusSincronizacao("erro", "Computador servidor offline — mantendo última tarifa salva.");
        atualizarBotaoColeta();
        return;
    }

    coletaEmAndamento = true;
    coletaConcluida = false;
    coletaRefSolicitadoMs = 0;

    btnColetarOmnibees.disabled = true;
    btnColetarOmnibees.classList.add("girando");
    const rotuloOriginal = btnColetarOmnibees.innerHTML;
    btnColetarOmnibees.innerHTML = `<span class="icone-sync">↻</span> Consultando...`;

    try {
        atualizarStatusSincronizacao("carregando", "Enviando pedido para o computador...");

        const urlPedido = `${URL_API_TARIFARIO}?acao=solicitar_coleta&t=${Date.now()}`;
        const resposta = await fetch(urlPedido);
        if (!resposta.ok) throw new Error("Falha ao enviar pedido ao Apps Script.");

        const retorno = await resposta.json();
        if (retorno.vigia) {
            atualizarInterfaceVigia(retorno.vigia);
        }

        if (!retorno.ok) {
            if (retorno.status === "vigia_offline") {
                atualizarInterfaceVigia(retorno.vigia || { online: false, ultimo_ping_ms: 0 });
                atualizarStatusSincronizacao(
                    "erro",
                    "Computador servidor offline — mantendo última tarifa salva."
                );
                return;
            }
            throw new Error(retorno.erro || "O Apps Script recusou o pedido de coleta.");
        }

        coletaRefSolicitadoMs = Number(retorno.solicitado_em || Date.now());
        const inicioEspera = Date.now();

        if (retorno.status === "ja_solicitado") {
            atualizarStatusSincronizacao("carregando", "Já há coleta em andamento. Aguardando Omnibees...");
        } else {
            atualizarStatusSincronizacao("carregando", "Pedido enviado. Aguardando computador servidor...");
        }

        while ((Date.now() - inicioEspera) < TEMPO_MAX_COLETA_MS) {
            await aguardar(INTERVALO_POLLING_COLETA_MS);

            const seg = Math.round((Date.now() - inicioEspera) / 1000);
            if (!coletaConcluida) {
                atualizarStatusSincronizacao("carregando", `Consultando Omnibees... (${seg}s)`);
                await carregarTarifario(false);
            }

            if (coletaConcluida) {
                const infoNova = tarifaHoje?.atualizado_em ? ` • Omnibees: ${tarifaHoje.atualizado_em}` : "";
                atualizarStatusSincronizacao("online", `Nova coleta concluída às ${obterHoraAtual()}${infoNova}`);
                return;
            }

            if (statusVigiaAtual && statusVigiaAtual.online === false) {
                const fallbackInfo = tarifaHoje?.atualizado_em ? ` (última: ${tarifaHoje.atualizado_em})` : "";
                atualizarStatusSincronizacao(
                    "erro",
                    `Computador servidor ficou offline antes de concluir${fallbackInfo}.`
                );
                return;
            }
        }

        const fallbackInfo = tarifaHoje?.atualizado_em ? ` (última: ${tarifaHoje.atualizado_em})` : "";
        atualizarStatusSincronizacao(
            "erro",
            `Sem resposta do computador servidor${fallbackInfo} — mantendo última tarifa salva.`
        );
    } catch (erro) {
        atualizarStatusSincronizacao("erro", "Não foi possível acionar a coleta na Omnibees.");
        console.error(erro);
    } finally {
        coletaEmAndamento = false;
        coletaConcluida = false;
        btnColetarOmnibees.classList.remove("girando");
        btnColetarOmnibees.innerHTML = rotuloOriginal;
        atualizarBotaoColeta();
    }
}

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

// ==========================================
// LÓGICA ABA 1: UPSELL & PAX
// ==========================================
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

    const opcaoSelecionada = selectDestino.selectedOptions[0];
    if (opcaoSelecionada && opcaoSelecionada.disabled) {
        selectDestino.value = "";
    }
}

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

    document.getElementById("btn-copiar").addEventListener("click", () => {
        const textoResumo = [
            `*Simulação de Alteração (${nomesEstacao[estacao]})*`,
            ...linhasTextoCopia,
            diarias > 1 ? `Período: ${diarias} diárias (${formatarMoeda(subtotalDiaria)}/diária)` : null,
            `*Total a cobrar: ${formatarMoeda(totalGeral)}*`
        ].filter(Boolean).join("\n");

        copiarTexto(textoResumo, document.getElementById("btn-copiar"));
    });
}

// ==========================================
// LÓGICA ABA 2: EARLY CHECK-IN / LATE CHECK-OUT
// ==========================================
function atualizarOpcoesFaixaHorario() {
    const tipo = document.querySelector('input[name="tipo-horario"]:checked')?.value || "early";
    const indiceAtual = selectFaixaHorario.selectedIndex >= 0 ? selectFaixaHorario.selectedIndex : 1;
    const opcoes = regrasHorarios[tipo];

    selectFaixaHorario.innerHTML = opcoes.map((op, idx) =>
        `<option value="${idx}">${op.rotulo}</option>`
    ).join("");

    selectFaixaHorario.selectedIndex = Math.min(indiceAtual, opcoes.length - 1);
}

function preencherDiariaAutomaticaHorario() {
    const cat = selectAptoHorario.value;
    if (!cat || diariaEditadaManualmente) return;

    const valorOmnibees = tarifaHoje?.categorias?.[cat];
    const estacaoAtiva = document.querySelector('input[name="estacao"]:checked')?.value || "baixa";
    const valorBalcao = valoresBase?.[estacaoAtiva]?.[cat];

    if (valorOmnibees !== null && valorOmnibees !== undefined) {
        inputValorDiariaHoje.value = valorOmnibees;
        const seloTempo = tarifaHoje.atualizado_em ? ` (atualizada em ${tarifaHoje.atualizado_em})` : "";
        dicaOrigemTarifa.textContent = `✓ Tarifa dinâmica Omnibees disponível hoje${seloTempo}`;
        dicaOrigemTarifa.className = "dica-campo omnibees-ok";
        btnRestaurarOmnibees.hidden = true;
    } else if (valorBalcao !== undefined) {
        inputValorDiariaHoje.value = valorBalcao;
        dicaOrigemTarifa.textContent = `⚠ Categoria indisponível na Omnibees hoje — usando tarifa balcão (${nomesEstacao[estacaoAtiva]})`;
        dicaOrigemTarifa.className = "dica-campo omnibees-fallback";
        btnRestaurarOmnibees.hidden = true;
    } else {
        inputValorDiariaHoje.value = "";
        dicaOrigemTarifa.textContent = "Informe o valor da diária manualmente.";
        dicaOrigemTarifa.className = "dica-campo";
        btnRestaurarOmnibees.hidden = true;
    }
}

function calcularHorario() {
    const tipo = document.querySelector('input[name="tipo-horario"]:checked')?.value || "early";
    const cat = selectAptoHorario.value;
    const idxFaixa = Number(selectFaixaHorario.value) || 0;
    const regra = regrasHorarios[tipo][idxFaixa];
    const diariaBase = Number(inputValorDiariaHoje.value) || 0;

    if (!cat) {
        painelResultadoHorario.className = "resultado-box neutro";
        resultadoHorarioConteudo.innerHTML = "<p>Selecione a categoria e o horário para calcular.</p>";
        return;
    }

    const tituloTipo = tipo === "early" ? "Early Check-in" : "Late Check-out";
    const valorCobrar = diariaBase * regra.fator;
    const ehCortesia = regra.fator === 0;

    if (!ehCortesia && diariaBase <= 0) {
        painelResultadoHorario.className = "resultado-box erro";
        resultadoHorarioConteudo.innerHTML = `
            <div class="erro-titulo">Diária base não informada</div>
            <div class="erro-desc">Digite o valor da diária do dia acima para calcular os ${regra.fator * 100}%.</div>
        `;
        return;
    }

    painelResultadoHorario.className = `resultado-box ${ehCortesia ? "cortesia" : "sucesso"}`;

    const textoValorPrincipal = ehCortesia ? "Cortesia" : formatarMoeda(valorCobrar);
    const subtituloValor = ehCortesia
        ? "Sujeito à disponibilidade no dia"
        : `${regra.fator * 100}% sobre a diária de ${formatarMoeda(diariaBase)}`;

    resultadoHorarioConteudo.innerHTML = `
        <div class="resultado-topo">
            <div>
                <div class="resultado-rotulo">${tituloTipo}</div>
                <div class="resultado-valor-principal">${textoValorPrincipal}</div>
                <div class="resultado-diaria-sub">${subtituloValor}</div>
            </div>
            <button type="button" id="btn-copiar-horario" class="btn-copiar">Copiar resumo</button>
        </div>

        <div class="resultado-badges">
            <span class="badge">${nomesCategorias[cat]}</span>
            <span class="badge">${regra.curto}</span>
            <span class="badge">${ehCortesia ? "Cortesia" : `${regra.fator * 100}% da diária`}</span>
        </div>

        <div class="detalhamento-lista">
            <div class="detalhe-linha">
                <div class="detalhe-info">
                    <span>Diária base de referência</span>
                    <span class="detalhe-tag">${cat.toUpperCase()}</span>
                </div>
                <span class="detalhe-valor">${formatarMoeda(diariaBase)}</span>
            </div>
            <div class="detalhe-linha">
                <div class="detalhe-info">
                    <span>Regra aplicada (${regra.curto})</span>
                </div>
                <span class="detalhe-valor">${ehCortesia ? "Isento (disponibilidade)" : `${regra.fator * 100}%`}</span>
            </div>
        </div>
    `;

    document.getElementById("btn-copiar-horario").addEventListener("click", () => {
        const textoResumo = [
            `*Simulação de ${tituloTipo}*`,
            `• Categoria: ${nomesCategorias[cat]}`,
            `• Horário: ${regra.curto}`,
            ehCortesia
                ? `• Condição: Cortesia mediante disponibilidade`
                : `• Cálculo: ${regra.fator * 100}% de ${formatarMoeda(diariaBase)}`,
            `*Valor a cobrar: ${textoValorPrincipal}*`
        ].join("\n");

        copiarTexto(textoResumo, document.getElementById("btn-copiar-horario"));
    });
}

function copiarTexto(texto, botao) {
    navigator.clipboard.writeText(texto).then(() => {
        const original = botao.textContent;
        botao.textContent = "Copiado!";
        setTimeout(() => {
            botao.textContent = original;
        }, 1800);
    });
}

// Eventos Aba 1
btnLimpar.addEventListener("click", () => {
    formulario.reset();
    calcular();
});
formulario.addEventListener("input", calcular);
formulario.addEventListener("change", calcular);

// Eventos Aba 2
document.querySelectorAll('input[name="tipo-horario"]').forEach(radio => {
    radio.addEventListener("change", () => {
        atualizarOpcoesFaixaHorario();
        calcularHorario();
    });
});

selectAptoHorario.addEventListener("change", () => {
    diariaEditadaManualmente = false;
    preencherDiariaAutomaticaHorario();
    calcularHorario();
});

selectFaixaHorario.addEventListener("change", calcularHorario);

inputValorDiariaHoje.addEventListener("input", () => {
    diariaEditadaManualmente = true;
    dicaOrigemTarifa.textContent = "Valor editado manualmente pelo atendente.";
    dicaOrigemTarifa.className = "dica-campo";
    btnRestaurarOmnibees.hidden = false;
    calcularHorario();
});

btnRestaurarOmnibees.addEventListener("click", () => {
    diariaEditadaManualmente = false;
    preencherDiariaAutomaticaHorario();
    calcularHorario();
});

btnLimparHorario.addEventListener("click", () => {
    formHorarios.reset();
    diariaEditadaManualmente = false;
    atualizarOpcoesFaixaHorario();
    dicaOrigemTarifa.textContent = "Selecione uma categoria para puxar a tarifa disponível hoje.";
    dicaOrigemTarifa.className = "dica-campo";
    btnRestaurarOmnibees.hidden = true;
    calcularHorario();
});

// Sincronização e Coleta Remota
btnAtualizar.addEventListener("click", () => {
    carregarTarifario(true);
});

btnColetarOmnibees.addEventListener("click", () => {
    solicitarColetaOmnibees();
});

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
        carregarTarifario();
    }
});

// Inicialização
atualizarOpcoesFaixaHorario();
atualizarBotaoColeta();
carregarTarifario();
setInterval(verificarStatusVigia, INTERVALO_STATUS_VIGIA_MS);