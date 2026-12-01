const { test, expect } = require("./app");

const linhas = (page) => page.locator("#relDetalhe tbody tr");
const kpi = (page, rotulo) => page.locator("#relKpis .rel-kpi", { hasText: rotulo }).locator("strong");

async function abrir(page) {
  await page.evaluate(() => {
    localStorage.clear();
    const set = (id, campos) => Object.assign(state.demandas.find((d) => d.id === id), campos);
    set("p1", { cidade: "Itajubá - IJA", custo: { temLevantamento: true, valorProjeto: 1000, valorFinal: 1050 } });
    set("p2", { cidade: "Pouso Alegre - PSA", cidadesExtra: ["Taubaté - TTE"] });
    set("p3", { cidade: "Taubaté - TTE", status: "conclusao", dataTermino: "2026-01-10" });
    set("p4", { cidade: "Belo Horizonte - BHE", dataFimPrevista: "2020-01-01", chamadoOcomon: "OC-777" });
    state.demandas.forEach((d) => delete d.__isMigrated);
  });
  await page.click("#btnRelatorio");
  await expect(page.locator("#modalRelatorio")).toBeVisible();
}

async function marcar(page, filtro, valor) {
  const det = page.locator(`#relFiltrosMulti details[data-rel-multi="${filtro}"]`);
  if (!(await det.evaluate((el) => el.open))) await det.locator("summary").click();
  await det.locator(`input[value="${valor}"]`).check();
  await page.keyboard.press("Escape"); // fecha só o menu do filtro
  await expect(det).not.toHaveAttribute("open", "");
  await expect(page.locator("#modalRelatorio")).toBeVisible();
}

test("relatório: filtros por regional, cidade, projetista, etapa, situação e prazo", async ({ app: { page } }) => {
  await abrir(page);
  await expect(linhas(page)).toHaveCount(4);
  await expect(kpi(page, "Projetos")).toHaveText("4");
  await expect(kpi(page, "Concluídos")).toHaveText("1");
  await expect(kpi(page, "Em atraso")).toHaveText("1");

  // Regional Sul de Minas: p1 (Itajubá) e p2 (Pouso Alegre + Taubaté).
  await marcar(page, "regionais", "Regional Sul de Minas");
  await expect(linhas(page)).toHaveCount(2);
  await expect(page.locator("#relFiltrosMulti details[data-rel-multi='regionais'] .rel-multi__valor")).toHaveText("Sul de Minas");
  // As cidades passam a ser só as da regional escolhida.
  await expect(page.locator("#relFiltrosMulti details[data-rel-multi='cidades'] input[value='Taubaté - TTE']")).toHaveCount(0);
  await marcar(page, "cidades", "Pouso Alegre - PSA");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page).first()).toContainText("Condomínio Reserva");

  await page.click("#btnRelLimpar");
  await expect(linhas(page)).toHaveCount(4);

  await marcar(page, "projetistas", "Vinicius");
  await expect(linhas(page)).toHaveCount(2);
  await marcar(page, "etapas", "operacional:custo");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page).first()).toContainText("Troca de OLT");
  await page.click("#btnRelLimpar");

  await marcar(page, "situacoes", "concluido");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page).first()).toContainText("Hospital Central");
  await page.click("#btnRelLimpar");

  await page.selectOption("#relPrazo", "atrasado");
  await expect(linhas(page)).toHaveCount(1);
  await expect(linhas(page).first()).toContainText("Troca de OLT");
  await page.selectOption("#relPrazo", "");

  await page.fill("#relBusca", "OC-777");
  await expect(linhas(page)).toHaveCount(1);
  await page.fill("#relBusca", "");
  await expect(linhas(page)).toHaveCount(4);
});

test("relatório: agrupa por regional e exporta CSV para o Excel", async ({ app: { page } }) => {
  await abrir(page);
  await page.selectOption("#relAgrupar", "regional");
  const resumo = page.locator("#relResumo tbody tr");
  // Sul de Minas (p1, p2), São Paulo (p2, p3), Centro Oeste (p4).
  await expect(resumo.filter({ hasText: "Sul de Minas" }).locator("td").first()).toHaveText("2");
  await expect(resumo.filter({ hasText: "São Paulo" }).locator("td").first()).toHaveText("2");
  await expect(resumo.filter({ hasText: "Centro Oeste" }).locator("td").first()).toHaveText("1");

  await marcar(page, "regionais", "Regional Sul de Minas");
  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#btnRelCsv")]);
  expect(download.suggestedFilename()).toMatch(/^relatorio-projetos-\d{4}-\d{2}-\d{2}\.csv$/);
  const fs = require("fs");
  const csv = fs.readFileSync(await download.path(), "utf8");
  expect(csv.startsWith("﻿")).toBe(true);
  expect(csv).toContain("Filtros: Regional: Sul de Minas");
  const cab = csv.split("\r\n")[3];
  expect(cab.split(";")).toEqual(expect.arrayContaining(["Projeto", "Regional", "Cidade(s)", "Projetista(s)", "Valor final (R$)"]));
  expect(csv).toContain("Rota IJA x SRS");
  expect(csv).toContain("1050,00");
  expect(csv).not.toContain("Troca de OLT");
});

test("relatório: escolhe colunas, lembra os filtros e abre o projeto ao clicar", async ({ app: { page } }) => {
  await abrir(page);
  await page.locator(".rel-multi--colunas summary").click();
  await page.locator("#relColunasLista input[value='ocomon']").check();
  await expect(page.locator("#relDetalhe thead")).toContainText("Chamado Ocomon");
  await page.locator("#relColunasLista input[value='valorFinal']").uncheck();
  await expect(page.locator("#relDetalhe thead")).not.toContainText("Valor final");
  await marcar(page, "tipos", "SWAP");
  await expect(linhas(page)).toHaveCount(1);

  await page.click("#btnRelFechar");
  await page.click("#btnRelatorio");
  await expect(linhas(page)).toHaveCount(1);
  await expect(page.locator("#relDetalhe thead")).toContainText("Chamado Ocomon");

  await linhas(page).first().click();
  await expect(page.locator("#modalRelatorio")).not.toBeVisible();
  await expect(page.locator("#modalDemanda")).toBeVisible();
});

test("relatório: custo e portas de cada projeto (colunas, filtro, fichas e CSV)", async ({ app: { page } }) => {
  await abrir(page);
  await page.evaluate(() => {
    const p1 = state.demandas.find((d) => d.id === "p1");
    p1.custo = {
      temLevantamento: true, valorProjeto: 2000, temPortas: true, qtdCasas: 200, qtdPortasAtual: 50, qtdNovasPortas: 40,
      temLancamento: true, lancamento: { cabos: [{ tipo: "FO-12", metragem: 300 }, { tipo: "Drop", metragem: 25.5 }] },
      execucao: "Terceirizada", custoTerceirizada: 900,
    };
    state.demandas.forEach((d) => delete d.__isMigrated);
  });
  await page.click("#btnRelFechar");
  await page.click("#btnRelatorio");
  await expect(kpi(page, "Portas novas")).toHaveText("40");
  await expect(kpi(page, "Metragem de cabo")).toHaveText("325,5 m");

  await page.locator(".rel-multi--colunas summary").click();
  await page.click('[data-rel-atalho="custo"]');
  const cab = page.locator("#relDetalhe thead");
  for (const t of ["Valor do projeto (R$)", "Portas novas", "Penetração atual", "Nova penetração", "Valor por porta nova (R$)", "Cabos (tipo, especificação e metragem)"]) await expect(cab).toContainText(t);
  const linhaP1 = linhas(page).filter({ hasText: "Rota IJA x SRS" });
  await expect(linhaP1).toContainText("R$ 2.100,00"); // valor final = projeto + 5%
  await expect(linhaP1).toContainText("25%"); // 50 / 200
  await expect(linhaP1).toContainText("45%"); // (50 + 40) / 200
  await expect(linhaP1).toContainText("R$ 52,50"); // 2100 / 40
  await expect(linhaP1).toContainText("FO-12: 300 m · Drop: 25,5 m");
  await expect(linhaP1).toContainText("Terceirizada");
  await page.keyboard.press("Escape");

  await marcar(page, "dados", "portas");
  await expect(linhas(page)).toHaveCount(1);

  const [download] = await Promise.all([page.waitForEvent("download"), page.click("#btnRelCsv")]);
  const csv = require("fs").readFileSync(await download.path(), "utf8");
  expect(csv).toContain("Filtros: Dados: Com portas");
  expect(csv).toContain("2100,00");
  expect(csv).toContain("45,00");

  await page.click('#relVistaSeg [data-vista="fichas"]');
  const ficha = page.locator("#relDetalhe .rel-ficha");
  await expect(ficha).toHaveCount(1);
  for (const t of ["Custo", "Valor do projeto", "R$ 2.000,00", "Portas", "Casas (HPs)", "200", "Lançamento de cabo", "FO-12", "300 m", "Custo execução terceirizada", "R$ 900,00"])
    await expect(ficha).toContainText(t);
  await ficha.click();
  await expect(page.locator("#modalDemanda")).toBeVisible();
});

test("relatório: muitas colunas rolam de lado e a ficha não espreme os nomes com valor longo", async ({ app: { page } }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrir(page);
  await page.evaluate(() => {
    Object.assign(state.demandas.find((d) => d.id === "p4"), {
      motivosAtrasoItens: [{ motivo: "Licença da prefeitura ainda não liberada para a passagem dos cabos na avenida principal", detalhe: "" }],
      cidadesExtra: ["Pouso Alegre - PSA", "Itajubá - IJA", "Santa Rita do Sapucaí - SRS"],
      custo: { temLevantamento: true, valorProjeto: 123456.78, execucao: "Terceirizada", custoTerceirizada: 45000 },
    });
    state.demandas.forEach((d) => delete d.__isMigrated);
  });
  await page.click("#btnRelFechar");
  await page.click("#btnRelatorio");
  await page.locator(".rel-multi--colunas summary").click();
  await page.click('[data-rel-atalho="todas"]');
  await page.keyboard.press("Escape");
  const wrap = page.locator("#relDetalhe .rel-tabela-wrap");
  const medidas = await wrap.evaluate((w) => ({
    rola: w.scrollWidth > w.clientWidth,
    alturaLimitada: w.clientHeight <= window.innerHeight * 0.72,
    primeiraFixa: getComputedStyle(w.querySelector("tbody td")).position,
  }));
  expect(medidas).toEqual({ rola: true, alturaLimitada: true, primeiraFixa: "sticky" });
  await expect(page.locator("#relDetalhe .rel-rolar-dica")).toBeVisible();

  await page.click('#relVistaSeg [data-vista="fichas"]');
  const ficha = page.locator('.rel-ficha[data-rel-id="p4"]');
  await ficha.scrollIntoViewIfNeeded();
  // Cada nome de campo mantém largura de texto (o bug deixava a coluna com ~0 px e as letras «em pé»).
  const larguras = await ficha.locator(".rel-ficha__item dt").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(Math.min(...larguras)).toBeGreaterThanOrEqual(80);
  // E valor em reais não quebra no meio.
  const valor = ficha.locator(".rel-ficha__item", { hasText: "Valor do projeto" }).locator("dd");
  expect(await valor.evaluate((e) => e.getClientRects().length === 1 && e.getBoundingClientRect().height < 24)).toBe(true);
});

test("relatório e dashboard: valores grandes cabem no quadro (tela comum e Neon)", async ({ app: { page } }) => {
  const cabem = (sel) =>
    page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent), sel);
  // Fonte larga de propósito: o resultado não depende da fonte que a máquina tem.
  await page.addStyleTag({ content: "#relKpis strong, .kpi__value { font-family: 'DejaVu Sans', Verdana, sans-serif !important; }" });
  await page.evaluate(() => {
    for (let i = 0; i < 12; i++)
      state.demandas.push({
        id: "g" + i, titulo: "Grande " + i, tipo: "B2C", segmentoB2c: "MDU", status: "custo", responsavel: "Matheus", cidade: "Itajubá - IJA", descricao: "x",
        custo: { temLevantamento: true, valorProjeto: 87654321.98, temLancamento: true, lancamento: { cabos: [{ tipo: "FO-12", metragem: 412345.5 }] } },
      });
    state.demandas.forEach((d) => delete d.__isMigrated);
  });
  for (const neon of [false, true]) {
    await page.evaluate((n) => applyVisualNeon(n), neon);
    for (const largura of [1366, 760]) {
      await page.setViewportSize({ width: largura, height: 900 });
      await page.click("#btnRelatorio");
      await expect(page.locator("#relKpis .rel-kpi", { hasText: "Valor final" }).locator("strong")).toContainText("R$");
      await expect.poll(() => cabem("#relKpis strong"), { message: `relatório ${neon ? "neon" : "normal"} ${largura}` }).toEqual([]);
      await page.click("#btnRelFechar");
      await page.click('[data-tab="dashboard"]');
      await expect.poll(() => cabem(".kpi__value"), { message: `dashboard ${neon ? "neon" : "normal"} ${largura}` }).toEqual([]);
      await page.click('[data-tab="esteira"]');
    }
  }
});

test("relatório: impressão mostra o total só no fim e Ctrl+P imprime o relatório aberto", async ({ app: { page } }) => {
  await abrir(page);
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  const area = page.locator("#relatorioImpressao");
  await expect(area).toContainText("Relatório de projetos");
  await expect(area.locator(".rel-kpi")).toHaveCount(10);
  await page.emulateMedia({ media: "print" });
  expect(await area.locator(".rel-tabela--detalhe tfoot").evaluate((e) => getComputedStyle(e).display)).toBe("table-row-group");
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(area).toBeEmpty();
});
