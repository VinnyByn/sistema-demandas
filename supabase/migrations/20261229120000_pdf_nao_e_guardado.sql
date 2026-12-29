-- O PDF do levantamento deixa de ser guardado: o site lê o arquivo no navegador, preenche os custos e o descarta.
--
-- ATENÇÃO: este arquivo APAGA DE VEZ os PDFs que estavam guardados em demanda_pdfs. Se quiser ficar com eles, baixe
-- antes um backup pelo site e rode: node scripts/extrair-pdfs-do-backup.mjs CAMINHO-DO-BACKUP.json PASTA
-- Os valores de custo dos projetos não mudam. Os backups antigos ainda têm os PDFs, até saírem da lista dos 30.

drop trigger if exists demandas_pdfs_limpar on public.demandas;

-- Igual à da base, mas ignora o PDF: uma aba com a versão antiga do site (ou um backup antigo importado) não o regrava.
create or replace function public.demanda_salvar(p_id text, p_campos jsonb, p_remover jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_atual jsonb;
  v_campos jsonb;
  v_remover jsonb;
begin
  perform public.acesso_exigir(array['escrita', 'admin']);
  select d.dados into v_atual from public.demandas d where d.id = p_id for update;
  -- Só vale para id novo: o id vai para atributos HTML na tela, e os antigos, importados, continuam podendo ser salvos.
  if not found and coalesce(p_id, '') !~ '^[A-Za-z0-9_.:-]{1,128}$' then
    raise exception 'Identificador de demanda inválido.' using errcode = '22023';
  end if;
  v_campos := public.demanda_campos_do_cliente(coalesce(v_atual, '{}'::jsonb), p_campos) - 'pdfLevantamento';
  v_remover := public.demanda_remocoes_do_cliente(p_remover);
  insert into public.demandas as d (id, dados)
  values (p_id, public.jsonb_remover(public.jsonb_mesclar('{}'::jsonb, v_campos), v_remover))
  on conflict (id) do update
    set dados = public.jsonb_remover(public.jsonb_mesclar(d.dados, v_campos), v_remover);
end $$;

revoke all on function public.demanda_salvar(text, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.demanda_salvar(text, jsonb, jsonb) to authenticated;

drop function if exists public.demanda_pdfs_limpar();
drop function if exists public.demanda_guardar_pdf(text, jsonb);
drop function if exists public.demanda_pdf_valido(text);
drop table if exists public.demanda_pdfs;

update public.demandas d set dados = d.dados - 'pdfLevantamento' where d.dados ? 'pdfLevantamento';
