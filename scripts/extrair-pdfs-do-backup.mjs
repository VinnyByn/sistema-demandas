// Salva em uma pasta os PDFs de levantamento que estão dentro de um backup (JSON) baixado pelo site.
// Uso: node scripts/extrair-pdfs-do-backup.mjs CAMINHO-DO-BACKUP.json PASTA
import fs from "node:fs";
import path from "node:path";

const [arquivo, pasta] = process.argv.slice(2);
if (!arquivo || !pasta) {
  console.error("Uso: node scripts/extrair-pdfs-do-backup.mjs CAMINHO-DO-BACKUP.json PASTA");
  process.exit(1);
}

const nomeSeguro = (texto) => String(texto || "").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/^\.+/, "").trim().slice(0, 80);

const { demandas } = JSON.parse(fs.readFileSync(arquivo, "utf8"));
fs.mkdirSync(pasta, { recursive: true });
let salvos = 0;
const semArquivo = [];
for (const demanda of demandas || []) {
  const pdf = demanda.pdfLevantamento;
  if (!pdf?.name) continue;
  const base64 = /^data:[^,]*;base64,(.+)$/s.exec(pdf.dataUrl || "")?.[1];
  if (!base64) {
    semArquivo.push(demanda.titulo || demanda.id);
    continue;
  }
  const base = `${nomeSeguro(demanda.titulo) || nomeSeguro(demanda.id)} - ${nomeSeguro(pdf.name).replace(/\.pdf$/i, "")}`;
  let destino = path.join(pasta, `${base}.pdf`);
  for (let n = 2; fs.existsSync(destino); n++) destino = path.join(pasta, `${base} (${n}).pdf`);
  fs.writeFileSync(destino, Buffer.from(base64, "base64"));
  salvos += 1;
}
console.log(`${salvos} PDF(s) salvos em ${path.resolve(pasta)}`);
if (semArquivo.length) console.log(`${semArquivo.length} projeto(s) tinham só o nome do PDF, sem o arquivo:\n- ${semArquivo.join("\n- ")}`);
