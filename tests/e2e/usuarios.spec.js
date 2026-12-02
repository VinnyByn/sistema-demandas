// Aba Usuários (sem nuvem): resumo, edições pendentes, busca, menu por teclado e remoção.
const { test, expect } = require("./app");

const EU = "vinicius.morais@example.com";

/** Monta a lista de acessos e abre a janela Usuários. Guarda os toasts e as confirmações pedidas. */
async function abrirUsuarios(page, { confirmar = true } = {}) {
  await page.evaluate(
    ({ eu, confirmar }) => {
      // Sem nuvem no teste: quem está logado (DemandasRoles confere o admin por aqui).
      DemandasAuth.currentUser = () => ({ email: eu, displayName: "" });
      DemandasRoles.setPurgedMap({});
      DemandasRoles.setDisabledMap({ "duda.lima@x.com": true });
      DemandasRoles.setNamesMap({ "bia.souza@x.com": "Bia Souza" });
      DemandasRoles.setRegionalsMap({ "bia.souza@x.com": "Norte" });
      DemandasRoles.setHomesMap({});
      DemandasRoles.setRolesMap({
        [eu]: "admin",
        "matheus.costa@x.com": "projetista",
        "bia.souza@x.com": "projetista",
        "caio.rocha@x.com": "visibilidade",
        "duda.lima@x.com": "projetista",
        "rafael.mesquita@x.com": "projetista",
        "rafael.machado@x.com": "projetista",
      });
      window.__toasts = [];
      const toastOriginal = window.toast;
      window.toast = (m) => {
        window.__toasts.push(m);
        toastOriginal(m);
      };
      window.__confirmacoes = [];
      window.confirmDialog = async (opts) => {
        window.__confirmacoes.push(opts);
        return window.__responderConfirmacao ?? confirmar;
      };
      openUsuariosModal();
    },
    { eu: EU, confirmar },
  );
  await expect(page.locator("#panelUsuarios")).toBeVisible();
}

const linha = (page, email) => page.locator(`.usuarios-row[data-email="${email}"]`);

test("resumo conta e filtra; desabilitadas no fim; tags de papel e «Você»", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  await expect(page.locator('[data-usuarios-filtro="todos"]')).toContainText("7");
  await expect(page.locator('[data-usuarios-filtro="desabilitados"]')).toContainText("1");
  await expect(page.locator('[data-usuarios-filtro="admin"]')).toContainText("1");
  await expect(page.locator(".usuarios-row").last()).toHaveAttribute("data-email", "duda.lima@x.com");
  await expect(linha(page, EU).locator(".usuarios-tag--voce")).toHaveText("Você");
  await expect(linha(page, "bia.souza@x.com").locator(".usuarios-row__cel--regional")).toContainText("Norte");
  await expect(linha(page, "caio.rocha@x.com").locator(".usuarios-tag--visibilidade")).toBeVisible();

  await page.click('[data-usuarios-filtro="desabilitados"]');
  await expect(page.locator(".usuarios-row:visible")).toHaveCount(1);
  await expect(page.locator('[data-usuarios-filtro="desabilitados"]')).toHaveAttribute("aria-pressed", "true");
  await page.click('[data-usuarios-filtro="todos"]');
  await expect(page.locator(".usuarios-row:visible")).toHaveCount(7);
});

test("edição não salva sobrevive à busca e à sincronização; Descartar volta ao salvo", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  const bia = linha(page, "bia.souza@x.com");
  await bia.locator(".user-row-editar").click();
  await bia.locator(".user-nome-input").fill("Bia Souza Lima");
  await expect(bia.locator(".usuarios-row__sujo")).toBeVisible();
  await expect(bia.locator(".user-role-save")).toBeEnabled();

  await page.fill("#usuariosBusca", "bia");
  await expect(page.locator(".usuarios-row:visible")).toHaveCount(1);
  await page.fill("#usuariosBusca", "");
  // Uma mudança remota redesenha a lista (antes apagava o que estava sendo digitado).
  await page.evaluate(() => renderUsuariosPanel());
  await expect(bia.locator(".user-nome-input")).toHaveValue("Bia Souza Lima");
  await expect(bia.locator(".usuarios-row__sujo")).toBeVisible();

  await bia.locator(".user-row-descartar").click(); // Cancelar
  await expect(bia.locator(".user-nome-input")).toBeHidden();
  await expect(bia).not.toHaveClass(/is-sujo/);
  await bia.locator(".user-row-editar").click();
  await expect(bia.locator(".user-nome-input")).toHaveValue("Bia Souza");
});

test("busca sem resultado mostra aviso e botão para limpar", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  await page.fill("#usuariosBusca", "ninguem-aqui");
  await expect(page.locator("#usuariosVazio")).toBeVisible();
  await expect(page.locator("#usuariosVazioTexto")).toContainText("ninguem-aqui");
  await expect(page.locator("#usuariosStatus")).toHaveText("0 de 7 contas");
  await page.click("#btnUsuariosLimparFiltro");
  await expect(page.locator("#usuariosVazio")).toBeHidden();
  await expect(page.locator(".usuarios-row:visible")).toHaveCount(7);
});

test("menu ⋯ pelo teclado: abre no primeiro item, setas navegam, Esc fecha e devolve o foco", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  const caio = linha(page, "caio.rocha@x.com");
  const botao = caio.locator(".user-row-more");
  await botao.focus();
  await page.keyboard.press("Enter");
  await expect(caio.locator(".usuarios-row__menu")).toBeVisible();
  await expect(botao).toHaveAttribute("aria-expanded", "true");
  await expect(caio.locator('[role="menuitem"]').first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(caio.locator(".user-role-toggle")).toBeFocused();
  await page.keyboard.press("End");
  await expect(caio.locator(".user-role-del")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(caio.locator(".usuarios-row__menu")).toBeHidden();
  await expect(botao).toBeFocused();
  await expect(page.locator("#panelUsuarios")).toBeVisible(); // Esc fechou só o menu, não a janela
});

test("Remover fica bloqueado com o motivo quando a conta tem demandas", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  const matheus = linha(page, "matheus.costa@x.com"); // responsável do projeto p3
  await expect(matheus).toContainText("1 demanda");
  await matheus.locator(".user-row-more").click();
  const remover = matheus.locator(".user-role-del");
  await expect(remover).toHaveAttribute("aria-disabled", "true");
  await expect(remover).toContainText("redistribua ou use Desabilitar");
  await remover.click({ force: true }); // aria-disabled: continua focável e explica o motivo
  expect(await page.evaluate(() => window.__toasts.at(-1))).toMatch(/Tem 1 demanda/);
  expect(await page.evaluate(() => Object.keys(DemandasRoles.getRolesMap()))).toContain("matheus.costa@x.com");
});

test("nome em comum (dois Rafaéis) não bloqueia a remoção, mas avisa", async ({ app: { page } }) => {
  await page.evaluate(() => {
    state.demandas.push(migrateDemanda({ id: "p9", titulo: "Antiga do Rafael", tipo: "Backbone", status: "novo", responsavel: "Rafael", cidade: "Goiânia" }));
  });
  await abrirUsuarios(page);
  await expect(linha(page, "rafael.machado@x.com")).toContainText("+1 como «Rafael»");
  await linha(page, "rafael.machado@x.com").locator(".user-row-more").click();
  await linha(page, "rafael.machado@x.com").locator(".user-role-del").click();
  const pedido = await page.evaluate(() => window.__confirmacoes.at(-1));
  expect(pedido.title).toBe("Remover do sistema?");
  expect(pedido.hint).toMatch(/rafael\.mesquita@x\.com/);
  expect(await page.evaluate(() => DemandasRoles.getPurgedMap())).toHaveProperty(["rafael.machado@x.com"], true);
});

test("salvar: promover a admin pede confirmação; rebaixar a si mesmo também", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  const bia = linha(page, "bia.souza@x.com");
  await bia.locator(".user-row-editar").click();
  await bia.locator(".user-role-select").selectOption("admin");
  await bia.locator(".user-esteira-select").selectOption("b2b");
  await bia.locator(".user-role-save").click();
  await expect(bia.locator(".usuarios-row__cel--papel .usuarios-tag--admin")).toBeVisible();
  await expect(bia.locator(".usuarios-row__cel--tela")).toContainText("Esteira B2B");
  expect(await page.evaluate(() => window.__confirmacoes.map((c) => c.title))).toEqual(["Dar acesso de administrador?"]);
  expect(await page.evaluate(() => DemandasRoles.homeEsteiraForEmail("bia.souza@x.com"))).toBe("b2b");

  await page.evaluate(() => (window.__responderConfirmacao = false));
  const eu = linha(page, EU);
  await eu.locator(".user-row-editar").click();
  await eu.locator(".user-role-select").selectOption("projetista");
  await eu.locator(".user-role-save").click();
  expect(await page.evaluate(() => window.__confirmacoes.at(-1).title)).toBe("Deixar de ser administrador?");
  expect(await page.evaluate((e) => DemandasRoles.getRolesMap()[e], EU)).toBe("admin");
  await expect(eu.locator(".usuarios-row__sujo")).toBeVisible(); // recusou: continua pendente
});

test("fechar com alteração pendente pergunta antes (× e Esc)", async ({ app: { page } }) => {
  await abrirUsuarios(page, { confirmar: false });
  await linha(page, "caio.rocha@x.com").locator(".user-row-editar").click();
  await linha(page, "caio.rocha@x.com").locator(".user-nome-input").fill("Caio R.");
  await page.click("#btnFecharUsuarios");
  await expect(page.locator("#panelUsuarios")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#panelUsuarios")).toBeVisible();
  expect(await page.evaluate(() => window.__confirmacoes.map((c) => c.title))).toEqual(["Descartar alterações?", "Descartar alterações?"]);
  await page.evaluate(() => (window.__responderConfirmacao = true));
  await page.click("#btnFecharUsuarios");
  await expect(page.locator("#panelUsuarios")).toBeHidden();
});

test("nova conta: o formulário abre pelo botão e o convite esconde a senha", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  await expect(page.locator("#formNovoUsuario")).toBeHidden();
  await page.click("#btnNovaConta");
  await expect(page.locator("#formNovoUsuario")).toBeVisible();
  await expect(page.locator("#userNovoEmail")).toBeFocused();
  await expect(page.locator("#userNovoSenhaCampo")).toBeHidden();
  await page.check('input[name="userNovoAcesso"][value="senha"]');
  await expect(page.locator("#userNovoSenhaCampo")).toBeVisible();
  await expect(page.locator("#btnNovaConta")).toHaveAttribute("aria-expanded", "true");
});

test("quem chega pelo link do e-mail define a senha", async ({ app: { page } }) => {
  await page.evaluate(() => {
    window.__novaSenha = null;
    DemandasAuth.precisaDefinirSenha = () => true;
    DemandasAuth.definirNovaSenha = async (senha) => {
      window.__novaSenha = senha;
    };
    abrirDefinirSenhaSeNecessario();
  });
  const dlg = page.locator("#modalDefinirSenha");
  await expect(dlg).toBeVisible();
  await page.fill("#definirSenhaNova", "curta");
  await page.fill("#definirSenhaNova2", "curta");
  await page.click("#btnDefinirSenha");
  await expect(page.locator("#definirSenhaErro")).toContainText("ao menos 8");
  await page.fill("#definirSenhaNova", "senha-boa-123");
  await page.fill("#definirSenhaNova2", "outra-senha-123");
  await page.click("#btnDefinirSenha");
  await expect(page.locator("#definirSenhaErro")).toContainText("não conferem");
  await page.fill("#definirSenhaNova2", "senha-boa-123");
  await page.click("#btnDefinirSenha");
  await expect(dlg).toBeHidden();
  expect(await page.evaluate(() => window.__novaSenha)).toBe("senha-boa-123");
});

test("Tema Neon: só aparece para quem o administrador liberar (e a tela inicial não se perde)", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  const bia = linha(page, "bia.souza@x.com");
  await bia.locator(".user-row-editar").click();
  await bia.locator(".user-esteira-select").selectOption("b2b");
  await bia.locator(".user-neon-select").selectOption("sim");
  await bia.locator(".user-role-save").click();
  await expect(bia.locator(".usuarios-row__sujo")).toBeHidden();
  expect(await page.evaluate(() => DemandasRoles.getHomesMap()["bia.souza@x.com"])).toEqual({ esteira: "b2b", neon: true });
  expect(await page.evaluate(() => DemandasRoles.temaNeonLiberado("bia.souza@x.com"))).toBe(true);
  expect(await page.evaluate(() => DemandasRoles.temaNeonLiberado("matheus.costa@x.com"))).toBe(false);
  // Mudar só a tela inicial não tira a liberação.
  await bia.locator(".user-row-editar").click();
  await bia.locator(".user-esteira-select").selectOption("operacional");
  await bia.locator(".user-role-save").click();
  expect(await page.evaluate(() => DemandasRoles.getHomesMap()["bia.souza@x.com"])).toEqual({ neon: true });
  await page.evaluate(() => document.getElementById("panelUsuarios").close());

  const linhaNeon = page.locator("#neonToggle").locator("xpath=ancestor::div[contains(@class,'conta-row')]");
  const comoConta = (email) =>
    page.evaluate((e) => {
      DemandasAuth.currentUser = () => ({ email: e, displayName: "" });
      window.getCurrentUserEmail = () => e;
      localStorage.setItem("demandas-visual", "neon");
      applyRoleUi();
      showContaPane("perfil");
      const dlg = document.getElementById("modalUserConta");
      if (!dlg.open) dlg.showModal();
      return document.documentElement.getAttribute("data-visual");
    }, email);
  // Sem liberação: a opção não aparece e o neon não é aplicado (a escolha fica guardada).
  expect(await comoConta("matheus.costa@x.com")).toBeNull();
  await expect(linhaNeon).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem("demandas-visual"))).toBe("neon");
  // Liberada: a opção aparece e o neon guardado volta.
  expect(await comoConta("bia.souza@x.com")).toBe("neon");
  await expect(linhaNeon).toBeVisible();
});

test("Tema 93: só aparece para quem o administrador liberar, sem perder o Tema Miami", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  const bia = linha(page, "bia.souza@x.com");
  await bia.locator(".user-row-editar").click();
  await bia.locator(".user-neon-select").selectOption("sim");
  await bia.locator(".user-m93-select").selectOption("sim");
  await bia.locator(".user-role-save").click();
  await expect(bia.locator(".usuarios-row__sujo")).toBeHidden();
  expect(await page.evaluate(() => DemandasRoles.getHomesMap()["bia.souza@x.com"])).toEqual({ neon: true, m93: true });
  expect(await page.evaluate(() => [DemandasRoles.tema93Liberado("bia.souza@x.com"), DemandasRoles.tema93Liberado("matheus.costa@x.com")])).toEqual([true, false]);
  // Tirar o 93 mantém o Miami.
  await bia.locator(".user-row-editar").click();
  await bia.locator(".user-m93-select").selectOption("nao");
  await bia.locator(".user-role-save").click();
  expect(await page.evaluate(() => DemandasRoles.getHomesMap()["bia.souza@x.com"])).toEqual({ neon: true });
  await bia.locator(".user-row-editar").click();
  await bia.locator(".user-m93-select").selectOption("sim");
  await bia.locator(".user-role-save").click();
  await page.evaluate(() => document.getElementById("panelUsuarios").close());

  const cartao93 = page.locator('#contaTemas [data-tema="93"]');
  const comoConta = (email) =>
    page.evaluate((e) => {
      DemandasAuth.currentUser = () => ({ email: e, displayName: "" });
      window.getCurrentUserEmail = () => e;
      localStorage.setItem("demandas-escuro", "93");
      localStorage.removeItem("demandas-visual");
      applyRoleUi();
      showContaPane("perfil");
      const dlg = document.getElementById("modalUserConta");
      if (!dlg.open) dlg.showModal();
      return [document.documentElement.getAttribute("data-escuro"), document.querySelector(".brand__logo").getAttribute("src")];
    }, email);
  // Sem liberação: o cartão não aparece, a tela fica no escuro normal e a escolha continua guardada.
  expect(await comoConta("matheus.costa@x.com")).toEqual([null, "img/favicon.png"]);
  await expect(cartao93).toBeHidden();
  expect(await page.evaluate(() => escolherTema("93") ?? document.documentElement.getAttribute("data-escuro"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("demandas-escuro"))).toBe("93");
  // Liberada: o cartão aparece e o 93 guardado volta, com o logo.
  expect(await comoConta("bia.souza@x.com")).toEqual(["93", "img/logo-93.svg?v=2"]);
  await expect(cartao93).toBeVisible();
});

test("topo: alertas e menu do usuário nunca ficam abertos juntos (nos dois sentidos)", async ({ app: { page } }) => {
  const alertas = page.locator("#notifPanel");
  const usuario = page.locator("#userMenuPanel");
  await page.click("#btnNotif");
  await expect(alertas).toBeVisible();
  await page.click("#btnUserMenu");
  await expect(usuario).toBeVisible();
  await expect(alertas).toBeHidden();
  await page.click("#btnNotif");
  await expect(alertas).toBeVisible();
  await expect(usuario).toBeHidden();
  await expect(page.locator("#btnUserMenu")).toHaveAttribute("aria-expanded", "false");
});

test("minha conta: cartões de tema, resumo que leva à esteira e força da senha", async ({ app: { page } }) => {
  await page.click("#btnUserMenu");
  await expect(page.locator("#userMenuHeadNome")).not.toHaveText("—");
  await page.click('[data-user-modal="modalUserConta"]');
  const conta = page.locator("#modalUserConta");
  await expect(conta).toBeVisible();

  // Tema: um cartão marcado por vez; clicar no já marcado não desmarca.
  const ativo = () => page.evaluate(() => [...document.querySelectorAll("#contaTemas .conta-tema.is-active")].map((c) => c.dataset.tema));
  expect(await ativo()).toEqual(["escuro"]);
  await page.locator('#contaTemas [data-tema="claro"] .conta-tema__alvo').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("light");
  expect(await ativo()).toEqual(["claro"]);
  await page.locator('#contaTemas [data-tema="claro"] .conta-tema__alvo').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("light");
  // Escuro total: variação do escuro, guardada para a próxima vez.
  await page.locator('#contaTemas [data-tema="preto"] .conta-tema__alvo').click();
  expect(await ativo()).toEqual(["preto"]);
  expect(
    await page.evaluate(() => [
      document.documentElement.getAttribute("data-theme"),
      document.documentElement.getAttribute("data-escuro"),
      localStorage.getItem("demandas-escuro"),
      getComputedStyle(document.body).backgroundColor,
    ]),
  ).toEqual(["dark", "preto", "preto", "rgb(0, 0, 0)"]);
  // Escolher o claro desliga o escuro total; voltar ao escuro normal também.
  await page.locator('#contaTemas [data-tema="claro"] .conta-tema__alvo').click();
  expect(await page.evaluate(() => [document.documentElement.getAttribute("data-escuro"), localStorage.getItem("demandas-escuro")])).toEqual([null, null]);
  // 93: outra variação do escuro, com o logo próprio; trocar para o escuro total troca a variação.
  await page.locator('#contaTemas [data-tema="93"] .conta-tema__alvo').click();
  expect(await ativo()).toEqual(["93"]);
  expect(
    await page.evaluate(() => [
      document.documentElement.getAttribute("data-escuro"),
      localStorage.getItem("demandas-escuro"),
      document.querySelector(".brand__logo").getAttribute("src"),
    ]),
  ).toEqual(["93", "93", "img/logo-93.svg?v=2"]);
  await page.locator('#contaTemas [data-tema="preto"] .conta-tema__alvo').click();
  expect(await ativo()).toEqual(["preto"]);
  expect(await page.evaluate(() => [document.documentElement.getAttribute("data-escuro"), document.querySelector(".brand__logo").getAttribute("src").includes("93")])).toEqual(["preto", false]);
  await page.locator('#contaTemas [data-tema="escuro"] .conta-tema__alvo').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme"))).toBe("dark");
  expect(await page.evaluate(() => document.documentElement.getAttribute("data-escuro"))).toBeNull();
  expect(await ativo()).toEqual(["escuro"]);

  // Resumo: os números batem com a esteira e o clique mostra esses projetos lá.
  const item = page.locator('#contaResumo [data-conta-resumo="andamento"]');
  await expect(item).toBeVisible();
  const n = Number(await item.locator(".conta-resumo__n").getAttribute("data-n"));
  await item.click();
  await expect(conta).toBeHidden();
  const eu = await page.evaluate(() => minhaEtiquetaProjetista());
  if (eu) await expect(page.locator("#filterProjetista")).toHaveValue(eu);
  expect(await page.locator("#panelEsteira .card").count()).toBeGreaterThanOrEqual(n);

  // Senha: medidor e regras acompanham o que é digitado.
  await page.click("#btnUserMenu");
  await page.click('[data-user-modal="modalUserConta"]');
  await page.click('[data-conta-pane="seguranca"]');
  await page.fill("#userSenhaNova", "abc");
  await expect(page.locator("#userSenhaForca")).toHaveAttribute("data-nivel", "1");
  await expect(page.locator('#userSenhaRegras [data-regra="tamanho"]')).not.toHaveClass(/is-ok/);
  await page.fill("#userSenhaNova", "NovaSenha2026!");
  await page.fill("#userSenhaNova2", "NovaSenha2026!");
  await expect(page.locator("#userSenhaForca")).toHaveAttribute("data-nivel", "4");
  await expect(page.locator("#userSenhaRegras li.is-ok")).toHaveCount(4);
});

test("minha conta: cor do avatar escolhida vale nos cards e nos comentários; automática volta ao padrão", async ({ app: { page } }) => {
  await page.evaluate(() => {
    DemandasRoles.setRolesMap({ "vinicius.morais@example.com": "admin", "matheus.costa@x.com": "projetista" });
    const d = state.demandas.find((x) => x.id === "p1");
    d.comentarios = [{ id: "c1", autor: "Vinicius Morais", texto: "oi", createdAt: new Date().toISOString() }];
    delete d.__isMigrated;
    renderBoard();
  });
  const hueDoCard = () => page.evaluate(() => getComputedStyle(document.querySelector('.card[data-id="p1"] .card__avatar')).getPropertyValue("--avatar-h").trim());
  const automatica = await hueDoCard();

  await page.click("#btnUserMenu");
  await page.click('[data-user-modal="modalUserConta"]');
  const ops = page.locator("#contaCorAvatar [data-cor-avatar]");
  await expect(ops).toHaveCount(13);
  await expect(page.locator('#contaCorAvatar [data-cor-avatar=""]')).toHaveAttribute("aria-checked", "true");
  await page.click('#contaCorAvatar [data-cor-avatar="145"]');
  await expect(page.locator('#contaCorAvatar [data-cor-avatar="145"]')).toHaveAttribute("aria-checked", "true");

  // Foi para o doc meta, só na chave desta conta (sem pontos no e-mail).
  const salvo = await page.evaluate(() => window.__salvos.filter((s) => s.metaFields?.coresAvatar).at(-1));
  expect(salvo).toEqual({ metaFields: { coresAvatar: { "vinicius,morais@example,com": 145 } } });
  expect(await page.evaluate(() => document.getElementById("contaPerfilAvatar").style.background)).toContain("rgb(34, 195, 101)"); // hsl(145 70% 45%)

  await page.keyboard.press("Escape");
  await expect.poll(hueDoCard).toBe("145");
  await page.evaluate(() => openDemandaModal("p1"));
  expect(await page.evaluate(() => document.querySelector("#demComentariosList .comment-avatar").getAttribute("style") || "")).toContain("hsl(145");
  await page.evaluate(() => closeDemandaModal());

  // Automática: volta para a cor calculada pelo nome (o valor nulo apaga a escolha no banco).
  await page.evaluate(() => escolherCorAvatar(""));
  expect(await page.evaluate(() => window.__salvos.at(-1))).toEqual({ metaFields: { coresAvatar: { "vinicius,morais@example,com": null } } });
  await expect.poll(hueDoCard).toBe(automatica);
});

test("usuários: online agora, último acesso real, entradas de cada conta e «Ver mais» no histórico", async ({ app: { page } }) => {
  await page.evaluate(() => {
    const ha = (min) => new Date(Date.now() - min * 60000).toISOString();
    window.__entradasLidas = [];
    DemandasUso.lerVistos = async () => ({
      "bia.souza@x.com": { vistoEm: ha(1), entrouEm: ha(40), dispositivo: "Chrome · Windows" },
      "matheus.costa@x.com": { vistoEm: ha(3 * 24 * 60), entrouEm: ha(3 * 24 * 60 + 30), dispositivo: "Safari · iPhone" },
    });
    DemandasUso.lerEntradas = async (email) => {
      window.__entradasLidas.push(email);
      return [
        { em: ha(3 * 24 * 60 + 30), dispositivo: "Safari · iPhone" },
        { em: ha(5 * 24 * 60), dispositivo: "Chrome · Windows" },
      ];
    };
    // Histórico com mais de 30 mudanças, gravado pelo banco (valores crus: projetista, visibilidade...).
    window.__limitesPedidos = [];
    persistenceApi = {
      historicoNoBanco: () => true,
      loadAccessHistory: async (limite) => {
        window.__limitesPedidos.push(limite);
        return Array.from({ length: Math.min(limite, 45) }, (_, i) => ({
          id: String(i), em: ha(i), por: "vinicius.morais@example.com", alvo: "bia.souza@x.com", acao: "papel", de: "projetista", para: "visibilidade",
        }));
      },
    };
  });
  await abrirUsuarios(page);
  const celula = (email) => linha(page, email).locator(".usuarios-row__cel--login .usuarios-row__valor");
  await expect(celula("bia.souza@x.com")).toHaveText("Online agora");
  await expect(celula("matheus.costa@x.com")).toHaveText("há 3 dias");
  await expect(celula("caio.rocha@x.com")).toHaveText("Nunca entrou");

  // Filtro «Online agora» mostra só quem está usando.
  const chip = page.locator('[data-usuarios-filtro="online"]');
  await expect(chip).toContainText("Online agora");
  await expect(chip.locator(".usuarios-filtro__n")).toHaveText("1");
  await chip.click();
  await expect(page.locator(".usuarios-row:visible")).toHaveCount(1);
  await expect(page.locator(".usuarios-row:visible")).toHaveAttribute("data-email", "bia.souza@x.com");
  await page.locator('[data-usuarios-filtro="todos"]').click();

  // Entradas de uma conta pelo menu ⋯.
  const matheus = linha(page, "matheus.costa@x.com");
  await matheus.locator(".user-row-more").click();
  await matheus.locator(".user-entradas").click();
  const entradas = matheus.locator(".usuarios-entradas__lista li");
  await expect(entradas).toHaveCount(2);
  await expect(entradas.first()).toContainText("Safari · iPhone");
  expect(await page.evaluate(() => window.__entradasLidas)).toEqual(["matheus.costa@x.com"]);
  await matheus.locator(".user-entradas-fechar").click();
  await expect(matheus.locator(".usuarios-entradas")).toHaveCount(0);

  // Histórico: mostra os nomes da tela e carrega mais 30 a cada clique.
  await page.locator("#usuariosHistorico summary").click();
  const itens = page.locator("#usuariosHistoricoLista li");
  await expect(itens).toHaveCount(30);
  await expect(itens.first()).toContainText("mudou o papel de bia.souza@x.com: Projetista → Visibilidade");
  await page.click("#usuariosHistoricoMais");
  await expect(itens).toHaveCount(45);
  await expect(page.locator("#usuariosHistoricoMais")).toBeHidden();
  expect(await page.evaluate(() => window.__limitesPedidos)).toEqual([30, 60]);
});

test("usuários: com o histórico gravado pelo banco, o navegador não registra de novo (só os extras)", async ({ app: { page } }) => {
  await abrirUsuarios(page);
  const registros = await page.evaluate(() => {
    const antes = snapshotAcessos();
    DemandasRoles.setRolesMap({ ...DemandasRoles.getRolesMap(), "novo@x.com": "projetista" });
    const enviados = [];
    persistenceApi = { historicoNoBanco: () => true, appendAccessHistory: async (l) => { enviados.push(l); } };
    registrarMudancasDeAcesso(antes, [{ alvo: "novo@x.com", acao: "login-criado" }]);
    persistenceApi.historicoNoBanco = () => false;
    registrarMudancasDeAcesso(antes);
    return enviados.map((l) => l.map((h) => h.acao));
  });
  expect(registros).toEqual([["login-criado"], ["adicionado"]]);
});
