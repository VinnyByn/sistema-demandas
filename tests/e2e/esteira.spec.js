const { test, expect } = require("./app");

const cards = (page) => page.locator("#boardEsteira .card");

test("carrega a esteira com os projetos", async ({ app: { page } }) => {
  await expect(cards(page)).toHaveCount(4);
  await expect(page.locator("#boardEsteira .card", { hasText: "Rota IJA x SRS" })).toBeVisible();
});

test("ações em lote: seleciona, move de etapa e atribui projetista", async ({ app: { page } }) => {
  await page.click("#btnSelecionarCards");
  await expect(page.locator("#loteBarra")).toBeVisible();
  await page.locator('#boardEsteira .card[data-id="p1"]').click();
  await page.locator('#boardEsteira .card[data-id="p2"]').click();
  await expect(page.locator("#loteQtd")).toHaveText("2 projetos selecionados");
  await expect(page.locator("#modalDemanda")).not.toBeVisible();
  await page.selectOption("#loteStatus", "vistoria");
  await page.selectOption("#loteResponsavel", "Matheus");
  const r = await page.evaluate(() => ["p1", "p2"].map((id) => state.demandas.find((d) => d.id === id)).map((d) => [d.status, d.responsavel]));
  expect(r).toEqual([["vistoria", "Matheus"], ["vistoria", "Matheus"]]);
  await page.keyboard.press("Escape");
  await expect(page.locator("#loteBarra")).toBeHidden();
});

test("Minhas demandas e filtro salvo", async ({ app: { page } }) => {
  await page.click("#btnMinhasDemandas");
  await expect(cards(page)).toHaveCount(2);
  await page.click("#btnFiltrosSalvos");
  await page.fill("#filtroSalvoNome", "Meus projetos");
  await page.click("#btnSalvarFiltro");
  await page.click("#btnMinhasDemandas");
  await expect(cards(page)).toHaveCount(4);
  await page.click("#btnFiltrosSalvos");
  await page.locator("[data-fs-aplicar]", { hasText: "Meus projetos" }).click();
  await expect(cards(page)).toHaveCount(2);
  await expect(page.locator("#filtrosSalvosRotulo")).toHaveText("Meus projetos");
});

test("meta por etapa define quem está parado", async ({ app: { page } }) => {
  const parados = () => page.evaluate(() => state.demandas.filter(demandaParadaNaColuna).map((d) => d.id).sort());
  expect(await parados()).toEqual(["p1"]); // 10 dias em Projetos novos, meta padrão de 6
  await page.evaluate(() => {
    state.metasEtapa = { operacional: { novo: 0, custo: 3 } };
    renderBoard();
  });
  expect(await parados()).toEqual(["p3", "p4"]);
});

test("lixeira: move e desfaz", async ({ app: { page } }) => {
  await page.evaluate(() => moverDemandasParaLixeira(["p4"]));
  await expect(cards(page)).toHaveCount(3);
  await page.click("#toast .toast__acao");
  await expect(cards(page)).toHaveCount(4);
});

test("card: Concluir finaliza a atividade atual e move para a coluna configurada", async ({ app: { page } }) => {
  await page.evaluate(() => {
    const p1 = state.demandas.find((d) => d.id === "p1"); // em Projetos novos
    p1.checklist = [{ id: "a", name: "Desenho", who: "V", status: "andamento", moverPara: "vistoria" }];
    renderBoard();
  });
  const card = page.locator('#boardEsteira .card[data-id="p1"]');
  await card.hover();
  await expect(card.locator(".card__concluir")).toHaveText("✓ Concluir ▸");
  await card.locator(".card__concluir").click();
  await expect(page.locator("#modalDemanda")).not.toBeVisible();
  const r = await page.evaluate(() => {
    const d = state.demandas.find((x) => x.id === "p1");
    return { status: d.status, atividade: d.checklist[0].status };
  });
  expect(r).toEqual({ status: "vistoria", atividade: "concluida" });
  await expect(page.locator('.column[data-status="vistoria"] .card[data-id="p1"]')).toBeVisible();
});

test("coluna longa mostra 30 cards e o resto em 'Mostrar mais'", async ({ app: { page } }) => {
  await page.evaluate(() => {
    const muitos = Array.from({ length: 45 }, (_, i) => ({
      id: `m${i}`,
      titulo: `Projeto ${i}`,
      tipo: "Backbone",
      status: "custo",
      responsavel: "Vinicius",
      cidade: "Goiânia",
      dataChegada: "2026-10-01",
      descricao: "x",
    }));
    applyLoadedState({ demandas: muitos });
    renderBoard();
  });
  const col = page.locator('#boardEsteira .column[data-status="custo"]');
  await expect(col.locator(".card[data-id]")).toHaveCount(30);
  await col.locator(".column__mais").click();
  await expect(col.locator(".card[data-id]")).toHaveCount(45);
  await expect(col.locator(".column__mais")).toHaveCount(0);
});

test("bibliotecas pesadas não são baixadas na abertura", async ({ app: { page } }) => {
  const r = await page.evaluate(() => ({
    chart: [...document.scripts].some((s) => /chart\\.js|chart\\.umd/.test(s.src)),
    pdf: [...document.scripts].some((s) => /pdf\\.min\\.js/.test(s.src)),
  }));
  expect(r).toEqual({ chart: false, pdf: false });
  await page.evaluate(() => {
    const orig = window.carregarChartJs;
    window.__pediuChart = 0;
    window.carregarChartJs = () => (window.__pediuChart++, orig());
  });
  await page.click('[data-tab="dashboard"]');
  // Abrir o dashboard pede o Chart.js (o teste bloqueia a CDN; o dashboard continua funcionando sem gráficos).
  await expect.poll(() => page.evaluate(() => window.__pediuChart)).toBeGreaterThan(0);
  await expect(page.locator("#kpiGeral")).toContainText("Não atribuídas");
});

test("desfazer: arrastar card e Ctrl+Z volta para a coluna anterior", async ({ app: { page } }) => {
  await page.evaluate(() => handleDemandaDrop(state.demandas.find((d) => d.id === "p1"), "custo", BOARD_ATRIBUIDOS));
  await expect(page.locator("#toast")).toContainText("movido para");
  await expect(page.locator('.column[data-status="custo"] .card[data-id="p1"]')).toBeVisible();
  await page.locator("body").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("Control+z");
  await expect(page.locator('.column[data-status="novo"] .card[data-id="p1"]')).toBeVisible();
  const d = await page.evaluate(() => {
    const p = state.demandas.find((x) => x.id === "p1");
    return { status: p.status, hist: p.historicoStatus.length };
  });
  expect(d).toEqual({ status: "novo", hist: 1 });
});

test("desfazer: ação em lote volta todos os projetos", async ({ app: { page } }) => {
  await page.evaluate(() => {
    selecaoEsteira.ids = new Set(["p3", "p4"]);
    loteAtribuirProjetista("__none__");
  });
  expect(await page.evaluate(() => ["p3", "p4"].map((id) => state.demandas.find((d) => d.id === id).responsavel))).toEqual(["", ""]);
  await page.click("#toast .toast__acao");
  expect(await page.evaluate(() => ["p3", "p4"].map((id) => state.demandas.find((d) => d.id === id).responsavel))).toEqual([
    "Matheus",
    "Vinicius",
  ]);
});

test("desfazer: salvar projeto e excluir comentário", async ({ app: { page } }) => {
  await page.evaluate(() => {
    state.demandas.find((d) => d.id === "p1").cidade = "Betim - BET";
    openDemandaModal("p1");
  });
  await page.evaluate(() => {
    document.getElementById("demTitulo").value = "Rota trocada";
  });
  await page.click("#btnSalvarDemanda");
  await expect(page.locator("#toast")).toContainText("Demanda salva");
  await page.click("#toast .toast__acao");
  expect(await page.evaluate(() => state.demandas.find((d) => d.id === "p1").titulo)).toBe("Rota IJA x SRS");

  await page.evaluate(() => openDemandaModal("p1"));
  await page.fill("#demComentarioNovo", "primeiro");
  await page.keyboard.press("Control+Enter");
  await page.locator(".comment-del").first().click();
  expect(await page.evaluate(() => (state.demandas.find((d) => d.id === "p1").comentarios || []).length)).toBe(0);
  await page.click("#toast .toast__acao");
  expect(await page.evaluate(() => state.demandas.find((d) => d.id === "p1").comentarios.map((c) => c.texto))).toEqual(["primeiro"]);
  await expect(page.locator("#demComentariosList")).toContainText("primeiro");
});

test("cabeçalhos das colunas ficam da mesma altura, com ou sem avisos (atrasado, vencendo, parado)", async ({ app: { page } }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  // Coloca avisos numa coluna só: um projeto atrasado e outro vencendo, na mesma etapa.
  await page.evaluate(() => {
    const ds = state.demandas.filter((d) => inferLinhaEsteira(d) === activeEsteiraCanal).slice(0, 2);
    const etapa = ds[0].status;
    const hoje = new Date();
    const iso = (dias) => new Date(hoje.getTime() + dias * 864e5).toISOString().slice(0, 10);
    ds[0].dataFimPrevista = iso(-5);
    ds[1].status = etapa;
    ds[1].dataFimPrevista = iso(1);
    renderBoard();
  });
  const alturas = async () =>
    page.evaluate(() =>
      [...document.querySelectorAll("#panelEsteira .board .column")]
        .filter((c) => c.offsetParent)
        .map((c) => ({ h: Math.round(c.querySelector(".column__head").getBoundingClientRect().height), avisos: c.querySelector(".column__inds")?.textContent || "" })),
    );
  const cols = await alturas();
  expect(cols.some((c) => c.avisos)).toBe(true);
  expect(cols.some((c) => !c.avisos)).toBe(true);
  expect(new Set(cols.map((c) => c.h)).size).toBe(1);
  // Os avisos ficam numa linha só, sem quebrar.
  const linhas = await page.evaluate(() =>
    [...document.querySelectorAll(".column__inds")].filter((el) => el.textContent).map((el) => el.scrollHeight <= el.clientHeight + 1),
  );
  expect(linhas.every(Boolean)).toBe(true);
});

test("filtro com nome grande fica numa linha só, com «…», e a lista mostra o nome inteiro", async ({ app: { page } }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const suporta = await page.evaluate(() => window.listasSelecaoAtivas === true);
  test.skip(!suporta, "navegador sem lista estilizada confiável (usa a do sistema)");
  const longo = "Regional Norte de Minas Gerais e Vale do Jequitinhonha";
  const medir = () =>
    page.evaluate(() => {
      const s = document.getElementById("filterRegional");
      return {
        texto: s.querySelector("selectedcontent")?.textContent,
        escolhido: s.selectedOptions[0]?.textContent,
        quebra: s.scrollHeight > s.clientHeight + 1,
        chip: Math.round(s.closest(".filtro-chip").getBoundingClientRect().height),
      };
    });
  const antes = await medir();
  await page.evaluate((nome) => {
    // Preenche de novo (como o sistema faz) e escolhe o nome grande.
    REGIONAIS_ORDER.push(nome);
    REGIONAIS_CIDADES[nome] = [];
    fillFilterRegionalSelect();
    document.getElementById("filterRegional").value = nome;
  }, longo);
  await page.waitForFunction((nome) => document.querySelector("#filterRegional selectedcontent")?.textContent === nome, longo);
  const depois = await medir();
  expect(depois.quebra).toBe(false);
  expect(depois.chip).toBe(antes.chip);
  expect(depois.texto).toBe(depois.escolhido);
  await page.click("#filterRegional");
  await expect(page.locator("#filterRegional option", { hasText: longo })).toBeVisible();
  await page.keyboard.press("Escape");
  // Toda lista visível mostra o item que está escolhido (inclusive depois de mudar pelo código).
  await page.evaluate(() => (document.getElementById("filterTipo").selectedIndex = 1));
  const errados = await page.evaluate(() =>
    [...document.querySelectorAll("select")]
      .filter((s) => s.querySelector(":scope > button.sel-botao"))
      .filter((s) => s.querySelector("selectedcontent").textContent !== (s.selectedOptions[0]?.textContent || ""))
      .map((s) => s.id),
  );
  expect(errados).toEqual([]);
});

test("esteira: clicar e arrastar no espaço vazio rola para os lados; em cima do card não", async ({ app: { page } }) => {
  await page.setViewportSize({ width: 900, height: 800 });
  const board = page.locator("#boardEsteira");
  await expect(board.locator(".column").first()).toBeVisible();
  const pos = () => board.evaluate((b) => b.scrollLeft);
  expect(await board.evaluate((b) => b.scrollWidth > b.clientWidth)).toBe(true);

  // Arrasta pelo título de uma coluna (espaço vazio): a esteira anda para o lado.
  const titulo = board.locator(".column__title").first();
  const caixa = await titulo.boundingBox();
  await page.mouse.move(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
  await page.mouse.down();
  await page.mouse.move(caixa.x + caixa.width / 2 - 120, caixa.y + caixa.height / 2, { steps: 6 });
  await expect(board).toHaveClass(/is-arrastando/);
  await page.mouse.move(caixa.x + caixa.width / 2 - 260, caixa.y + caixa.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(board).not.toHaveClass(/is-arrastando/);
  const andou = await pos();
  expect(andou).toBeGreaterThan(200);
  await expect(page.locator("#modalDemanda")).toBeHidden();

  // Um clique comum (sem arrastar) não mexe.
  await page.mouse.click(caixa.x + caixa.width / 2, caixa.y + caixa.height / 2);
  expect(await pos()).toBe(andou);

  // Em cima de um card, o arraste é do card (mudar de coluna), não da esteira.
  await board.evaluate((b) => (b.scrollLeft = 0));
  const card = board.locator(".card").first();
  const c = await card.boundingBox();
  await page.mouse.move(c.x + 20, c.y + 20);
  await page.mouse.down();
  await page.mouse.move(c.x - 150, c.y + 20, { steps: 6 });
  await expect(board).not.toHaveClass(/is-arrastando/);
  await page.mouse.up();
});

test("esteira cabe na tela: a barra de rolagem lateral fica à vista sem descer a página, mesmo com zoom", async ({ app: { page } }) => {
  // Muitos projetos por coluna: antes as colunas passavam da janela e a barra lateral ficava abaixo da tela.
  await page.evaluate(() => {
    const base = state.demandas[0];
    const extras = Array.from({ length: 30 }, (_, i) => ({ ...base, id: `alto${i}`, titulo: `Projeto alto ${i}`, status: ["novo", "analise", "vistoria"][i % 3] }));
    applyLoadedState({ demandas: [...state.demandas, ...extras] });
    renderBoard();
  });
  const medir = () =>
    page.evaluate(() => {
      const b = document.getElementById("boardEsteira");
      return { pagina: document.documentElement.scrollHeight, janela: innerHeight, fundo: b.getBoundingClientRect().bottom, rola: b.scrollWidth > b.clientWidth };
    });
  for (const [width, height] of [[1366, 768], [1093, 614], [1920, 1080]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(async () => { const m = await medir(); return m.pagina <= m.janela && m.fundo <= m.janela; }, { message: `${width}x${height}` }).toBe(true);
    expect((await medir()).rola).toBe(true);
  }
  // Coluna com poucos cards continua do tamanho do conteúdo (não estica até o fim da tela).
  const alturas = await page.locator("#boardEsteira .column").evaluateAll((cs) => cs.map((c) => c.getBoundingClientRect().height));
  expect(Math.min(...alturas)).toBeLessThan(Math.max(...alturas));
});

test("barra de tarefas do card: em execução no prazo é azul em qualquer tema; atrasada é vermelha", async ({ app: { page } }) => {
  const dia = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  await page.evaluate((d) => {
    document.documentElement.dataset.escuro = "93"; // no tema 93 a cor de destaque é vermelha: não pode virar «atrasado»
    applyLoadedState({ demandas: d });
    renderBoard();
  }, [
    { id: "ok", titulo: "No prazo", tipo: "SWAP", status: "novo", responsavel: "Vinicius", cidade: "Betim - BET", descricao: "x", checklist: [{ id: "1", name: "Análise", who: "Vinicius", date: dia(3), status: "andamento" }] },
    { id: "tarde", titulo: "Atrasado", tipo: "SWAP", status: "novo", responsavel: "Vinicius", cidade: "Betim - BET", descricao: "x", checklist: [{ id: "2", name: "Vistoria", who: "Vinicius", date: dia(-2), status: "andamento" }] },
  ]);
  const cor = (id) => page.locator(`#boardEsteira .card[data-id="${id}"] .card__ck-seg.is-atual`).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(await cor("ok")).toBe("rgb(59, 130, 246)");
  expect(await cor("tarde")).toBe("rgb(239, 68, 68)");
});
