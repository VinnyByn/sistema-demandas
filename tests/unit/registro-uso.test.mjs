// Registro de uso (online, visto por último, entradas) e histórico de acessos gravado pelo banco.
import "./helpers/ambiente.mjs"; // antes dos outros: define o administrador principal de teste
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { criarBancoDeTeste } from "./helpers/supabase-pglite.mjs";

const META = {
  diarias: [],
  projetistas: {},
  deletedDemandaIds: [],
  deletedDiariaIds: [],
  roles: { "ana@x.com": "admin", "bia@x.com": "projetista", "caio@x.com": "visibilidade", "duda@x.com": "projetista" },
  disabledUsers: { "duda@x.com": true },
  purgedUsers: {},
  userDisplayNames: {},
  userRegionals: {},
  userHomes: {},
};

let banco;
const como = (email) => banco.clienteUsuario(email);
const linhas = async (sql, valores = []) => (await banco.db.query(sql, valores)).rows;

before(async () => {
  banco = await criarBancoDeTeste();
});
after(async () => {
  await banco.db.close();
});
beforeEach(async () => {
  await banco.limpar();
  await banco.definirMeta(META);
});

test("uso: quem tem acesso registra o próprio uso; recarregar em 20 min não vira nova entrada", async () => {
  const bia = await como("bia@x.com");
  assert.equal((await bia.rpc("acesso_registrar_uso", { p_dispositivo: "Chrome · Windows", p_entrada: true })).error, null);
  assert.equal((await bia.rpc("acesso_registrar_uso", { p_dispositivo: "Chrome · Windows", p_entrada: true })).error, null);
  assert.equal((await bia.rpc("acesso_registrar_uso", { p_dispositivo: null, p_entrada: false })).error, null);
  const visto = await linhas(`select email, dispositivo, entrou_em is not null as entrou from public.acessos_visto`);
  assert.deepEqual(visto, [{ email: "bia@x.com", dispositivo: "Chrome · Windows", entrou: true }], "uma linha por pessoa, mantém o dispositivo");
  assert.equal((await linhas(`select 1 from public.acessos_entradas where email = 'bia@x.com'`)).length, 1, "a recarga não contou como entrada");

  // Uma entrada antiga (mais de 20 min) libera a próxima; mais de 90 dias é apagada.
  await banco.db.exec(`update public.acessos_entradas set em = now() - interval '30 minutes'`);
  await banco.db.exec(`insert into public.acessos_entradas (email, em) values ('bia@x.com', now() - interval '100 days')`);
  await bia.rpc("acesso_registrar_uso", { p_dispositivo: "Safari · iPhone", p_entrada: true });
  const entradas = await linhas(`select dispositivo from public.acessos_entradas where email = 'bia@x.com' order by em desc`);
  assert.deepEqual(entradas.map((e) => e.dispositivo), ["Safari · iPhone", "Chrome · Windows"], "entrou de novo; a de 100 dias foi apagada");
});

test("uso: o e-mail vem do login (ninguém registra no nome de outro); sem acesso não registra", async () => {
  const caio = await como("caio@x.com");
  const tentativa = await caio.rpc("acesso_registrar_uso", { p_dispositivo: "x", p_entrada: true, p_email: "ana@x.com" });
  assert.ok(tentativa.error, "não existe como informar o e-mail");
  await caio.rpc("acesso_registrar_uso", { p_dispositivo: "x", p_entrada: true });
  assert.deepEqual((await linhas(`select email from public.acessos_visto`)).map((l) => l.email), ["caio@x.com"]);
  for (const email of ["duda@x.com", "estranho@x.com"]) {
    const { error } = await (await como(email)).rpc("acesso_registrar_uso", { p_dispositivo: "x", p_entrada: true });
    assert.equal(error?.code, "42501", `${email} (desabilitado ou sem acesso) não registra`);
  }
  const { error } = await banco.clienteAnonimo().rpc("acesso_registrar_uso", { p_dispositivo: "x", p_entrada: true });
  assert.ok(error, "a chave pública não registra");
});

test("uso: só administrador lê quem está online e as entradas; ninguém grava direto nas tabelas", async () => {
  await (await como("bia@x.com")).rpc("acesso_registrar_uso", { p_dispositivo: "Chrome · Windows", p_entrada: true });
  const ana = await como("ana@x.com");
  assert.deepEqual((await ana.from("acessos_visto").select("email")).data.map((l) => l.email), ["bia@x.com"]);
  assert.equal((await ana.from("acessos_entradas").select("email")).data.length, 1);
  for (const email of ["bia@x.com", "caio@x.com"]) {
    const cliente = await como(email);
    assert.deepEqual((await cliente.from("acessos_visto").select("email")).data, [], `${email} não vê quem está online`);
    assert.deepEqual((await cliente.from("acessos_entradas").select("email")).data, [], `${email} não vê as entradas`);
  }
  const claims = { sub: await banco.idDoUsuario("ana@x.com"), role: "authenticated", email: "ana@x.com" };
  await assert.rejects(banco.sqlComo("authenticated", claims, `insert into public.acessos_entradas (email) values ('x@x.com')`));
  await assert.rejects(banco.sqlComo("authenticated", claims, `update public.acessos_visto set visto_em = now()`));
});

test("histórico: salvar acessos registra no banco, na mesma operação, cada mudança com quem fez", async () => {
  const ana = await como("ana@x.com");
  const { error } = await ana.rpc("acessos_salvar_e_registrar", {
    p_campos: {
      roles: { ...META.roles, "bia@x.com": "visibilidade", "eva@x.com": "projetista", "duda@x.com": undefined },
      disabledUsers: { "caio@x.com": true },
      purgedUsers: {},
      userRegionals: { "bia@x.com": "Norte" },
      userDisplayNames: { "caio@x.com": "Caio Rocha" },
      userHomes: { "bia@x.com": { esteira: "b2b", neon: true, m93: true } },
    },
  });
  assert.equal(error, null);
  const hist = await linhas(`select por, alvo, acao, de, para from public.acessos_historico order by alvo, acao`);
  assert.deepEqual(hist, [
    { por: "ana@x.com", alvo: "bia@x.com", acao: "esteira", de: "operacional", para: "b2b" },
    { por: "ana@x.com", alvo: "bia@x.com", acao: "papel", de: "projetista", para: "visibilidade" },
    { por: "ana@x.com", alvo: "bia@x.com", acao: "regional", de: null, para: "Norte" },
    { por: "ana@x.com", alvo: "bia@x.com", acao: "tema-93", de: null, para: "liberado" },
    { por: "ana@x.com", alvo: "bia@x.com", acao: "tema-neon", de: null, para: "liberado" },
    { por: "ana@x.com", alvo: "caio@x.com", acao: "desabilitado", de: null, para: null },
    { por: "ana@x.com", alvo: "caio@x.com", acao: "nome", de: null, para: "Caio Rocha" },
    { por: "ana@x.com", alvo: "duda@x.com", acao: "removido", de: "projetista", para: null },
    { por: "ana@x.com", alvo: "eva@x.com", acao: "adicionado", de: null, para: "projetista" },
  ]);
  assert.equal((await banco.lerMeta()).roles["eva@x.com"], "projetista", "a mudança foi salva");

  // Salvar de novo sem mudar nada não registra nada.
  const antes = (await linhas(`select count(*)::int as n from public.acessos_historico`))[0].n;
  await ana.rpc("acessos_salvar_e_registrar", { p_campos: { roles: (await banco.lerMeta()).roles } });
  assert.equal((await linhas(`select count(*)::int as n from public.acessos_historico`))[0].n, antes);
});

test("histórico: quem não é administrador não salva nem registra; o histórico só é lido por administrador", async () => {
  for (const email of ["bia@x.com", "caio@x.com", "duda@x.com", "estranho@x.com"]) {
    const { error } = await (await como(email)).rpc("acessos_salvar_e_registrar", { p_campos: { roles: { [email]: "admin" } } });
    assert.equal(error?.code, "42501", email);
  }
  assert.deepEqual(await banco.lerMeta(), META);
  assert.deepEqual(await linhas(`select * from public.acessos_historico`), []);
});
