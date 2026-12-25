-- Gestão 3D: etapa 6 (histórico de alterações). Depende de 005_financeiro.sql.
-- Pode ser executado mais de uma vez sem perder dados.

begin;

create table if not exists public.historico (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  tabela text not null check (length(tabela) between 1 and 40),
  registro_id text not null check (length(registro_id) between 1 and 64),
  grupo_id text not null check (length(grupo_id) between 1 and 64), -- o pedido, no caso de itens e pagamentos
  acao text not null check (acao in ('criou', 'alterou', 'excluiu', 'restaurou')),
  rotulo text not null check (length(rotulo) between 1 and 200),
  mudancas jsonb not null default '[]' check (jsonb_typeof(mudancas) = 'array'), -- dado pessoal entra só como nome do campo
  em bigint not null,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

-- O que entrou no histórico não muda mais. O update é aceito e ignorado, para o reenvio do app não falhar.
create or replace function public.ignorar_alteracao()
returns trigger language plpgsql set search_path = '' as $$ begin return null; end $$;
revoke all on function public.ignorar_alteracao() from public, anon, authenticated;

create index if not exists historico_sinc on public.historico (user_id, sincronizado_em, id);
drop trigger if exists imutavel on public.historico;
create trigger imutavel before update on public.historico for each row execute function public.ignorar_alteracao();
drop trigger if exists preparar on public.historico;
create trigger preparar before insert on public.historico for each row execute function public.preparar_linha();
alter table public.historico enable row level security;
drop policy if exists ler on public.historico;
drop policy if exists criar on public.historico;
drop policy if exists alterar on public.historico;
create policy ler on public.historico for select to authenticated using (user_id = (select auth.uid()));
create policy criar on public.historico for insert to authenticated with check (user_id = (select auth.uid()));
create policy alterar on public.historico for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.historico from anon, authenticated;
grant select, insert, update on public.historico to authenticated;

commit;
