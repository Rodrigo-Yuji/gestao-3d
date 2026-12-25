import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import { beforeAll, expect, it } from 'vitest'

const ANA = '00000000-0000-0000-0000-00000000000a'
const BIA = '00000000-0000-0000-0000-00000000000b'
const sql = readFileSync('supabase/001_base.sql', 'utf8')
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
    grant usage on schema auth, public to anon, authenticated;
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
