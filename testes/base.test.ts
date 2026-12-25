import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { Banco, contarPendentes, criar, mandarParaLixeira, restaurarDaLixeira, salvar } from '../src/dados/banco'
import { criarBackup, lerBackup, restaurarBackup } from '../src/dados/backup'
import { sincronizar, TAMANHO_PAGINA, type LinhaRemota, type Remoto } from '../src/dados/sincronizar'
import { comprar } from '../src/dados/estoque'
import { PLA } from './exemplos'
import { lerDecimal, mostrarDecimal } from '../src/numeros'

let n = 0
const novo = () => new Banco(`teste-${n++}`)
const canal = (nome: string) => ({ nome, taxa_bp: null, taxa_fixa_centavos: null, taxa_fixa_por_unidade: false, ativo: true })

/** Servidor em memória com as mesmas regras do SQL. */
class Servidor implements Remoto {
  dados = new Map<string, LinhaRemota>()
  relogio = Date.now()
  aoEnviar?: () => Promise<void>
  ordem: string[] = []
  arquivos = new Map<string, Blob>()
  async enviarArquivo(caminho: string, b: Blob) { this.arquivos.set(caminho, b) }
  lista = (t: string) => [...this.dados].filter(([k]) => k.startsWith(t + ':')).map(([, l]) => l)
  async baixar(t: string, desde: string | null, depois: LinhaRemota | null) {
    const chave = (l: LinhaRemota) => l.sincronizado_em + l.id
    return this.lista(t).sort((a, b) => (chave(a) < chave(b) ? -1 : 1))
      .filter(l => (depois ? chave(l) > chave(depois) : !desde || l.sincronizado_em >= desde)).slice(0, TAMANHO_PAGINA)
  }
  async buscar(t: string, ids: string[]) { return this.lista(t).filter(l => ids.includes(l.id)) }
  async enviar(t: string, linhas: Record<string, unknown>[]) {
    const aceitas: LinhaRemota[] = []
    if (linhas.length) this.ordem.push(t)
    for (const l of linhas as unknown as LinhaRemota[]) {
      const k = `${t}:${l.id}`, velha = this.dados.get(k)
      if (velha && l.alterado_em < velha.alterado_em) continue
      const nova = { ...l, sincronizado_em: new Date(this.relogio++).toISOString() }
      this.dados.set(k, nova)
      aceitas.push(nova)
    }
    await this.aoEnviar?.()
    return aceitas
  }
}

describe('números', () => {
  it('lê o formato brasileiro sem erro de arredondamento', () => {
    expect(lerDecimal('1.234,56', 2)).toBe(123456)
    expect(lerDecimal('R$ 1,1', 2)).toBe(110)
    expect(lerDecimal('0,9512', 4)).toBe(9512)
    expect(lerDecimal('12,5%', 2)).toBe(1250)
    expect(lerDecimal('', 2)).toBeNull()
    expect(lerDecimal('0', 2)).toBe(0)
  })
  it('recusa texto ambíguo ou inválido', () => {
    for (const t of ['1.5', 'abc', '-1', '1,234', '1,2,3', '99999999999']) expect(lerDecimal(t, 2)).toBeUndefined()
  })
  it('o que mostra pode ser lido de volta', () => {
    for (const v of [0, 1, 110, 123456, 9512]) expect(lerDecimal(mostrarDecimal(v, 4), 4)).toBe(v)
  })
})

describe('sincronização', () => {
  it('leva o que foi criado sem internet para outro aparelho', async () => {
    const s = new Servidor(), a = novo(), b = novo()
    await salvar(a, 'canais', 'x', canal('Shopee'))
    expect(await contarPendentes(a)).toBe(1)
    await sincronizar(a, s)
    expect(await contarPendentes(a)).toBe(0)
    await sincronizar(b, s)
    expect((await b.canais.get('x'))?.nome).toBe('Shopee')
  })

  it('em conflito vale a edição mais recente, seja qual for a ordem de envio', async () => {
    const s = new Servidor(), a = novo(), b = novo()
    await salvar(a, 'canais', 'x', canal('Original'))
    await sincronizar(a, s); await sincronizar(b, s)
    await salvar(a, 'canais', 'x', { nome: 'Antiga' })
    await new Promise(r => setTimeout(r, 15))
    await salvar(b, 'canais', 'x', { nome: 'Recente' })
    await sincronizar(b, s); await sincronizar(a, s); await sincronizar(b, s)
    expect((await a.canais.get('x'))?.nome).toBe('Recente')
    expect((await b.canais.get('x'))?.nome).toBe('Recente')
    expect(await contarPendentes(a)).toBe(0)
  })

  it('não perde edição feita durante o envio', async () => {
    const s = new Servidor(), a = novo()
    await salvar(a, 'canais', 'x', canal('Um'))
    s.aoEnviar = async () => { s.aoEnviar = undefined; await salvar(a, 'canais', 'x', { nome: 'Dois' }) }
    await sincronizar(a, s)
    expect((await a.canais.get('x'))?.nome).toBe('Dois')
    expect(await contarPendentes(a)).toBe(1)
    await sincronizar(a, s)
    expect((s.dados.get('canais:x') as unknown as { nome: string }).nome).toBe('Dois')
  })

  it('recebe mais de uma página, com horários repetidos', async () => {
    const s = new Servidor(), b = novo(), total = TAMANHO_PAGINA * 2 + 7
    for (let i = 0; i < total; i++)
      s.dados.set(`canais:${i}`, { ...canal(`C${i}`), id: `${i}`, alterado_em: 1, excluido_em: null, sincronizado_em: new Date(1000 + (i >> 5)).toISOString() } as LinhaRemota)
    await sincronizar(b, s)
    expect(await b.canais.count()).toBe(total)
  })

  it('se a rede cair, a alteração continua pendente', async () => {
    const s = new Servidor(), a = novo()
    await salvar(a, 'canais', 'x', canal('Um'))
    s.enviar = async () => { throw new Error('Failed to fetch') }
    await expect(sincronizar(a, s)).rejects.toThrow()
    expect(await contarPendentes(a)).toBe(1)
  })

  it('material sobe antes do movimento, e o arquivo sobe uma vez', async () => {
    const s = new Servidor(), a = novo()
    const id = await criar(a, 'materiais', PLA)
    await comprar(a, (await a.materiais.get(id))!, 2, 9990, '2026-12-25')
    await a.arquivos.put({ caminho: 'f', blob: new Blob(['x']), enviar: 1 })
    expect(await contarPendentes(a)).toBe(3)
    await sincronizar(a, s)
    expect(s.ordem).toEqual(['materiais', 'movimentos'])
    expect([...s.arquivos.keys()]).toEqual(['f'])
    expect(await contarPendentes(a)).toBe(0)
  })

  it('lixeira e restauração chegam ao outro aparelho', async () => {
    const s = new Servidor(), a = novo(), b = novo()
    await salvar(a, 'canais', 'x', canal('Um'))
    await mandarParaLixeira(a, 'canais', 'x')
    await sincronizar(a, s); await sincronizar(b, s)
    expect((await b.canais.get('x'))?.excluido_em).toBeTruthy()
    await restaurarDaLixeira(b, 'canais', 'x')
    await sincronizar(b, s); await sincronizar(a, s)
    expect(await a.canais.get('x')).toMatchObject({ nome: 'Um', excluido_em: null })
  })
})

describe('backup', () => {
  it('restaura valores antigos, mantém os novos e marca para envio', async () => {
    const a = novo()
    await salvar(a, 'configuracoes', 'padrao', { kwh_centesimos_centavo: 9512, consumo_watts: null, desgaste_hora_centavos: 0, hora_trabalho_centavos: 2500, falhas_bp: 500, imposto_bp: 0, margem_bp: 3000 })
    await salvar(a, 'canais', 'x', canal('Antes'))
    const texto = JSON.stringify(await criarBackup(a))
    await salvar(a, 'canais', 'x', { nome: 'Depois' })
    await salvar(a, 'canais', 'y', canal('Novo'))
    expect(await restaurarBackup(a, lerBackup(texto))).toBe(2)
    expect((await a.canais.get('x'))?.nome).toBe('Antes')
    expect((await a.canais.get('y'))?.nome).toBe('Novo')
    expect((await a.configuracoes.get('padrao'))?.kwh_centesimos_centavo).toBe(9512)
    expect(await contarPendentes(a)).toBe(3)
  })
  it('aceita backup da etapa 1, sem as colunas e tabelas novas', () => {
    const { taxa_fixa_por_unidade: _, ...velho } = canal('X')
    const b = lerBackup(JSON.stringify({ app: 'gestao-3d', versao: 1, criado_em: '', tabelas: { configuracoes: [], canais: [{ id: 'x', excluido_em: null, ...velho }] } }))
    expect(b.tabelas.canais[0].taxa_fixa_por_unidade).toBe(false)
  })
  it('recusa arquivo estranho ou com valor inválido', () => {
    expect(() => lerBackup('oi')).toThrow('não é um backup')
    expect(() => lerBackup('{"app":"outro"}')).toThrow('Gestão 3D')
    const ruim = { app: 'gestao-3d', versao: 1, criado_em: '', tabelas: { configuracoes: [], canais: [{ id: 'x', excluido_em: null, ...canal('X'), taxa_bp: 1.5 }] } }
    expect(() => lerBackup(JSON.stringify(ruim))).toThrow('inválido')
  })
})
