-- O PDF do levantamento de custo sai de dentro da demanda.
-- Antes, o arquivo (até ~900 KB) ia junto em `demandas.dados`: cada alteração no projeto, cada marca de "editando" e
-- cada recarga mandavam o PDF de novo para todo mundo conectado, e isso estourava o tráfego de saída do plano.
-- Agora o conteúdo fica em `demanda_pdfs`, que não está no tempo real e só é lida quando alguém clica para abrir o PDF.
-- Na demanda fica só { id, name, uploadedAt, guardado }.
--
-- O app continua mandando o PDF novo em `pdfLevantamento.dataUrl` ao salvar: é `demanda_salvar` que separa o arquivo.
-- Assim, uma aba com a versão antiga do site aberta também não volta a gravar o PDF dentro da demanda.
-- Um PDF trocado ou removido continua guardado: uma aba desatualizada pode voltar a apontar para ele.

create table if not exists public.demanda_pdfs (
  demanda_id text not null,
  id text not null,
  nome text not null default '',
  conteudo text not null,
  enviado_em timestamptz not null default now(),
  primary key (demanda_id, id)
);

alter table public.demanda_pdfs enable row level security;

drop policy if exists demanda_pdfs_ler on public.demanda_pdfs;
create policy demanda_pdfs_ler on public.demanda_pdfs
  for select to authenticated
  using ((select public.acesso_nivel()) <> '');

revoke all on public.demanda_pdfs from public, anon, authenticated;
grant select on public.demanda_pdfs to authenticated;
grant all on public.demanda_pdfs to service_role;

-- Mesma regra do app (normalizePdfLevantamento): só PDF em base64 e abaixo de 900 mil caracteres.
create or replace function public.demanda_pdf_valido(p_conteudo text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(
    length(p_conteudo) between 1 and 899999
    and p_conteudo ~ '^data:(application/(pdf|x-pdf|octet-stream))?;base64,[A-Za-z0-9+/=]*$',
    false
  )
$$;

-- Recebe os campos da demanda e devolve os mesmos campos sem o conteúdo do PDF, que vai para demanda_pdfs.
-- `guardado` diz se o arquivo daquele id está em demanda_pdfs: é o que o app usa para oferecer "Abrir PDF".
create or replace function public.demanda_guardar_pdf(p_demanda_id text, p_campos jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_pdf jsonb := p_campos -> 'pdfLevantamento';
  v_conteudo text;
  v_id text;
begin
  if v_pdf is null or jsonb_typeof(v_pdf) <> 'object' then
    return p_campos;
  end if;
  v_conteudo := v_pdf ->> 'dataUrl';
  v_id := nullif(btrim(coalesce(v_pdf ->> 'id', '')), '');
  if public.demanda_pdf_valido(v_conteudo) then
    v_id := coalesce(v_id, 'pdf-' || left(md5(v_conteudo), 16));
    insert into public.demanda_pdfs as p (demanda_id, id, nome, conteudo)
    values (p_demanda_id, v_id, left(coalesce(v_pdf ->> 'name', ''), 300), v_conteudo)
    on conflict (demanda_id, id) do update
      set nome = excluded.nome, conteudo = excluded.conteudo, enviado_em = now()
      where p.conteudo is distinct from excluded.conteudo or p.nome is distinct from excluded.nome;
  end if;
  return jsonb_set(
    p_campos,
    '{pdfLevantamento}',
    (v_pdf - 'dataUrl')
      || case when v_id is null then '{}'::jsonb else jsonb_build_object('id', v_id) end
      || jsonb_build_object('guardado', v_id is not null and exists (
           select 1 from public.demanda_pdfs p where p.demanda_id = p_demanda_id and p.id = v_id
         ))
  );
end $$;

-- Igual à da base, mais a separação do PDF.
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
  v_campos := public.demanda_guardar_pdf(p_id, public.demanda_campos_do_cliente(coalesce(v_atual, '{}'::jsonb), p_campos));
  v_remover := public.demanda_remocoes_do_cliente(p_remover);
  insert into public.demandas as d (id, dados)
  values (p_id, public.jsonb_remover(public.jsonb_mesclar('{}'::jsonb, v_campos), v_remover))
  on conflict (id) do update
    set dados = public.jsonb_remover(public.jsonb_mesclar(d.dados, v_campos), v_remover);
end $$;

revoke all on function
  public.demanda_pdf_valido(text),
  public.demanda_guardar_pdf(text, jsonb),
  public.demanda_salvar(text, jsonb, jsonb)
from public, anon, authenticated;

grant execute on function public.demanda_salvar(text, jsonb, jsonb) to authenticated;

-- PDFs que já estavam dentro das demandas: vão para demanda_pdfs e saem de `dados`. Rodar de novo não muda nada.
update public.demandas d
   set dados = public.demanda_guardar_pdf(d.id, d.dados)
 where d.dados -> 'pdfLevantamento' ? 'dataUrl';
