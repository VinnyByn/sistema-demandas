/**
 * Registro de uso: avisa o banco quando a pessoa abre o sistema e, enquanto ele fica aberto, a cada poucos minutos.
 * Com isso o administrador vê quem está online, quando cada pessoa usou pela última vez e o histórico de entradas.
 * O e-mail vem do login (o banco não aceita outro). Se o SQL novo ainda não foi rodado, tudo fica desligado, sem erro.
 */
const DemandasUso = (function () {
  const INTERVALO_MS = 2 * 60 * 1000;
  /** Online = usou nos últimos 5 minutos (o sinal vai a cada 2 minutos enquanto a aba está visível). */
  const ONLINE_MS = 5 * 60 * 1000;

  let timer = null;
  let ativo = false;
  let indisponivel = false;

  function consulta() {
    return typeof DemandasConsulta !== "undefined" ? DemandasConsulta : null;
  }

  /** "Chrome · Windows", "Safari · iPhone"... só para o administrador reconhecer o aparelho. */
  function dispositivo(ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "") {
    const navegador = /Edg\//.test(ua)
      ? "Edge"
      : /OPR\/|Opera/.test(ua)
        ? "Opera"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /SamsungBrowser\//.test(ua)
            ? "Samsung Internet"
            : /Chrome\/|CriOS\//.test(ua)
              ? "Chrome"
              : /Safari\//.test(ua)
                ? "Safari"
                : "Navegador";
    const sistema = /iPhone/.test(ua)
      ? "iPhone"
      : /iPad/.test(ua)
        ? "iPad"
        : /Android/.test(ua)
          ? /Mobile/.test(ua)
            ? "Android (celular)"
            : "Android (tablet)"
          : /Windows/.test(ua)
            ? "Windows"
            : /Mac OS X|Macintosh/.test(ua)
              ? "Mac"
              : /Linux/.test(ua)
                ? "Linux"
                : "";
    return sistema ? `${navegador} · ${sistema}` : navegador;
  }

  function desligar() {
    clearInterval(timer);
    timer = null;
    ativo = false;
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", aoVoltarParaAba);
  }

  async function registrar(entrada) {
    const c = consulta();
    if (indisponivel || !c?.cliente()) return;
    try {
      await c.executar(c.cliente().rpc("acesso_registrar_uso", { p_dispositivo: dispositivo(), p_entrada: !!entrada }));
    } catch (erro) {
      // SQL ainda não rodado, ou a conta perdeu o acesso: para de tentar.
      if (c.ehRecursoAusente(erro) || erro?.code === "42501") {
        indisponivel = c.ehRecursoAusente(erro);
        desligar();
        return;
      }
      if (typeof DemandasLog !== "undefined") DemandasLog.aviso("Registro de uso", erro);
    }
  }

  function aoVoltarParaAba() {
    if (document.visibilityState === "visible") void registrar(false);
  }

  /** Chamado depois do login, com a nuvem conectada. Uma entrada por aba aberta; recarregar não conta de novo. */
  function iniciar(email) {
    const e = String(email || "").trim().toLowerCase();
    if (ativo || indisponivel || !e || !consulta()?.cliente()) return;
    ativo = true;
    let novaEntrada = true;
    try {
      const chave = `demandas-entrada:${e}`;
      novaEntrada = sessionStorage.getItem(chave) !== "1";
      sessionStorage.setItem(chave, "1");
    } catch (_) {}
    void registrar(novaEntrada);
    timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") void registrar(false);
    }, INTERVALO_MS);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", aoVoltarParaAba);
  }

  /** e-mail → { vistoEm, entrouEm, dispositivo }. null quando o recurso não existe (SQL não rodado). Só administrador lê. */
  async function lerVistos() {
    const c = consulta();
    if (!c?.cliente()) return null;
    try {
      const linhas = await c.executar(c.cliente().from("acessos_visto").select("email,visto_em,entrou_em,dispositivo"));
      const mapa = {};
      for (const l of linhas || []) mapa[String(l.email).toLowerCase()] = { vistoEm: l.visto_em, entrouEm: l.entrou_em, dispositivo: l.dispositivo || "" };
      return mapa;
    } catch (erro) {
      if (c.ehRecursoAusente(erro)) return null;
      throw erro;
    }
  }

  /** Últimas entradas de uma pessoa (mais recentes primeiro). Só administrador lê. */
  async function lerEntradas(email, limite = 30) {
    const c = consulta();
    if (!c?.cliente()) return null;
    try {
      const linhas = await c.executar(
        c.cliente().from("acessos_entradas").select("em,dispositivo").eq("email", String(email || "").toLowerCase()).order("em", { ascending: false }).limit(limite),
      );
      return (linhas || []).map((l) => ({ em: l.em, dispositivo: l.dispositivo || "" }));
    } catch (erro) {
      if (c.ehRecursoAusente(erro)) return null;
      throw erro;
    }
  }

  function estaOnline(vistoEm, agora = Date.now()) {
    const t = vistoEm ? Date.parse(vistoEm) : NaN;
    return Number.isFinite(t) && agora - t < ONLINE_MS;
  }

  return { iniciar, parar: desligar, lerVistos, lerEntradas, estaOnline, dispositivo, ONLINE_MS };
})();
