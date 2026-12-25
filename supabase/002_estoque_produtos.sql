-- Gestão 3D: etapa 2 (estoque, produtos e anexos). Depende de 001_base.sql.
-- Pode ser executado mais de uma vez sem perder dados.
-- Sufixo _mil = milésimos (12,5 g = 12500).

begin;

alter table public.canais add column if not exists taxa_fixa_por_unidade boolean not null default false;

create table if not exists public.materiais (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  tipo text not null check (tipo in ('filamento', 'insumo')),
  nome text check (length(nome) <= 80),        -- insumo
  marca text check (length(marca) <= 60),
  material text check (length(material) <= 40), -- filamento: PLA, PETG...
  cor text check (length(cor) <= 40),
  unidade text not null check (length(unidade) between 1 and 12),
  preco_centavos integer check (preco_centavos >= 0),   -- de um rolo ou pacote
  embalagem_mil integer check (embalagem_mil > 0),      -- quanto vem no rolo ou pacote
  minimo_mil integer check (minimo_mil >= 0),
  ativo boolean not null default true,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  check (case tipo when 'filamento' then length(btrim(coalesce(material, ''))) > 0 and length(btrim(coalesce(cor, ''))) > 0
         else length(btrim(coalesce(nome, ''))) > 0 end)
);

-- O saldo é a soma dos movimentos: dois aparelhos sem internet não se sobrescrevem.
create table if not exists public.movimentos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  material_id text not null,
  tipo text not null check (tipo in ('inicial', 'compra', 'uso', 'perda', 'ajuste')),
  quantidade_mil integer not null,
  valor_centavos integer check (valor_centavos >= 0), -- compra: total pago; perda: custo perdido
  motivo text check (length(motivo) <= 200),
  data date not null,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, material_id) references public.materiais (user_id, id),
  check (case when tipo in ('compra', 'inicial') then quantidade_mil > 0 when tipo in ('uso', 'perda') then quantidade_mil < 0 else true end)
);
create index if not exists movimentos_material on public.movimentos (user_id, material_id);

create table if not exists public.produtos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  nome text not null check (length(btrim(nome)) between 1 and 100),
  categoria text check (length(categoria) <= 60),
  descricao text check (length(descricao) <= 2000),
  situacao text not null check (situacao in ('rascunho', 'ativo', 'inativo')),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);

-- A ficha técnica fica dentro da variação para ser salva sempre por inteiro.
create table if not exists public.variacoes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  produto_id text not null,
  nome text not null check (length(btrim(nome)) between 1 and 80),
  impressao_min integer not null check (impressao_min >= 0),
  trabalho_min integer not null check (trabalho_min >= 0),
  itens jsonb not null default '[]' check (jsonb_typeof(itens) = 'array'),
  componentes jsonb not null default '[]' check (jsonb_typeof(componentes) = 'array'),
  preco_centavos integer check (preco_centavos >= 0),
  ativa boolean not null default true,
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  foreign key (user_id, produto_id) references public.produtos (user_id, id)
);
create index if not exists variacoes_produto on public.variacoes (user_id, produto_id);

create table if not exists public.anexos (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (length(id) between 1 and 64),
  dono_id text not null check (length(dono_id) between 1 and 64), -- produto (e pedido, na etapa 3)
  tipo text not null check (tipo in ('foto', 'arquivo', 'link')),
  nome text not null check (length(btrim(nome)) between 1 and 160),
  url text check (url ~* '^https?://' and length(url) <= 2000),
  caminho text check (length(caminho) <= 64), -- nome do arquivo no Storage, dentro da pasta do usuário
  tamanho integer check (tamanho >= 0),
  alterado_em bigint not null,
  excluido_em bigint,
  sincronizado_em timestamptz not null default clock_timestamp(),
  primary key (user_id, id),
  check (case tipo when 'link' then url is not null else caminho is not null end)
);

do $$
declare t text;
begin
  foreach t in array array['materiais', 'movimentos', 'produtos', 'variacoes', 'anexos'] loop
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

-- Arquivos: espaço privado, uma pasta por usuário, até 20 MB cada.
insert into storage.buckets (id, name, public, file_size_limit)
values ('anexos', 'anexos', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists gestao3d_anexos_ler on storage.objects;
drop policy if exists gestao3d_anexos_criar on storage.objects;
drop policy if exists gestao3d_anexos_alterar on storage.objects;
create policy gestao3d_anexos_ler on storage.objects for select to authenticated
  using (bucket_id = 'anexos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy gestao3d_anexos_criar on storage.objects for insert to authenticated
  with check (bucket_id = 'anexos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy gestao3d_anexos_alterar on storage.objects for update to authenticated
  using (bucket_id = 'anexos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'anexos' and (storage.foldername(name))[1] = (select auth.uid())::text);

commit;
