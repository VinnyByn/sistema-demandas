// O PDF do levantamento não é guardado: o banco ignora o arquivo, e a migration apaga os que já existiam.
import "./helpers/ambiente.mjs";
import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { criarBancoDeTeste } from "./helpers/supabase-pglite.mjs";

const PDF = "data:application/pdf;base64,JVBERi0xLjQK";
const migration = (nome) => fs.readFileSync(new URL(`../../supabase/migrations/${nome}.sql`, import.meta.url), "utf8");
const custo = { temLevantamento: true, valorProjeto: 1000 };

let banco;
before(async () => {
  banco = await criarBancoDeTeste();
});
after(async () => {
  await banco.db.close();
});
beforeEach(async () => {
  await banco.limpar();
  await banco.definirMeta({ diarias: [], projetistas: {}, deletedDemandaIds: [], deletedDiariaIds: [], roles: { "bia@x.com": "projetista" } });
});

test("salvar com PDF (aba antiga ou backup importado): os custos ficam, o PDF é ignorado", async () => {
  const bia = await banco.clienteUsuario("bia@x.com");
  for (const titulo of ["Nova", "Editada"]) {
    const { error } = await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { titulo, custo, pdfLevantamento: { id: "a", name: "c.pdf", dataUrl: PDF } } });
    assert.equal(error, null, JSON.stringify(error));
    assert.deepEqual(await banco.lerDemanda("d1"), { titulo, custo });
  }
});

test("migração: apaga os PDFs guardados e o resto do projeto não muda; rodar de novo não dá erro", async () => {
  await banco.db.exec(migration("20261224120000_pdf_fora_da_demanda")); // como está hoje em produção
  await banco.semear([{ id: "d1", dados: { titulo: "Antigo", custo } }, { id: "d2", dados: { titulo: "Sem PDF" } }]);
  const bia = await banco.clienteUsuario("bia@x.com");
  await bia.rpc("demanda_salvar", { p_id: "d1", p_campos: { pdfLevantamento: { id: "a", name: "c.pdf", dataUrl: PDF } } });
  assert.equal((await banco.lerDemanda("d1")).pdfLevantamento.guardado, true);

  for (const vez of [1, 2]) {
    void vez;
    await banco.db.exec(migration("20261229120000_pdf_nao_e_guardado"));
  }
  assert.deepEqual(await banco.lerDemanda("d1"), { titulo: "Antigo", custo });
  assert.deepEqual(await banco.lerDemanda("d2"), { titulo: "Sem PDF" });
  const { rows } = await banco.db.query(`select to_regclass('public.demanda_pdfs') as tabela`);
  assert.equal(rows[0].tabela, null);
  assert.equal((await bia.rpc("demanda_salvar", { p_id: "d2", p_campos: { titulo: "Ainda salva" } })).error, null);
});

test("extrair-pdfs-do-backup: salva os arquivos, sem sobrescrever nem sair da pasta", () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "pdfs-"));
  try {
    const backup = path.join(pasta, "b.json");
    const saida = path.join(pasta, "saida");
    const com = (titulo, name, dataUrl = PDF) => ({ id: titulo, titulo, pdfLevantamento: { name, dataUrl } });
    fs.writeFileSync(backup, JSON.stringify({ demandas: [com("Rota A", "custo.pdf"), com("Rota A", "custo.pdf"), com("../../fora", "x/y.pdf"), com("Grande", "g.pdf", ""), { id: "z", titulo: "Sem" }] }));
    const texto = execFileSync(process.execPath, [fileURLToPath(new URL("../../scripts/extrair-pdfs-do-backup.mjs", import.meta.url)), backup, saida], { encoding: "utf8" });
    assert.match(texto, /^3 PDF\(s\) salvos/);
    assert.match(texto, /1 projeto\(s\) tinham só o nome[\s\S]*Grande/);
    assert.deepEqual(fs.readdirSync(saida).sort(), ["Rota A - custo (2).pdf", "Rota A - custo.pdf", "_.._fora - x_y.pdf"]);
    assert.equal(fs.readFileSync(path.join(saida, "Rota A - custo.pdf"), "utf8"), "%PDF-1.4\n");
    assert.deepEqual(fs.readdirSync(pasta).sort(), ["b.json", "saida"]);
  } finally {
    fs.rmSync(pasta, { recursive: true });
  }
});
