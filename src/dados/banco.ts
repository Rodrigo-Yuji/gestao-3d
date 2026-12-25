import Dexie, { type Table } from 'dexie'
import type { Canal, Configuracoes, Linha, NomeTabela, Tabelas } from './tipos'

export class Banco extends Dexie {
  configuracoes!: Table<Configuracoes, string>
  canais!: Table<Canal, string>
  controle!: Table<{ chave: string; valor: string }, string>

  constructor(dono: string) {
    super(`gestao3d-${dono}`)
    this.version(1).stores({
      configuracoes: 'id, pendente',
      canais: 'id, pendente',
      controle: 'chave',
    })
  }

  tabela(nome: NomeTabela) {
    return this.table<Linha, string>(nome)
  }
}

type Dados<T> = Partial<Omit<T, keyof Linha>>

/** Grava no aparelho e marca para envio. Nunca depende de internet. */
export async function salvar<N extends NomeTabela>(banco: Banco, nome: N, id: string, dados: Dados<Tabelas[N]>, excluido_em: number | null = null) {
  const tabela = banco.tabela(nome)
  await banco.transaction('rw', tabela, async () => {
    const antes = await tabela.get(id)
    const alterado_em = Math.max(Date.now(), (antes?.alterado_em ?? 0) + 1)
    await tabela.put({ ...antes, ...dados, id, alterado_em, excluido_em, pendente: 1 })
  })
}

export const mandarParaLixeira = (b: Banco, nome: NomeTabela, id: string) => salvar(b, nome, id, {}, Date.now())
export const restaurarDaLixeira = (b: Banco, nome: NomeTabela, id: string) => salvar(b, nome, id, {}, null)

export async function contarPendentes(banco: Banco) {
  const n = await Promise.all([banco.configuracoes, banco.canais].map(t => t.where('pendente').equals(1).count()))
  return n.reduce((a, b) => a + b, 0)
}
