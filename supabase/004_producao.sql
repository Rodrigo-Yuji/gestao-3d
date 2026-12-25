-- Gestão 3D: etapa 4 (produção e produtos prontos). Depende de 003_vendas.sql.
-- Pode ser executado mais de uma vez sem perder dados.

begin;

-- Cada registro é uma impressão que terminou: deu certo, foi perdida ou refez uma peça.
create table if not exists public.producoes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  pedido_id text, -- vazio = produzido para o estoque
  item_id text,
  variacao_id text,
  descricao text not null check (length(btrim(descricao)) between 1 and 200),
  tipo text not null check (tipo in ('producao', 'perda', 'reimpressao')),
  quantidade integer not null check (quantidade between 1 and 100000),
  impressao_min integer not null check (impressao_min >= 0), -- total gasto de verdade
  custo_mc bigint not null check (custo_mc >= 0),            -- material, energia e desgaste do dia
  motivo text check (length(motivo) <= 200),
  data date not null,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, pedido_id) references public.pedidos (user_id, id),
  foreign key (user_id, item_id) references public.itens_pedido (user_id, id),
  foreign key (user_id, variacao_id) references public.variacoes (user_id, id),
  check ((pedido_id is null) = (item_id is null)),
  check (tipo = 'producao' or length(btrim(coalesce(motivo, ''))) > 0)
);
create index if not exists producoes_pedido on public.producoes (user_id, pedido_id);
create index if not exists producoes_item on public.producoes (user_id, item_id);
create index if not exists producoes_variacao on public.producoes (user_id, variacao_id);

alter table public.movimentos add column if not exists producao_id text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'movimentos_producao') then
    alter table public.movimentos add constraint movimentos_producao foreign key (user_id, producao_id) references public.producoes (user_id, id);
  end if;
end $$;
create index if not exists movimentos_producao on public.movimentos (user_id, producao_id);

-- Produtos prontos: o saldo é a soma dos movimentos, como nos materiais.
create table if not exists public.prontos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  variacao_id text not null,
  tipo text not null check (tipo in ('producao', 'venda', 'perda', 'ajuste', 'cancelamento')),
  quantidade integer not null,
  valor_centavos integer check (valor_centavos >= 0), -- perda: custo perdido
  pedido_id text,
  item_id text,
  producao_id text,
  motivo text check (length(motivo) <= 200),
  data date not null,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, variacao_id) references public.variacoes (user_id, id),
  foreign key (user_id, pedido_id) references public.pedidos (user_id, id),
  foreign key (user_id, item_id) references public.itens_pedido (user_id, id),
  foreign key (user_id, producao_id) references public.producoes (user_id, id),
  check (case when tipo in ('producao', 'cancelamento') then quantidade > 0 when tipo in ('venda', 'perda') then quantidade < 0 else true end)
);
create index if not exists prontos_variacao on public.prontos (user_id, variacao_id);
create index if not exists prontos_pedido on public.prontos (user_id, pedido_id);
create index if not exists prontos_item on public.prontos (user_id, item_id);
create index if not exists prontos_producao on public.prontos (user_id, producao_id);

do $$
declare t text;
begin
  foreach t in array array['producoes', 'prontos'] loop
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
