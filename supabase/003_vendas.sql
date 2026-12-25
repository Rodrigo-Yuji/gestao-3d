-- Gestão 3D: etapa 3 (clientes, pedidos e pagamentos). Depende de 002_estoque_produtos.sql.
-- Pode ser executado mais de uma vez sem perder dados.
-- Sufixo _mc = milésimos de centavo (usado só dentro da cópia do custo).

begin;

alter table public.configuracoes add column if not exists negocio_nome text check (length(negocio_nome) <= 80);
alter table public.configuracoes add column if not exists negocio_contato text check (length(negocio_contato) <= 200);
-- true = conteúdo apagado a pedido do cliente (LGPD); o arquivo também sai do Storage.
alter table public.anexos add column if not exists apagado boolean not null default false;

create table if not exists public.clientes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  nome text not null check (length(btrim(nome)) between 1 and 100),
  contato text check (length(contato) <= 100),
  whatsapp text check (length(whatsapp) <= 30),
  instagram text check (length(instagram) <= 60),
  email text check (length(email) <= 120),
  documento text check (length(documento) <= 20),
  endereco text check (length(endereco) <= 400),
  observacoes text check (length(observacoes) <= 2000),
  anonimizado boolean not null default false,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

-- Taxas e imposto são uma cópia do dia: mudar o canal depois não altera pedidos antigos.
create table if not exists public.pedidos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  numero integer not null check (numero > 0),
  cliente_id text,
  etapa text not null check (etapa in ('orcamento', 'dados', 'aprovacao', 'fila', 'imprimindo', 'acabamento', 'pronto', 'entregue', 'cancelado')),
  canal_id text,
  canal_nome text check (length(canal_nome) <= 60),
  taxa_bp integer check (taxa_bp between 0 and 9999),
  taxa_fixa_centavos integer check (taxa_fixa_centavos >= 0),
  taxa_fixa_por_unidade boolean not null default false,
  imposto_bp integer check (imposto_bp between 0 and 9999),
  desconto_centavos integer not null default 0 check (desconto_centavos >= 0),
  desconto_bp integer check (desconto_bp between 0 and 10000), -- se preenchido, vale no lugar do valor
  frete_centavos integer not null default 0 check (frete_centavos >= 0),             -- cobrado do cliente
  frete_custo_centavos integer not null default 0 check (frete_custo_centavos >= 0), -- pago por você
  data date not null,
  validade date,
  prazo date,
  aceito_em date,   -- a venda conta no faturamento a partir daqui
  entregue_em date,
  observacoes text check (length(observacoes) <= 2000),
  motivo_cancelamento text check (length(motivo_cancelamento) <= 300),
  qr_lido boolean not null default false,
  recebedor_conferido boolean not null default false,
  previa_aprovada_em date,
  previa_anexo_id text check (length(previa_anexo_id) <= 64),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, cliente_id) references public.clientes (user_id, id),
  foreign key (user_id, canal_id) references public.canais (user_id, id)
);
create index if not exists pedidos_cliente on public.pedidos (user_id, cliente_id);
create index if not exists pedidos_canal on public.pedidos (user_id, canal_id);

create table if not exists public.itens_pedido (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  pedido_id text not null,
  variacao_id text, -- vazio = item avulso
  descricao text not null check (length(btrim(descricao)) between 1 and 200),
  quantidade integer not null check (quantidade between 1 and 100000),
  preco_centavos integer not null check (preco_centavos >= 0),
  custo jsonb not null check (jsonb_typeof(custo) = 'object'), -- cópia do custo de uma unidade
  personalizacao jsonb check (jsonb_typeof(personalizacao) = 'object'),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, pedido_id) references public.pedidos (user_id, id),
  foreign key (user_id, variacao_id) references public.variacoes (user_id, id)
);
create index if not exists itens_pedido_pedido on public.itens_pedido (user_id, pedido_id);
create index if not exists itens_pedido_variacao on public.itens_pedido (user_id, variacao_id);

create table if not exists public.pagamentos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  pedido_id text not null,
  tipo text not null check (tipo in ('recebido', 'devolvido')),
  valor_centavos integer not null check (valor_centavos > 0),
  forma text not null check (forma in ('pix', 'dinheiro', 'cartao', 'plataforma', 'outro')),
  data date not null,
  observacao text check (length(observacao) <= 200),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, pedido_id) references public.pedidos (user_id, id)
);
create index if not exists pagamentos_pedido on public.pagamentos (user_id, pedido_id);

do $$
declare t text;
begin
  foreach t in array array['clientes', 'pedidos', 'itens_pedido', 'pagamentos'] loop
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

-- LGPD: o dono pode apagar de vez os próprios arquivos.
drop policy if exists gestao3d_anexos_apagar on storage.objects;
create policy gestao3d_anexos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'anexos' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
