/**
 * Levantamento de custo, leitura do PDF, portas e lançamento.
 * Só declarações (funções e constantes); o que roda ao abrir a página fica em app.js.
 */
function formatBr() {
  return window.DemandasFormatBr || {};
}

function parseNumBrInput(raw) {
  const fn = formatBr().parseNumberBr;
  if (!fn) {
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : "";
  }
  return fn(raw);
}

function setCustoInputVal(id, val) {
  const el = document.getElementById(id);
  if (!el) return;
  if (val === "" || val == null) {
    el.value = "";
    return;
  }
  if (el.classList.contains("input-br-percent")) {
    el.value = formatBr().formatPercentBr ? formatBr().formatPercentBr(val) : val;
  } else if (el.classList.contains("input-br-money")) {
    el.value = formatBr().formatMoneyBr ? formatBr().formatMoneyBr(val) : val;
  } else if (el.classList.contains("input-br-int")) {
    el.value = formatBr().formatIntegerBr ? formatBr().formatIntegerBr(val) : val;
  } else {
    el.value = val;
  }
}

function formatInputBrOnBlur(el) {
  if (!el) return;
  const raw = el.value;
  if (raw.trim() === "") {
    el.value = "";
    return;
  }
  const n = parseNumBrInput(raw);
  if (n === "") {
    el.value = "";
    return;
  }
  if (el.classList.contains("input-br-percent")) {
    el.value = formatBr().formatPercentBr(n);
  } else if (el.classList.contains("input-br-money")) {
    el.value = formatBr().formatMoneyBr(n);
  } else if (el.classList.contains("input-br-int")) {
    el.value = formatBr().formatIntegerBr(n);
  }
}

function bindCustoNumberFormatting() {
  const onBlur = (e) => formatInputBrOnBlur(e.target);
  document.querySelectorAll(".input-br-money, .input-br-int").forEach((el) => {
    if (el.readOnly) return;
    el.addEventListener("blur", onBlur);
  });
  document.querySelectorAll(".lancamento-metragem").forEach((el) => {
    el.removeEventListener("blur", onBlur);
    el.addEventListener("blur", onBlur);
  });
}

function applyCustoToForm(custoRaw) {
  const c = normalizeCusto(custoRaw);
  document.getElementById("demTemLevantamento").value = c.temLevantamento ? "sim" : "nao";
  setCustoInputVal("custoValorProjeto", c.valorProjeto);
  document.getElementById("demTemPortas").value = c.temPortas ? "sim" : "nao";
  setCustoInputVal("custoQtdCasas", c.qtdCasas);
  setCustoInputVal("custoQtdPortasAtual", c.qtdPortasAtual);
  setCustoInputVal("custoQtdNovasPortas", c.qtdNovasPortas);
  setCustoInputVal("custoValorPorPortaNova", c.valorPorPortaNova);
  document.getElementById("demTemLancamento").value = c.temLancamento ? "sim" : "nao";
  editingLancamentoCabos = JSON.parse(JSON.stringify(c.lancamento?.cabos || []));
  const selExec = document.getElementById("custoExecucao");
  if (selExec) selExec.value = normalizeExecucaoCusto(c.execucao);
  const elCustoReg = document.getElementById("custoExecucaoRegional");
  const elCustoTer = document.getElementById("custoExecucaoTerceirizada");
  if (elCustoReg) setCustoInputVal("custoExecucaoRegional", c.custoRegional === "" ? "" : c.custoRegional);
  if (elCustoTer) setCustoInputVal("custoExecucaoTerceirizada", c.custoTerceirizada === "" ? "" : c.custoTerceirizada);
  toggleExecucaoCustoFields();
  toggleCustoFields();
  if (c.temLevantamento) {
    recalcCustoValores();
    recalcPenetracaoPortas();
    recalcValorPorPortaNova();
    renderLancamentoCabos();
  } else {
    editingLancamentoCabos = [];
    for (const id of [
      "custoValorProjeto",
      "custoValor5",
      "custoValorFinal",
      "custoQtdCasas",
      "custoQtdPortasAtual",
      "custoQtdNovasPortas",
      "custoPenetracaoAtual",
      "custoNovaPenetracao",
      "custoValorPorPortaNova",
      "custoTotalMetragem",
      "custoExecucaoRegional",
      "custoExecucaoTerceirizada",
    ]) {
      const el = document.getElementById(id);
      if (el) el.value = "";
    }
    const list = document.getElementById("lancamentoCabosList");
    if (list) list.innerHTML = "";
    togglePortasFields();
    toggleLancamentoFields();
  }
}

/** Itens revisáveis do PDF (um por linha da revisão), na ordem em que aparecem. */
function pdfItensRevisao(parsed) {
  const v = parsed?.values || {};
  const ev = parsed?.evidencias || {};
  const tem = (k) => v[k] !== "" && v[k] != null;
  const itens = [];
  const add = (chave, rotulo, valorTxt, trecho) => itens.push({ chave, rotulo, valorTxt, trecho: trecho || "" });
  if (tem("valorProjeto")) add("valorProjeto", "Valor do projeto (CAPEX)", `R$ ${pdfPreviewValor("valorProjeto", v.valorProjeto)}`, ev.valorProjeto);
  if (tem("qtdNovasPortas")) add("qtdNovasPortas", "Portas estimadas (novas)", pdfPreviewValor("qtdNovasPortas", v.qtdNovasPortas), ev.qtdNovasPortas);
  if (tem("qtdCasas")) add("qtdCasas", "Casas (HP)", pdfPreviewValor("qtdCasas", v.qtdCasas), ev.qtdCasas);
  if (tem("qtdPortasAtual")) add("qtdPortasAtual", "Portas existentes (HC)", pdfPreviewValor("qtdPortasAtual", v.qtdPortasAtual), ev.qtdPortasAtual);
  if (v.execucao) {
    const custos = [
      tem("custoRegional") ? `Regional R$ ${pdfPreviewValor("custoRegional", v.custoRegional)}` : "",
      tem("custoTerceirizada") ? `Terceirizada R$ ${pdfPreviewValor("custoTerceirizada", v.custoTerceirizada)}` : "",
    ].filter(Boolean);
    add("execucao", "Execução", [v.execucao, ...custos].join(" · "), ev.execucao);
  }
  for (const c of parsed?.cabos || []) {
    add(`cabo:${c.tipo}`, `Cabo ${c.tipo}`, `${pdfPreviewValor("qtdCasas", c.metragem)} m`, ev.cabos?.[c.tipo]);
  }
  return itens;
}

/** Campos que o PDF padrão costuma ter mas não foram encontrados (para preencher à mão). */
function pdfCamposNaoEncontrados(parsed) {
  const v = parsed?.values || {};
  const falta = [];
  if (v.valorProjeto === "" || v.valorProjeto == null) falta.push("Valor do projeto (CAPEX)");
  if (v.qtdNovasPortas === "" || v.qtdNovasPortas == null) falta.push("Portas estimadas");
  if (v.qtdCasas === "" || v.qtdCasas == null) falta.push("Casas (HP)");
  if (v.qtdPortasAtual === "" || v.qtdPortasAtual == null) falta.push("Portas existentes (HC)");
  if (!v.execucao) falta.push("Execução (mão de obra)");
  if (!parsed?.cabos?.length) falta.push("Cabos do lançamento");
  return falta;
}

/**
 * Leitura de PDF esperando confirmação: { nome, parsed, selecao, custoAntes }. Fica só na memória, sem o arquivo:
 * o PDF é lido, preenche os campos de custo e é descartado. Nada dele vai para o projeto nem para a nuvem.
 */
let pdfLeitura = null;
/** Muda ao abrir ou fechar um projeto: uma leitura demorada não pode preencher outro projeto. */
let pdfLeituraVez = 0;

const PDF_CHAVES_PORTAS = ["qtdNovasPortas", "qtdCasas", "qtdPortasAtual"];

function encerrarLeituraPdf() {
  pdfLeitura = null;
  pdfLeituraVez += 1;
  renderPdfLeitura();
}

/** Custo com um item do PDF preenchido (marcado) ou de volta ao valor de antes da leitura (desmarcado). */
function custoComItemDoPdf(custo, chave) {
  const { parsed, selecao, custoAntes } = pdfLeitura;
  const v = parsed.values || {};
  const marcado = selecao.has(chave);
  const valor = (campo) => (marcado ? v[campo] : custoAntes[campo]) ?? "";
  const novo = { ...custo, temLevantamento: true };
  if (chave === "valorProjeto") {
    novo.valorProjeto = valor("valorProjeto");
  } else if (chave === "execucao") {
    novo.execucao = normalizeExecucaoCusto(marcado ? v.execucao : custoAntes.execucao);
    novo.custoRegional = valor("custoRegional");
    novo.custoTerceirizada = valor("custoTerceirizada");
  } else if (PDF_CHAVES_PORTAS.includes(chave)) {
    novo[chave] = valor(chave);
    novo.temPortas = !!custoAntes.temPortas || PDF_CHAVES_PORTAS.some((k) => selecao.has(k));
  } else if (chave.startsWith("cabo:")) {
    const doPdf = (parsed.cabos || []).filter((c) => selecao.has(`cabo:${c.tipo}`));
    const antes = custoAntes.lancamento?.cabos || [];
    const agora = custo.lancamento?.cabos || [];
    novo.temLancamento = doPdf.length ? true : !!custoAntes.temLancamento;
    // O PDF não traz a especificação: aproveita a que já estava no cabo do mesmo tipo.
    const espec = (tipo) => agora.find((c) => c.tipo === tipo && c.espec)?.espec || antes.find((c) => c.tipo === tipo && c.espec)?.espec || "";
    novo.lancamento = { cabos: doPdf.length ? doPdf.map((c) => ({ id: uid(), tipo: c.tipo, espec: espec(c.tipo), metragem: c.metragem })) : antes };
  }
  return novo;
}

/** Leva para o formulário só os itens pedidos: o que a pessoa digitou nos outros campos fica como está. */
function preencherItensDoPdf(chaves) {
  applyCustoToForm(chaves.reduce(custoComItemDoPdf, readCustoFromForm()));
}

function confirmarLeituraPdf() {
  if (!pdfLeitura?.selecao.size) return;
  encerrarLeituraPdf();
  toast("Dados confirmados e PDF descartado — salve o projeto para gravar");
}

function cancelarLeituraPdf({ avisar = true } = {}) {
  if (!pdfLeitura) return;
  pdfLeitura.selecao.clear();
  preencherItensDoPdf(pdfItensRevisao(pdfLeitura.parsed).map((it) => it.chave));
  encerrarLeituraPdf();
  if (avisar) toast("Leitura cancelada — os campos voltaram ao que eram");
}

function pdfPreviewValor(k, val) {
  if (k.startsWith("penetracao") || k === "novaPenetracao") {
    return formatBr().formatPercentBr ? formatBr().formatPercentBr(val) : String(val);
  }
  if (k.startsWith("valor") || k.startsWith("custo")) {
    return formatBr().formatMoneyBr ? formatBr().formatMoneyBr(val) : String(val);
  }
  if (k.startsWith("qtd") || k === "totalMetragem") {
    return formatBr().formatIntegerBr ? formatBr().formatIntegerBr(val) : String(val);
  }
  return String(val);
}

function setPdfPickLabel(text) {
  const label = document.getElementById("demPdfPickLabel");
  if (label) label.textContent = text;
}

function renderPdfLeitura() {
  const wrap = document.getElementById("demPdfPreview");
  if (!wrap) return;
  if (!pdfLeitura) {
    wrap.hidden = true;
    wrap.innerHTML = "";
    setPdfPickLabel("Preencher com PDF");
    return;
  }
  setPdfPickLabel("Ler outro PDF");
  wrap.hidden = false;

  const { nome, parsed, selecao } = pdfLeitura;
  const itens = pdfItensRevisao(parsed);
  const faltando = pdfCamposNaoEncontrados(parsed);
  const rotuloConfirmar = () => `✓ Confirmar ${selecao.size} campo(s)`;

  wrap.innerHTML =
    `<div class="pdf-custo-preview__file"><span class="pdf-custo-preview__name">${escapeHtml(nome)}</span></div>` +
    (parsed.warnings || []).map((w) => `<p class="pdf-custo-preview__warn">${escapeHtml(w)}</p>`).join("") +
    `<p class="pdf-rev__intro"><strong>Já preenchi os campos marcados. Confira e confirme.</strong> ` +
    `Ao desmarcar, o campo volta ao valor de antes.</p>` +
    `<ul class="pdf-rev">${itens
      .map(
        (it) =>
          `<li class="pdf-rev__item${it.trecho ? "" : " is-sem-trecho"}">` +
          `<label class="pdf-rev__linha"><input type="checkbox" data-pdf-sel="${escapeHtml(it.chave)}"${selecao.has(it.chave) ? " checked" : ""} />` +
          `<span class="pdf-rev__rotulo">${escapeHtml(it.rotulo)}</span><strong class="pdf-rev__valor">${escapeHtml(it.valorTxt)}</strong></label>` +
          (it.trecho
            ? `<q class="pdf-rev__trecho" title="Trecho do PDF">${escapeHtml(it.trecho)}</q>`
            : `<span class="pdf-rev__alerta">⚠ Não localizei a linha do PDF com este valor — confira antes de marcar.</span>`) +
          `</li>`,
      )
      .join("")}</ul>` +
    (faltando.length
      ? `<p class="pdf-rev__faltando"><strong>Não encontrados no PDF</strong> (preencha à mão se houver): ${escapeHtml(faltando.join(" · "))}</p>`
      : "") +
    `<div class="pdf-rev__acoes">` +
    `<button type="button" class="btn btn--primary btn--sm" id="btnPdfConfirmar"${selecao.size ? "" : " disabled"}>${rotuloConfirmar()}</button>` +
    `<button type="button" class="btn btn--ghost btn--sm" id="btnPdfCancelar">Cancelar leitura</button>` +
    `</div>`;

  wrap.querySelectorAll("[data-pdf-sel]").forEach((cb) => {
    cb.addEventListener("change", () => {
      if (cb.checked) selecao.add(cb.dataset.pdfSel);
      else selecao.delete(cb.dataset.pdfSel);
      preencherItensDoPdf([cb.dataset.pdfSel]);
      const btn = document.getElementById("btnPdfConfirmar");
      btn.textContent = rotuloConfirmar();
      btn.disabled = !selecao.size;
    });
  });
  document.getElementById("btnPdfConfirmar").addEventListener("click", confirmarLeituraPdf);
  document.getElementById("btnPdfCancelar").addEventListener("click", () => cancelarLeituraPdf());
}

/** Lê o PDF no próprio navegador, preenche os campos e pede confirmação. O arquivo não é guardado em lugar nenhum. */
async function handleDemPdfUpload(file) {
  const api = window.DemandasPdfCusto;
  if (!api) {
    toast("Módulo de PDF não carregou. Recarregue com Ctrl+F5.");
    return;
  }
  if (file.size > 12 * 1024 * 1024) {
    toast("PDF muito grande (máx. 12 MB)");
    return;
  }
  cancelarLeituraPdf({ avisar: false }); // outro PDF por cima: antes, desfaz o que o anterior preencheu
  const vez = ++pdfLeituraVez;
  const preview = document.getElementById("demPdfPreview");
  if (preview) {
    preview.hidden = false;
    preview.innerHTML = '<p class="muted small">Lendo PDF…</p>';
  }
  let parsed;
  try {
    parsed = api.parseCustoText(await api.extractTextFromPdfFile(file));
  } catch (e) {
    if (vez !== pdfLeituraVez) return;
    DemandasLog.erro("Ler PDF do levantamento", e);
    encerrarLeituraPdf();
    toast(e.message || "Não foi possível ler o PDF");
    return;
  }
  if (vez !== pdfLeituraVez) return; // o projeto foi fechado ou trocado enquanto lia
  const itens = pdfItensRevisao(parsed);
  if (!itens.length) {
    encerrarLeituraPdf();
    toast("Nenhum campo reconhecido no PDF — preencha à mão");
    return;
  }
  // Começa marcando só o que tem um trecho do PDF que comprove o valor.
  const selecao = new Set(itens.filter((it) => it.trecho).map((it) => it.chave));
  pdfLeitura = { nome: file.name, parsed, selecao, custoAntes: readCustoFromForm() };
  preencherItensDoPdf([...selecao]);
  renderPdfLeitura();
  const semTrecho = itens.length - selecao.size;
  toast(`${selecao.size} campo(s) preenchido(s)${semTrecho ? ` · ${semTrecho} para conferir` : ""} — confira e confirme`);
}

function togglePortasFields() {
  const tem = document.getElementById("demTemPortas").value === "sim";
  const det = document.getElementById("portasDetalhes");
  if (det) det.classList.toggle("is-hidden", !tem);
  if (tem) recalcPenetracaoPortas();
}

function toggleLancamentoFields() {
  const tem = document.getElementById("demTemLancamento").value === "sim";
  const det = document.getElementById("lancamentoDetalhes");
  if (det) det.classList.toggle("is-hidden", !tem);
  if (tem && !editingLancamentoCabos.length) {
    editingLancamentoCabos = [{ id: uid(), tipo: TIPOS_CABO[0], espec: "", metragem: "" }];
    renderLancamentoCabos();
  }
}

function toggleExecucaoCustoFields() {
  const execucao = readCustoExecucaoFromForm();
  const naoAplica = execucao === CUSTO_EXECUCAO_NAO_APLICA;
  const showRegional = !naoAplica && (execucao === "Regional" || execucao === "Regional + Terceirizada");
  const showTerceirizada = !naoAplica && (execucao === "Terceirizada" || execucao === "Regional + Terceirizada");
  const wrapReg = document.getElementById("execucaoCustoRegionalWrap");
  const wrapTer = document.getElementById("execucaoCustoTerceirizadaWrap");
  const det = document.getElementById("execucaoCustosDetalhes");
  if (det) {
    det.classList.toggle("is-hidden", naoAplica);
    det.hidden = naoAplica;
    det.classList.toggle("execucao-custos--duplo", showRegional && showTerceirizada);
  }
  if (wrapReg) {
    wrapReg.classList.toggle("is-hidden", !showRegional);
    wrapReg.hidden = !showRegional;
  }
  if (wrapTer) {
    wrapTer.classList.toggle("is-hidden", !showTerceirizada);
    wrapTer.hidden = !showTerceirizada;
  }
}

function toggleCustoFields() {
  const tem = document.getElementById("demTemLevantamento").value === "sim";
  const det = document.getElementById("custoDetalhes");
  if (det) det.classList.toggle("is-hidden", !tem);
  toggleExecucaoCustoFields();
  togglePortasFields();
  toggleLancamentoFields();
}

function syncLancamentoCabosFromDom() {
  editingLancamentoCabos = readLancamentoCabosFromDom();
}

function readLancamentoCabosFromDom() {
  const rows = [];
  document.querySelectorAll("#lancamentoCabosList .lancamento-row").forEach((row) => {
    const tipo = row.querySelector(".lancamento-tipo")?.value;
    const espec = row.querySelector(".lancamento-espec")?.value;
    const raw = row.querySelector(".lancamento-metragem")?.value;
    const parsed = raw === "" ? "" : parseNumBrInput(raw);
    const metragem = parsed === "" ? "" : Number(parsed);
    rows.push({
      id: row.dataset.id || uid(),
      tipo: TIPOS_CABO.includes(tipo) ? tipo : TIPOS_CABO[0],
      espec: normalizeEspecCabo(espec),
      metragem: Number.isFinite(metragem) ? metragem : "",
    });
  });
  return rows;
}

function recalcTotalMetragem() {
  const el = document.getElementById("custoTotalMetragem");
  if (!el) return;
  const total = sumMetragemCabos(readLancamentoCabosFromDom());
  el.value = total === "" ? "" : formatBr().formatIntegerBr?.(total) ?? total;
}

function renderLancamentoCabos() {
  const list = document.getElementById("lancamentoCabosList");
  if (!list) return;
  if (document.getElementById("demTemLancamento")?.value === "sim" && editingLancamentoCabos.length === 0) {
    editingLancamentoCabos = [{ id: uid(), tipo: TIPOS_CABO[0], espec: "", metragem: "" }];
  }
  list.innerHTML = "";
  const opts = TIPOS_CABO.map((t) => `<option value="${t}">${t}</option>`).join("");
  const optsEspec = `<option value="">Não informada</option>` + ESPECS_CABO.map((t) => `<option value="${t}">${t}</option>`).join("");

  editingLancamentoCabos.forEach((cabo, idx) => {
    const row = document.createElement("div");
    row.className = "lancamento-row";
    row.dataset.id = cabo.id;
    row.innerHTML = `
      <label class="field field--compact">
        <span>Tipo do cabo</span>
        <select class="lancamento-tipo">${opts}</select>
      </label>
      <label class="field field--compact">
        <span>Especificação</span>
        <select class="lancamento-espec">${optsEspec}</select>
      </label>
      <label class="field field--compact">
        <span>Metragem (m)</span>
        <input type="text" inputmode="decimal" class="lancamento-metragem input-br-int" placeholder="0" autocomplete="off" />
      </label>
      <button type="button" class="icon-btn lancamento-remove" aria-label="Remover cabo">×</button>
    `;
    row.querySelector(".lancamento-tipo").value = TIPOS_CABO.includes(cabo.tipo) ? cabo.tipo : TIPOS_CABO[0];
    row.querySelector(".lancamento-espec").value = normalizeEspecCabo(cabo.espec);
    const elMet = row.querySelector(".lancamento-metragem");
    elMet.value =
      cabo.metragem === "" ? "" : formatBr().formatIntegerBr?.(cabo.metragem) ?? cabo.metragem;
    elMet.addEventListener("blur", () => formatInputBrOnBlur(elMet));

    row.querySelector(".lancamento-tipo").addEventListener("change", () => {
      syncLancamentoCabosFromDom();
    });
    row.querySelector(".lancamento-espec").addEventListener("change", () => {
      syncLancamentoCabosFromDom();
    });
    row.querySelector(".lancamento-metragem").addEventListener("input", recalcTotalMetragem);
    row.querySelector(".lancamento-remove").addEventListener("click", () => {
      syncLancamentoCabosFromDom();
      editingLancamentoCabos = editingLancamentoCabos.filter((c) => c.id !== cabo.id);
      renderLancamentoCabos();
    });
    list.appendChild(row);
  });

  recalcTotalMetragem();
  bindCustoNumberFormatting();
}

function roundMoney(n) {
  return Math.round(n * 100) / 100;
}

function parseMoneyInput(id) {
  const el = document.getElementById(id);
  if (!el || el.value.trim() === "") return null;
  const n = parseNumBrInput(el.value);
  return n === "" ? null : n;
}

/** Recalcula 5% e valor final a partir do valor do projeto (não digitáveis). */
function recalcCustoValores() {
  const el5 = document.getElementById("custoValor5");
  const elFinal = document.getElementById("custoValorFinal");
  const projeto = parseMoneyInput("custoValorProjeto");

  if (projeto != null) {
    const cinco = roundMoney(projeto * 0.05);
    if (el5) el5.value = formatBr().formatMoneyBr?.(cinco) ?? cinco;
    if (elFinal) elFinal.value = formatBr().formatMoneyBr?.(roundMoney(projeto + cinco)) ?? "";
  } else {
    if (el5) el5.value = "";
    if (elFinal) elFinal.value = "";
  }
  recalcValorPorPortaNova();
}

function recalcValorPorPortaNova() {
  const el = document.getElementById("custoValorPorPortaNova");
  if (!el || document.getElementById("demTemPortas").value !== "sim") return;
  const valorFinal = parseMoneyInput("custoValorFinal");
  const novas = parseNumBrInput(document.getElementById("custoQtdNovasPortas")?.value ?? "");
  const qtd = novas !== "" ? Number(novas) : null;
  if (valorFinal != null && qtd != null && qtd > 0) {
    const vpp = calcValorPorPortaNova(valorFinal, qtd);
    el.value = vpp === "" ? "" : formatBr().formatMoneyBr?.(vpp) ?? vpp;
  } else {
    el.value = "";
  }
}

function readCustoExecucaoFromForm() {
  return normalizeExecucaoCusto(document.getElementById("custoExecucao")?.value);
}

function readExecucaoCustosFromForm() {
  const num = (id) => {
    const v = document.getElementById(id)?.value;
    if (v === "" || v == null) return "";
    const n = parseNumBrInput(v);
    return n === "" ? "" : n;
  };
  return normalizeExecucaoCustos(
    {
      custoRegional: num("custoExecucaoRegional"),
      custoTerceirizada: num("custoExecucaoTerceirizada"),
    },
    readCustoExecucaoFromForm(),
  );
}

function readCustoFromForm() {
  const execucao = readCustoExecucaoFromForm();
  const execucaoCustos = readExecucaoCustosFromForm();
  const tem = document.getElementById("demTemLevantamento").value === "sim";
  if (!tem) return { ...emptyCusto(), execucao, ...execucaoCustos };
  const num = (id) => {
    const v = document.getElementById(id)?.value;
    if (v === "" || v == null) return "";
    const n = parseNumBrInput(v);
    return n === "" ? "" : n;
  };
  const valorProjeto = num("custoValorProjeto");
  const valor5 = valorProjeto !== "" ? roundMoney(valorProjeto * 0.05) : "";
  const valorFinal = valorProjeto !== "" ? roundMoney(valorProjeto * 1.05) : "";

  const temPortas = document.getElementById("demTemPortas").value === "sim";
  const qtdCasas = temPortas ? num("custoQtdCasas") : "";
  const qtdPortasAtual = temPortas ? num("custoQtdPortasAtual") : "";
  const qtdNovasPortas = temPortas ? num("custoQtdNovasPortas") : "";
  const penetracaoAtual = temPortas ? calcTaxaPenetracao(qtdPortasAtual, qtdCasas) : "";
  const portasTotais =
    temPortas && qtdPortasAtual !== ""
      ? Number(qtdPortasAtual) + (qtdNovasPortas !== "" ? Number(qtdNovasPortas) : 0)
      : "";
  const novaPenetracao = temPortas ? calcTaxaPenetracao(portasTotais, qtdCasas) : "";
  const valorPorPortaNova = temPortas ? calcValorPorPortaNova(valorFinal, qtdNovasPortas) : "";

  const temLancamento = document.getElementById("demTemLancamento").value === "sim";
  syncLancamentoCabosFromDom();
  const lancamento = temLancamento
    ? normalizeLancamento({ cabos: editingLancamentoCabos })
    : emptyLancamentoCusto();

  return {
    temLevantamento: true,
    temPortas,
    temLancamento,
    valorProjeto,
    valor5,
    valorFinal,
    ...(temPortas
      ? {
          qtdCasas,
          qtdPortasAtual,
          qtdNovasPortas,
          penetracaoAtual,
          novaPenetracao,
          valorPorPortaNova,
        }
      : emptyPortasCusto()),
    lancamento,
    execucao,
    ...execucaoCustos,
  };
}
