-- Registro de uso: quem está online, quando cada pessoa usou o sistema pela última vez e o histórico de entradas.
-- E o histórico de mudanças de acesso passa a ser gravado pelo próprio banco, na mesma operação que salva a mudança.
-- Só administradores leem. Cada pessoa só registra o próprio uso (o e-mail vem do login, não do navegador).

-- ---------- Visto por último (uma linha por pessoa) e entradas (uma linha por vez que entrou) ----------
create table if not exists public.acessos_visto (
  email text primary key,
  visto_em timestamptz not null default now(),
  entrou_em timestamptz,
  dispositivo text
);

create table if not exists public.acessos_entradas (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  em timestamptz not null default now(),
  dispositivo text
);
create index if not exists acessos_entradas_email_em_idx on public.acessos_entradas (email, em desc);
create index if not exists acessos_entradas_em_idx on public.acessos_entradas (em);

alter table public.acessos_visto enable row level security;
alter table public.acessos_entradas enable row level security;

drop policy if exists visto_ler on public.acessos_visto;
create policy visto_ler on public.acessos_visto
  for select to authenticated
  using ((select public.acesso_nivel()) = 'admin');

drop policy if exists entradas_ler on public.acessos_entradas;
create policy entradas_ler on public.acessos_entradas
  for select to authenticated
  using ((select public.acesso_nivel()) = 'admin');

revoke all on public.acessos_visto, public.acessos_entradas from public, anon, authenticated;
grant select on public.acessos_visto, public.acessos_entradas to authenticated;
grant all on public.acessos_visto, public.acessos_entradas to service_role;

-- Chamada pelo site ao abrir (p_entrada = true) e a cada poucos minutos enquanto está aberto (p_entrada = false).
-- Recarregar a página não conta como nova entrada: dentro de 20 minutos da anterior, só atualiza o "visto por último".
-- Entradas com mais de 90 dias são apagadas.
create or replace function public.acesso_registrar_uso(p_dispositivo text, p_entrada boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_email text := public.acesso_email();
  v_dispositivo text := nullif(left(btrim(coalesce(p_dispositivo, '')), 80), '');
begin
  perform public.acesso_exigir(array['leitura', 'escrita', 'admin']);
  insert into public.acessos_visto as v (email, visto_em, entrou_em, dispositivo)
  values (v_email, now(), case when p_entrada then now() end, v_dispositivo)
  on conflict (email) do update set
    visto_em = now(),
    entrou_em = case when p_entrada then now() else v.entrou_em end,
    dispositivo = coalesce(excluded.dispositivo, v.dispositivo);
  if p_entrada and not exists (
    select 1 from public.acessos_entradas e where e.email = v_email and e.em > now() - interval '20 minutes'
  ) then
    insert into public.acessos_entradas (email, dispositivo) values (v_email, v_dispositivo);
  end if;
  delete from public.acessos_entradas e where e.em < now() - interval '90 days';
end $$;

-- ---------- Histórico de mudanças de acesso gravado pelo banco ----------
-- O que mudou entre dois retratos do meta (papéis, desabilitado, nome, regional, tela inicial, temas).
create or replace function public.acessos_diferencas(p_antes jsonb, p_depois jsonb)
returns table (alvo text, acao text, de text, para text)
language plpgsql stable set search_path = '' as $$
declare
  v_email text;
  v_r0 text; v_r1 text;
  v_t0 text; v_t1 text;
begin
  for v_email in
    select k from (
      select jsonb_object_keys(coalesce(p_antes -> 'roles', '{}'::jsonb)) as k
      union
      select jsonb_object_keys(coalesce(p_depois -> 'roles', '{}'::jsonb))
    ) emails order by k
  loop
    v_r0 := p_antes -> 'roles' ->> v_email;
    v_r1 := p_depois -> 'roles' ->> v_email;
    if v_r0 is null and v_r1 is not null then
      alvo := v_email; acao := 'adicionado'; de := null; para := v_r1; return next; continue;
    end if;
    if v_r0 is not null and v_r1 is null then
      alvo := v_email; acao := 'removido'; de := v_r0; para := null; return next; continue;
    end if;
    if v_r0 is distinct from v_r1 then
      alvo := v_email; acao := 'papel'; de := v_r0; para := v_r1; return next;
    end if;
    if public.acesso_marcado(p_antes -> 'disabledUsers' -> v_email) <> public.acesso_marcado(p_depois -> 'disabledUsers' -> v_email) then
      alvo := v_email; de := null; para := null;
      acao := case when public.acesso_marcado(p_depois -> 'disabledUsers' -> v_email) then 'desabilitado' else 'habilitado' end;
      return next;
    end if;
    v_t0 := coalesce(p_antes -> 'userDisplayNames' ->> v_email, '');
    v_t1 := coalesce(p_depois -> 'userDisplayNames' ->> v_email, '');
    if v_t0 <> v_t1 then
      alvo := v_email; acao := 'nome'; de := nullif(v_t0, ''); para := nullif(v_t1, ''); return next;
    end if;
    v_t0 := coalesce(p_antes -> 'userRegionals' ->> v_email, '');
    v_t1 := coalesce(p_depois -> 'userRegionals' ->> v_email, '');
    if v_t0 <> v_t1 then
      alvo := v_email; acao := 'regional'; de := nullif(v_t0, ''); para := nullif(v_t1, ''); return next;
    end if;
    v_t0 := case when p_antes -> 'userHomes' -> v_email ->> 'esteira' = 'b2b' then 'b2b' else 'operacional' end;
    v_t1 := case when p_depois -> 'userHomes' -> v_email ->> 'esteira' = 'b2b' then 'b2b' else 'operacional' end;
    if v_t0 <> v_t1 then
      alvo := v_email; acao := 'esteira'; de := v_t0; para := v_t1; return next;
    end if;
    if coalesce(p_antes -> 'userHomes' -> v_email -> 'neon' = 'true'::jsonb, false)
       <> coalesce(p_depois -> 'userHomes' -> v_email -> 'neon' = 'true'::jsonb, false) then
      alvo := v_email; acao := 'tema-neon'; de := null;
      para := case when coalesce(p_depois -> 'userHomes' -> v_email -> 'neon' = 'true'::jsonb, false) then 'liberado' else 'bloqueado' end;
      return next;
    end if;
    if coalesce(p_antes -> 'userHomes' -> v_email -> 'm93' = 'true'::jsonb, false)
       <> coalesce(p_depois -> 'userHomes' -> v_email -> 'm93' = 'true'::jsonb, false) then
      alvo := v_email; acao := 'tema-93'; de := null;
      para := case when coalesce(p_depois -> 'userHomes' -> v_email -> 'm93' = 'true'::jsonb, false) then 'liberado' else 'bloqueado' end;
      return next;
    end if;
  end loop;
end $$;

-- Igual a acessos_salvar, mas registra o que mudou na mesma transação: ou salva e registra, ou nenhum dos dois.
create or replace function public.acessos_salvar_e_registrar(p_campos jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_mapas jsonb;
  v_antes jsonb;
  v_depois jsonb;
begin
  perform public.acesso_exigir(array['admin']);
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_mapas
    from jsonb_each(p_campos)
   where key in ('roles', 'disabledUsers', 'purgedUsers', 'userRegionals', 'userDisplayNames', 'userHomes');
  select m.dados into v_antes from public.sistema_meta m where m.id = 'meta' for update;
  update public.sistema_meta m set dados = m.dados || v_mapas where m.id = 'meta' returning m.dados into v_depois;
  insert into public.acessos_historico (por, alvo, acao, de, para)
  select public.acesso_email(), left(d.alvo, 200), d.acao, left(d.de, 200), left(d.para, 200)
    from public.acessos_diferencas(coalesce(v_antes, '{}'::jsonb), coalesce(v_depois, '{}'::jsonb)) d;
end $$;

revoke all on function
  public.acesso_registrar_uso(text, boolean),
  public.acessos_diferencas(jsonb, jsonb),
  public.acessos_salvar_e_registrar(jsonb)
from public, anon, authenticated;

grant execute on function
  public.acesso_registrar_uso(text, boolean),
  public.acessos_salvar_e_registrar(jsonb)
to authenticated;

grant execute on function public.acessos_diferencas(jsonb, jsonb) to service_role;
