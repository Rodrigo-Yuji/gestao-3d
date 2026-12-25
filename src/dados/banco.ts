import Dexie, { type Table } from 'dexie'
import { registrar } from './historico'
import { TABELAS, type Anexo, type Canal, type Cliente, type Configuracoes, type Despesa, type Historico, type ItemPedido, type Linha, type Material, type Meta, type Movimento, type NomeTabela, type Pagamento, type Pedido, type Producao, type Produto, type Pronto, type Recorrencia, type Tabelas, type Variacao } from './tipos'

/** Conteúdo de um anexo guardado no aparelho. enviar = 1 enquanto não subiu. */
export interface Arquivo { caminho: string; blob: Blob; enviar: 0 | 1 }

export class Banco extends Dexie {
  configuracoes!: Table<Configuracoes, string>
  canais!: Table<Canal, string>
  materiais!: Table<Material, string>
  movimentos!: Table<Movimento, string>
  produtos!: Table<Produto, string>
  variacoes!: Table<Variacao, string>
  clientes!: Table<Cliente, string>
  pedidos!: Table<Pedido, string>
  itens_pedido!: Table<ItemPedido, string>
  pagamentos!: Table<Pagamento, string>
  producoes!: Table<Producao, string>
  prontos!: Table<Pronto, string>
  recorrencias!: Table<Recorrencia, string>
  despesas!: Table<Despesa, string>
  metas!: Table<Meta, string>
  historico!: Table<Historico, string>
  anexos!: Table<Anexo, string>
  arquivos!: Table<Arquivo, string>
  /** Arquivos a apagar do servidor (LGPD). */
  apagar!: Table<{ caminho: string }, string>
  controle!: Table<{ chave: string; valor: string }, string>

  constructor(dono: string) {
    super(`gestao3d-${dono}`)
    this.version(1).stores({ configuracoes: 'id, pendente', canais: 'id, pendente', controle: 'chave' })
    this.version(2).stores({
      materiais: 'id, pendente',
      movimentos: 'id, pendente, material_id',
      produtos: 'id, pendente',
      variacoes: 'id, pendente, produto_id',
      anexos: 'id, pendente, dono_id',
      arquivos: 'caminho, enviar',
    })
    this.version(3).stores({
      clientes: 'id, pendente',
      pedidos: 'id, pendente, cliente_id',
      itens_pedido: 'id, pendente, pedido_id',
      pagamentos: 'id, pendente, pedido_id',
      apagar: 'caminho',
    })
    this.version(4).stores({
      producoes: 'id, pendente, pedido_id',
      prontos: 'id, pendente, variacao_id, pedido_id, producao_id',
      movimentos: 'id, pendente, material_id, producao_id',
    })
    this.version(5).stores({ recorrencias: 'id, pendente', despesas: 'id, pendente', metas: 'id, pendente' })
    this.version(6).stores({ historico: 'id, pendente, grupo_id' })
  }

  tabela(nome: NomeTabela) {
    return this.table<Linha, string>(nome)
  }
}

export type DadosDe<N extends NomeTabela> = Omit<Tabelas[N], keyof Linha>

/** Várias gravações que valem juntas ou não valem. */
export const gravar = <T,>(banco: Banco, tarefa: () => Promise<T>) => banco.transaction('rw', banco.tables, tarefa) as Promise<T>

/** Grava no aparelho e marca para envio. Nunca depende de internet. */
export async function salvar<N extends NomeTabela>(banco: Banco, nome: N, id: string, dados: Partial<DadosDe<N>>, excluido_em: number | null = null) {
  const tabela = banco.tabela(nome)
  // Produtos e pedidos entram só para dar nome ao registro do histórico.
  await banco.transaction('rw', [tabela, banco.historico, banco.pedidos, banco.produtos], async () => {
    const antes = await tabela.get(id)
    const alterado_em = Math.max(Date.now(), (antes?.alterado_em ?? 0) + 1)
    const depois = { ...antes, ...dados, id, alterado_em, excluido_em, pendente: 1 } as Linha
    await tabela.put(depois)
    await registrar(banco, nome, antes, depois)
  })
}

/** Registro novo: exige todas as colunas. */
export async function criar<N extends NomeTabela>(banco: Banco, nome: N, dados: DadosDe<N>) {
  const id = crypto.randomUUID()
  await salvar(banco, nome, id, dados)
  return id
}

export const mandarParaLixeira = (b: Banco, nome: NomeTabela, id: string) => salvar(b, nome, id, {}, Date.now())
export const restaurarDaLixeira = (b: Banco, nome: NomeTabela, id: string) => salvar(b, nome, id, {}, null)

export async function contarPendentes(banco: Banco) {
  const n = await Promise.all([
    // O histórico acompanha cada alteração: contar os dois confundiria.
    ...TABELAS.filter(t => t !== 'historico').map(t => banco.tabela(t).where('pendente').equals(1).count()),
    banco.arquivos.where('enviar').equals(1).count(),
    banco.apagar.count(),
  ])
  return n.reduce((a, b) => a + b, 0)
}
