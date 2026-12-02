-- O e-mail do administrador principal sai do código (o repositório é público) e passa a morar no cofre do Supabase.
-- ANTES de rodar este arquivo, guarde o e-mail no cofre (troque pelo e-mail do administrador principal):
--   select vault.create_secret('email-do-admin', 'admin_principal_email');
-- Para trocar depois: select vault.update_secret((select id from vault.secrets where name = 'admin_principal_email'), 'novo-email');

do $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'admin_principal_email') then
    raise exception 'Guarde antes o e-mail do administrador principal no cofre: select vault.create_secret(''email-do-admin'', ''admin_principal_email'');';
  end if;
end $$;

create or replace function public.acesso_principal_email()
returns text language sql stable security definer set search_path = '' as $$
  select nullif(lower(btrim(s.decrypted_secret)), '') from vault.decrypted_secrets s where s.name = 'admin_principal_email' limit 1
$$;

-- Lê o cofre: deixa de ser "imutável" (o resultado pode mudar se o e-mail for trocado).
create or replace function public.acesso_nivel_de(p_email text, p_meta jsonb)
returns text language plpgsql stable set search_path = '' as $$
declare
  v_papel_salvo jsonb := p_meta -> 'roles' -> p_email;
  v_papel text := case when jsonb_typeof(v_papel_salvo) = 'string' then lower(v_papel_salvo #>> '{}') else '' end;
begin
  if coalesce(p_email, '') = '' then return ''; end if;
  if p_email = public.acesso_principal_email() then return 'admin'; end if;
  if v_papel = '' or public.acesso_marcado(p_meta -> 'purgedUsers' -> p_email) then return ''; end if;
  if public.acesso_marcado(p_meta -> 'disabledUsers' -> p_email) then return ''; end if;
  if v_papel in ('admin', 'administrador', 'administrator') then return 'admin'; end if;
  if v_papel in ('projetista') then return 'escrita'; end if;
  return 'leitura';
end $$;

revoke all on function public.acesso_principal_email(), public.acesso_nivel_de(text, jsonb) from public, anon, authenticated;
grant execute on function public.acesso_principal_email(), public.acesso_nivel_de(text, jsonb) to service_role;
