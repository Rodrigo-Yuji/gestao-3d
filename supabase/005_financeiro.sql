-- Gestão 3D: etapa 5 (despesas, recorrências e metas). Depende de 004_producao.sql.
-- Pode ser executado mais de uma vez sem perder dados.

begin;

create table if not exists public.recorrencias (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  descricao text not null check (length(btrim(descricao)) between 1 and 120),
  categoria text not null check (length(btrim(categoria)) between 1 and 40),
  valor_centavos integer not null check (valor_centavos > 0),
  so_caixa boolean not null default false,
  dia integer not null check (dia between 1 and 31),
  inicio date not null,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

create table if not exists public.despesas (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64), -- recorrente: <recorrencia>:<AAAA-MM>, para não duplicar entre aparelhos
  descricao text not null check (length(btrim(descricao)) between 1 and 120),
  categoria text not null check (length(btrim(categoria)) between 1 and 40),
  valor_centavos integer not null check (valor_centavos > 0),
  so_caixa boolean not null default false, -- true = já está no custo das peças; não desconta do lucro outra vez
  data date not null, -- vencimento
  paga_em date,
  recorrencia_id text,
  observacao text check (length(observacao) <= 300),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, recorrencia_id) references public.recorrencias (user_id, id)
);
create index if not exists despesas_recorrencia on public.despesas (user_id, recorrencia_id);

create table if not exists public.metas (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (id ~ '^\d{4}-\d\d$'), -- mês
  faturamento_centavos integer check (faturamento_centavos >= 0),
  lucro_centavos integer check (lucro_centavos >= 0),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['recorrencias', 'despesas', 'metas'] loop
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

commit;
