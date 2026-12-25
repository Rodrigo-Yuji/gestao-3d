-- Gestão 3D: etapa 1 (base).
-- Cole tudo no SQL Editor do projeto NOVO "gestao-3d" e clique em Run.
-- Pode ser executado mais de uma vez sem perder dados.

begin;

create or replace function public.preparar_linha()
returns trigger language plpgsql set search_path = '' as $$
declare agora bigint := floor(extract(epoch from clock_timestamp()) * 1000)::bigint;
begin
  -- Relógio adiantado em um aparelho não pode travar edições dos outros.
  new.alterado_em := least(new.alterado_em, agora);
  if tg_op = 'UPDATE' then
    -- Vale a edição mais recente: ignora versão antiga que chega atrasada.
    if new.alterado_em < old.alterado_em then return null; end if;
    new.user_id := old.user_id;
  end if;
  new.sincronizado_em := clock_timestamp();
  return new;
end $$;

-- Porcentagens em pontos-base (1250 = 12,50%). Vazio = ainda não preenchido.
create table if not exists public.configuracoes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id = 'padrao'),
  kwh_centesimos_centavo integer check (kwh_centesimos_centavo >= 0), -- R$ 0,9512 = 9512
  consumo_watts integer check (consumo_watts >= 0),
  desgaste_hora_centavos integer check (desgaste_hora_centavos >= 0),
  hora_trabalho_centavos integer check (hora_trabalho_centavos >= 0),
  falhas_bp integer check (falhas_bp between 0 and 10000),
  imposto_bp integer check (imposto_bp between 0 and 9999),
  margem_bp integer check (margem_bp between 0 and 9999),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table if not exists public.canais (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  nome text not null check (length(btrim(nome)) between 1 and 60),
  taxa_bp integer check (taxa_bp between 0 and 9999),
  taxa_fixa_centavos integer check (taxa_fixa_centavos >= 0),
  ativo boolean not null default true,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['configuracoes', 'canais'] loop
    execute format('create index if not exists %I on public.%I (user_id, sincronizado_em, id)', t || '_sinc', t);
    execute format('drop trigger if exists preparar on public.%I', t);
    execute format('create trigger preparar before insert or update on public.%I for each row execute function public.preparar_linha()', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists ler on public.%I', t);
    execute format('drop policy if exists criar on public.%I', t);
    execute format('drop policy if exists alterar on public.%I', t);
    execute format('create policy ler on public.%I for select to authenticated using (user_id = (select auth.uid()))', t);
    execute format('create policy criar on public.%I for insert to authenticated with check (user_id = (select auth.uid()))', t);
    execute format('create policy alterar on public.%I for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
  end loop;
end $$;

revoke all on function public.preparar_linha() from public, anon, authenticated;

commit;
