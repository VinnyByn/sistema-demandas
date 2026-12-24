// PDF do levantamento fora da demanda: o banco separa o arquivo ao salvar, e só quem tem acesso lê o arquivo.
import "./helpers/ambiente.mjs";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { criarBancoDeTeste } from "./helpers/supabase-pglite.mjs";

const SEED = "vinicius.morais@example.com";
const META = {
  diarias: [],
  projetistas: {},
  deletedDemandaIds: [],
  deletedDiariaIds: [],
  roles: { [SEED]: "admin", "bia@x.com": "projetista", "caio@x.com": "visibilidade", "duda@x.com": "projetista" },
  disabledUsers: { "duda@x.com": true },
};
const PDF = "data:application/pdf;base64,JVBERi0xLjQK";
const PDF_2 = "data:application/pdf;base64,JVBERi0xLjcKJeLjz9M=";
const MIGRATION = new URL("../../supabase/migrations/20261224120000_pdf_fora_da_demanda.sql", import.meta.url);

let banco;
const como = (email) => banco.clienteUsuario(email);
const liberado = (r) => assert.equal(r.error, null, JSON.stringify(r.error));
const pdfsNoBanco = async () => (await banco.db.query(`select demanda_id, id, nome, conteudo from public.demanda_pdfs order by demanda_id, id`)).rows;
/** O que uma pessoa com acesso consegue ler: PDF descartado não aparece. */
const pdfsVisiveis = async () => (await (await como("bia@x.com")).from("demanda_pdfs").select("id").order("id")).data.map((p) => p.id);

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

test("salvar com PDF: o arquivo vai para demanda_pdfs e a demanda fica só com o nome", async () => {
  const bia = await como("bia@x.com");
  liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { titulo: "P", pdfLevantamento: { id: "a1", name: "custo.pdf", dataUrl: PDF, uploadedAt: "2026-12-01" } } }));
  assert.deepEqual((await banco.lerDemanda("d1")).pdfLevantamento, { id: "a1", name: "custo.pdf", uploadedAt: "2026-12-01", guardado: true });
  assert.deepEqual(await pdfsNoBanco(), [{ demanda_id: "d1", id: "a1", nome: "custo.pdf", conteudo: PDF }]);

  // Salvar de novo sem o arquivo (o app já não o tem) mantém o PDF guardado.
  liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { titulo: "P2", pdfLevantamento: { id: "a1", name: "custo.pdf", dataUrl: "" } } }));
  assert.deepEqual((await banco.lerDemanda("d1")).pdfLevantamento, { id: "a1", name: "custo.pdf", uploadedAt: "2026-12-01", guardado: true });
  assert.equal((await pdfsNoBanco()).length, 1);

  // Trocar o PDF: o novo fica guardado e a demanda aponta para ele.
  liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: { id: "a2", name: "novo.pdf", dataUrl: PDF_2 } } }));
  const pdf = (await banco.lerDemanda("d1")).pdfLevantamento;
  assert.equal(pdf.id, "a2");
  assert.equal(pdf.guardado, true);
  assert.equal("dataUrl" in pdf, false);
  assert.deepEqual(await pdfsVisiveis(), ["a2"], "o PDF trocado some na hora");

  // A marca de "editando" não mexe no PDF.
  liberado(await bia.rpc("demanda_presenca", { p_id: "d1", p_editing_by: { nome: "Bia" }, p_editing_at: "agora" }));
  assert.deepEqual(await pdfsVisiveis(), ["a2"]);

  // Remover o PDF da demanda: ninguém mais lê o arquivo.
  liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: null } }));
  assert.equal((await banco.lerDemanda("d1")).pdfLevantamento, null);
  assert.deepEqual(await pdfsVisiveis(), []);
});

test("excluir o projeto de vez apaga o PDF dele, e só o dele", async () => {
  const bia = await como("bia@x.com");
  liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: { id: "a1", name: "a.pdf", dataUrl: PDF } } }));
  liberado(await bia.rpc("demanda_salvar", { p_id: "d2", p_campos: { pdfLevantamento: { id: "a1", name: "b.pdf", dataUrl: PDF_2 } } }));
  liberado(await (await como(SEED)).rpc("demanda_excluir", { p_id: "d1" }));
  assert.deepEqual((await pdfsNoBanco()).map((p) => [p.demanda_id, p.id]), [["d2", "a1"]]);
});

test("remover e desfazer traz o PDF de volta; passadas 24 horas, ele é apagado de vez", async () => {
  const bia = await como("bia@x.com");
  const salvar = async (pdf) => liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: pdf } }));
  const semArquivo = { id: "a1", name: "c.pdf", dataUrl: "", guardado: true }; // o que o site guarda na foto do Desfazer
  await salvar({ id: "a1", name: "c.pdf", dataUrl: PDF });
  await salvar(null);
  assert.deepEqual(await pdfsVisiveis(), []);
  await salvar(semArquivo);
  assert.equal((await banco.lerDemanda("d1")).pdfLevantamento.guardado, true);
  assert.deepEqual(await pdfsVisiveis(), ["a1"]);

  await salvar(null);
  await banco.db.exec(`update public.demanda_pdfs set descartado_em = now() - interval '25 hours'`);
  liberado(await bia.rpc("demanda_salvar", { p_id: "d2", p_campos: { titulo: "Outro projeto" } }));
  assert.deepEqual(await pdfsNoBanco(), [], "salvar qualquer projeto limpa os vencidos");
  await salvar(semArquivo);
  assert.equal((await banco.lerDemanda("d1")).pdfLevantamento.guardado, false, "sem arquivo, o site mostra só o nome");
});

test("conteúdo que não é PDF não é guardado e não fica na demanda", async () => {
  const bia = await como("bia@x.com");
  for (const dataUrl of ["data:text/html,<script>alert(1)</script>", "javascript:alert(1)", `data:application/pdf;base64,${"A".repeat(900000)}`]) {
    liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: { id: "x", name: "x.pdf", dataUrl } } }));
    assert.deepEqual((await banco.lerDemanda("d1")).pdfLevantamento, { id: "x", name: "x.pdf", guardado: false });
  }
  assert.deepEqual(await pdfsNoBanco(), []);
});

test("PDF sem id ganha um id; o mesmo id em outra demanda não mistura os arquivos", async () => {
  const bia = await como("bia@x.com");
  liberado(await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: { name: "a.pdf", dataUrl: PDF } } }));
  const id = (await banco.lerDemanda("d1")).pdfLevantamento.id;
  assert.match(id, /^pdf-[0-9a-f]{16}$/);
  liberado(await bia.rpc("demanda_salvar", { p_id: "d2", p_campos: { pdfLevantamento: { id, name: "b.pdf", dataUrl: PDF_2 } } }));
  assert.deepEqual((await pdfsNoBanco()).map((p) => [p.demanda_id, p.conteudo]), [["d1", PDF], ["d2", PDF_2]]);
});

test("quem tem acesso lê o PDF; quem não tem, não; ninguém grava direto", async () => {
  liberado(await (await como("bia@x.com")).rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: { id: "a1", name: "c.pdf", dataUrl: PDF } } }));
  for (const email of ["bia@x.com", "caio@x.com", SEED]) {
    const { data, error } = await (await como(email)).from("demanda_pdfs").select("conteudo").eq("demanda_id", "d1").eq("id", "a1").maybeSingle();
    assert.equal(error, null);
    assert.equal(data?.conteudo, PDF, `${email} lê`);
  }
  for (const email of ["duda@x.com", "estranho@x.com"]) {
    const { data } = await (await como(email)).from("demanda_pdfs").select("conteudo");
    assert.deepEqual(data, [], `${email} não lê`);
  }
  const anon = await banco.clienteAnonimo().from("demanda_pdfs").select("conteudo");
  assert.ok(anon.error, "chave pública não lê");

  const bia = await como("bia@x.com");
  const direto = await bia.rpc("demanda_guardar_pdf", { p_demanda_id: "d1", p_campos: { pdfLevantamento: { id: "z", name: "z", dataUrl: PDF } } });
  assert.equal(direto.error?.code, "42501", "a função interna não é chamável pelo app");
  const sub = await banco.idDoUsuario("bia@x.com");
  await assert.rejects(
    banco.sqlComo("authenticated", { sub, role: "authenticated" }, `insert into public.demanda_pdfs (demanda_id, id, conteudo) values ('d1', 'y', $1)`, [PDF]),
    /permission denied/,
  );
  // Somente leitura não salva PDF.
  const caio = await (await como("caio@x.com")).rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: { id: "w", name: "w", dataUrl: PDF_2 } } });
  assert.equal(caio.error?.code, "42501");
  assert.equal((await pdfsNoBanco()).length, 1);
});

test("migração: PDFs que já estavam dentro das demandas saem de lá e vão para demanda_pdfs", async () => {
  await banco.semear([
    { id: "d1", dados: { titulo: "Com PDF", pdfLevantamento: { id: "a1", name: "custo.pdf", dataUrl: PDF, uploadedAt: "2026-01-01" } } },
    { id: "d2", dados: { titulo: "Sem cópia", pdfLevantamento: { id: "a2", name: "grande.pdf", dataUrl: "" } } },
    { id: "d3", dados: { titulo: "Sem PDF", pdfLevantamento: null } },
    { id: "d4", dados: { titulo: "Nada" } },
  ]);
  const sql = fs.readFileSync(MIGRATION, "utf8");
  await banco.db.exec(sql);
  await banco.db.exec(sql); // de novo: não muda nada
  assert.deepEqual((await banco.lerDemanda("d1")).pdfLevantamento, { id: "a1", name: "custo.pdf", uploadedAt: "2026-01-01", guardado: true });
  assert.deepEqual((await banco.lerDemanda("d2")).pdfLevantamento, { id: "a2", name: "grande.pdf", guardado: false });
  assert.equal((await banco.lerDemanda("d3")).pdfLevantamento, null);
  assert.equal("pdfLevantamento" in (await banco.lerDemanda("d4")), false);
  assert.deepEqual(await pdfsNoBanco(), [{ demanda_id: "d1", id: "a1", nome: "custo.pdf", conteudo: PDF }]);
});
