import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, expect, it } from 'vitest'

const ANA = '00000000-0000-0000-0000-00000000000a'
const BIA = '00000000-0000-0000-0000-00000000000b'
const sql = ['001_base', '002_estoque_produtos', '003_vendas', '004_producao', '005_financeiro', '006_historico'].map(f => readFileSync(`supabase/${f}.sql`, 'utf8')).join('\n')
let db: PGlite

async function como<T>(papel: 'authenticated' | 'anon', uid: string, comando: string) {
  await db.exec(`set role ${papel}; set app.uid = '${uid}'`)
  try { return (await db.query<T>(comando)).rows } finally { await db.exec('reset role') }
}
const inserir = (id: string, nome: string, em: number, dono = '') =>
  `insert into canais (id, nome, alterado_em${dono && ', user_id'}) values ('${id}', '${nome}', ${em}${dono && `, '${dono}'`})
   on conflict (user_id, id) do update set nome = excluded.nome, alterado_em = excluded.alterado_em returning *`

beforeAll(async () => {
  db = new PGlite()
  // Imita o Supabase, inclusive as permissões amplas que alguns projetos dão por padrão.
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    create schema storage;
    create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint);
    create table storage.objects (bucket_id text, name text, primary key (bucket_id, name));
    alter table storage.objects enable row level security;
    create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n, '/'))[1:cardinality(string_to_array(n, '/')) - 1] $$;
    grant all on storage.objects to anon, authenticated;
    grant usage on schema storage, auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    insert into auth.users values ('${ANA}'), ('${BIA}');`)
  await db.exec(sql)
  await db.exec(sql) // pode rodar duas vezes
}, 60_000)

it('cada usuário só vê e altera o que é seu, mesmo com o mesmo id', async () => {
  await como('authenticated', ANA, inserir('direto', 'Da Ana', 100))
  await como('authenticated', BIA, inserir('direto', 'Da Bia', 100))
  expect(await como('authenticated', ANA, 'select nome from canais')).toEqual([{ nome: 'Da Ana' }])
  expect(await como('authenticated', BIA, `update canais set nome = 'x', alterado_em = 200 where user_id = '${ANA}' returning id`)).toEqual([])
  await expect(como('authenticated', BIA, inserir('z', 'Invasão', 1, ANA))).rejects.toThrow(/row-level security/)
})

it('sem login não lê nada, e ninguém apaga de vez', async () => {
  await expect(como('anon', '', 'select * from canais')).rejects.toThrow(/permission denied/)
  await expect(como('anon', '', 'select * from configuracoes')).rejects.toThrow(/permission denied/)
  await expect(como('authenticated', ANA, 'delete from canais')).rejects.toThrow(/permission denied/)
})

it('ignora versão antiga e corrige relógio adiantado', async () => {
  await como('authenticated', ANA, inserir('c', 'Nova', 500))
  expect(await como('authenticated', ANA, inserir('c', 'Velha', 400))).toEqual([])
  expect(await como('authenticated', ANA, `select nome from canais where id = 'c'`)).toEqual([{ nome: 'Nova' }])
  const [l] = await como<{ alterado_em: number }>('authenticated', ANA, inserir('c', 'Futuro', Date.now() + 9e9))
  expect(Number(l.alterado_em)).toBeLessThanOrEqual(Date.now() + 5000)
})

it('recusa valores fora do limite', async () => {
  await expect(como('authenticated', ANA, `insert into canais (id, nome, taxa_bp, alterado_em) values ('q', 'Q', 10000, 1)`)).rejects.toThrow(/check/)
  await expect(como('authenticated', ANA, `insert into configuracoes (id, alterado_em) values ('outra', 1)`)).rejects.toThrow(/check/)
})

it('toda tabela tem RLS ligada e fechada para quem não entrou', async () => {
  const { rows } = await db.query<{ relname: string; relrowsecurity: boolean; anon: boolean; apagar: boolean }>(`
    select relname, relrowsecurity, has_table_privilege('anon', oid, 'select') anon, has_table_privilege('authenticated', oid, 'delete') apagar
    from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'`)
  expect(rows.length).toBe(17)
  for (const r of rows) expect(r).toMatchObject({ relrowsecurity: true, anon: false, apagar: false })
})

it('movimento só aponta para material do próprio usuário', async () => {
  await como('authenticated', ANA, `insert into materiais (id, tipo, material, cor, unidade, alterado_em) values ('m1', 'filamento', 'PLA', 'Preto', 'g', 1)`)
  const mov = (qtd: number) => `insert into movimentos (id, material_id, tipo, quantidade_mil, data, alterado_em) values ('v${qtd}', 'm1', 'compra', ${qtd}, '2026-12-25', 1) returning id`
  expect(await como('authenticated', ANA, mov(1000))).toHaveLength(1)
  await expect(como('authenticated', BIA, mov(1000))).rejects.toThrow(/foreign key/)
  await expect(como('authenticated', ANA, mov(-5))).rejects.toThrow(/check/)
  await expect(como('authenticated', ANA, `insert into materiais (id, tipo, unidade, alterado_em) values ('m2', 'insumo', 'un', 1)`)).rejects.toThrow(/check/)
})

it('anexo só aceita link http, e arquivo só na pasta do dono', async () => {
  await expect(como('authenticated', ANA, `insert into anexos (id, dono_id, tipo, nome, url, alterado_em) values ('a', 'p', 'link', 'x', 'javascript:alert(1)', 1)`)).rejects.toThrow(/check/)
  await como('authenticated', ANA, `insert into storage.objects values ('anexos', '${ANA}/foto')`)
  await expect(como('authenticated', BIA, `insert into storage.objects values ('anexos', '${ANA}/outra')`)).rejects.toThrow(/row-level security/)
  expect(await como('authenticated', BIA, 'select * from storage.objects')).toEqual([])
  expect(await como('anon', '', 'select * from storage.objects')).toEqual([])
})

it('pedido, item e pagamento só ligam dados do próprio usuário', async () => {
  await como('authenticated', ANA, `insert into clientes (id, nome, alterado_em) values ('cl', 'Loja', 1)`)
  const pedido = (id: string, extra = "'orcamento'") => `insert into pedidos (id, numero, cliente_id, etapa, data, alterado_em) values ('${id}', 1, 'cl', ${extra}, '2026-12-25', 1) returning id`
  expect(await como('authenticated', ANA, pedido('p1'))).toHaveLength(1)
  await expect(como('authenticated', BIA, pedido('p2'))).rejects.toThrow(/foreign key/)
  await expect(como('authenticated', ANA, pedido('p3', "'inventada'"))).rejects.toThrow(/check/)
  const item = `insert into itens_pedido (id, pedido_id, descricao, quantidade, preco_centavos, custo, alterado_em) values ('i', 'p1', 'Placa', 2, 4000, '{}', 1) returning id`
  expect(await como('authenticated', ANA, item)).toHaveLength(1)
  await expect(como('authenticated', BIA, item)).rejects.toThrow(/foreign key/)
  const pg = (v: number) => `insert into pagamentos (id, pedido_id, tipo, valor_centavos, forma, data, alterado_em) values ('g', 'p1', 'recebido', ${v}, 'pix', '2026-12-25', 1) returning id`
  expect(await como('authenticated', ANA, pg(100))).toHaveLength(1)
  await expect(como('authenticated', ANA, pg(0))).rejects.toThrow(/check/)
  for (const t of ['clientes', 'pedidos', 'itens_pedido', 'pagamentos']) expect(await como('authenticated', BIA, `select * from ${t}`)).toEqual([])
})

it('só o dono apaga o próprio arquivo', async () => {
  await como('authenticated', ANA, `insert into storage.objects values ('anexos', '${ANA}/logo')`)
  expect(await como('authenticated', BIA, `delete from storage.objects where name = '${ANA}/logo' returning name`)).toEqual([])
  expect(await como('authenticated', ANA, `delete from storage.objects where name = '${ANA}/logo' returning name`)).toHaveLength(1)
})

it('produção liga só dados do próprio usuário e exige motivo na perda', async () => {
  const prod = (id: string, tipo: string, motivo = 'null') => `insert into producoes (id, pedido_id, item_id, descricao, tipo, quantidade, impressao_min, custo_mc, motivo, data, alterado_em) values ('${id}', 'p1', 'i', 'Placa', '${tipo}', 1, 60, 3000000000, ${motivo}, '2026-12-25', 1) returning id`
  expect(await como('authenticated', ANA, prod('x1', 'producao'))).toHaveLength(1)
  await expect(como('authenticated', BIA, prod('x1', 'producao'))).rejects.toThrow(/foreign key/)
  await expect(como('authenticated', ANA, prod('x2', 'perda'))).rejects.toThrow(/check/)
  await expect(como('authenticated', ANA, `insert into movimentos (id, material_id, tipo, quantidade_mil, data, alterado_em, producao_id) values ('mx', 'm1', 'uso', -5, '2026-12-25', 1, 'nada')`)).rejects.toThrow(/foreign key/)
})

it('o histórico não pode ser reescrito', async () => {
  const h = (rotulo: string, em: number) => `insert into historico (id, tabela, registro_id, grupo_id, acao, rotulo, em, alterado_em) values ('h', 'pedidos', 'p1', 'p1', 'alterou', '${rotulo}', 1, ${em})
    on conflict (user_id, id) do update set rotulo = excluded.rotulo, alterado_em = excluded.alterado_em returning rotulo`
  expect(await como('authenticated', ANA, h('Pedido 1', 1))).toHaveLength(1)
  expect(await como('authenticated', ANA, h('Falso', 2))).toEqual([])
  expect(await como('authenticated', ANA, 'select rotulo from historico')).toEqual([{ rotulo: 'Pedido 1' }])
  expect(await como('authenticated', BIA, 'select * from historico')).toEqual([])
})
