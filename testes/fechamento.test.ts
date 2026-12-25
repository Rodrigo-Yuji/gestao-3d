import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { Banco, criar, mandarParaLixeira, restaurarDaLixeira, salvar } from '../src/dados/banco'
import { criarBackupCompleto, lerBackupCompleto, restaurarBackup } from '../src/dados/backup'
import { gerarRecorrentes } from '../src/dados/despesas'
import { descrever } from '../src/dados/historico'
import { sincronizar } from '../src/dados/sincronizar'
import type { NomeTabela } from '../src/dados/tipos'
import { apagarAnexo, apagarDadosPessoais, criarPedido, mudarEtapa } from '../src/dados/vendas'
import { loja } from './loja'
import { Servidor } from './servidor'

const local = (b: Banco) => async (c: string) => (await b.arquivos.get(c))?.blob ?? null
const anexar = async (b: Banco, dono_id: string, caminho: string, conteudo = 'abc') => {
  await b.arquivos.put({ caminho, blob: new Blob([conteudo]), enviar: 0 })
  return criar(b, 'anexos', { dono_id, tipo: 'arquivo', nome: `${caminho}.stl`, url: null, caminho, tamanho: 3, apagado: false })
}
const texto = async (b: Banco, c: string) => { const a = await b.arquivos.get(c); return a && new TextDecoder().decode(await a.blob.arrayBuffer()) }

describe('backup completo', () => {
  it('leva dados e arquivos para um aparelho vazio e avisa o que faltou', async () => {
    const { b, pedido, variacao } = await loja()
    await anexar(b, pedido, 'arq1'); await anexar(b, variacao, 'sumiu'); await b.arquivos.delete('sumiu')
    const r = await criarBackupCompleto(b, local(b))
    expect(r).toMatchObject({ arquivos: 1, faltaram: ['sumiu.stl'] })
    const novo = new Banco(`f-${Math.random()}`)
    expect(await restaurarBackup(novo, lerBackupCompleto(r.zip))).toMatchObject({ arquivos: 1, lixeira: 0 })
    expect(await texto(novo, 'arq1')).toBe('abc')
    expect((await novo.arquivos.get('arq1'))?.enviar).toBe(1)
    expect(await novo.pedidos.count()).toBe(1)
    const s = new Servidor()
    await sincronizar(novo, s)
    expect(s.arquivos.has('arq1')).toBe(true)
  })
  it('recusa zip danificado ou de outro app', async () => {
    const { b } = await loja()
    const { zip } = await criarBackupCompleto(b, local(b))
    expect(() => lerBackupCompleto(zip.slice(0, 200))).toThrow('danificado')
    expect(() => lerBackupCompleto(new TextEncoder().encode('{"app":"outro"}'))).toThrow('Gestão 3D')
  })
  it('no modo exato, o que veio depois vai para a lixeira, menos a conta do mês', async () => {
    const { b, pedido } = await loja()
    const rec = await criar(b, 'recorrencias', { descricao: 'Internet', categoria: 'Outros', valor_centavos: 100, so_caixa: false, dia: 5, inicio: '2026-11-05' })
    await gerarRecorrentes(b, '2026-11-20')
    const copia = lerBackupCompleto((await criarBackupCompleto(b, local(b))).zip)
    await gerarRecorrentes(b, '2026-12-20')
    const depois = await criarPedido(b, null)
    await salvar(b, 'pedidos', pedido, { frete_centavos: 999 })
    expect((await restaurarBackup(b, copia)).lixeira).toBe(0)
    expect((await b.pedidos.get(depois))?.excluido_em).toBeNull()
    expect((await restaurarBackup(b, copia, true)).lixeira).toBe(1)
    expect((await b.pedidos.get(depois))?.excluido_em).toBeTruthy()
    expect((await b.pedidos.get(pedido))?.frete_centavos).toBe(0)
    expect((await b.despesas.get(`${rec}:2026-12`))?.excluido_em).toBeNull()
  })
  it('não ressuscita cliente nem arquivo apagado de vez', async () => {
    const { b, pedido, variacao, personalizar, pagar } = await loja()
    await personalizar({ nome: 'Maria', chave_pix: 'maria@x.com' }); await pagar('recebido', 100)
    await salvar(b, 'anexos', await anexar(b, pedido, 'logo'), { nome: 'logo da Maria' }); const solto = await anexar(b, variacao, 'velho')
    const copia = lerBackupCompleto((await criarBackupCompleto(b, local(b))).zip)
    await mudarEtapa(b, pedido, 'cancelado', 'Maria desistiu')
    expect(await apagarDadosPessoais(b, (await b.clientes.toArray())[0].id)).toBe('')
    await apagarAnexo(b, (await b.anexos.get(solto))!)
    for (const exato of [false, true]) await restaurarBackup(b, copia, exato)
    const tudo = JSON.stringify(await Promise.all(b.tables.filter(t => t.name !== 'arquivos').map(t => t.toArray())))
    expect(tudo).not.toMatch(/maria/i)
    expect(await b.arquivos.count()).toBe(0)
  })
})

describe('apagar arquivo de vez', () => {
  it('mantém o conteúdo enquanto outro anexo usa o mesmo arquivo', async () => {
    const { b, variacao } = await loja(), s = new Servidor()
    const a = await anexar(b, variacao, 'x')
    const c = await criar(b, 'anexos', { dono_id: 'copia', tipo: 'arquivo', nome: 'x', url: null, caminho: 'x', tamanho: 3, apagado: false })
    s.arquivos.set('x', new Blob(['abc']))
    await apagarAnexo(b, (await b.anexos.get(a))!); await sincronizar(b, s)
    expect([await b.arquivos.count(), s.arquivos.size]).toEqual([1, 1])
    await apagarAnexo(b, (await b.anexos.get(c))!); await sincronizar(b, s)
    expect([await b.arquivos.count(), s.arquivos.size]).toEqual([0, 0])
  })
})

describe('histórico', () => {
  const de = async (b: Banco, id: string) => (await b.historico.where('grupo_id').equals(id).toArray()).sort((x, y) => x.em - y.em)
  it('mostra o antes e o depois no pedido e nos preços', async () => {
    const { b, pedido, item, variacao, pagar } = await loja()
    await b.historico.clear()
    await salvar(b, 'variacoes', variacao, { preco_centavos: 6000 })
    await salvar(b, 'variacoes', variacao, { nome: 'Pix' }) // nada mudou
    const [h, ...resto] = await de(b, variacao)
    expect(resto).toEqual([])
    expect([h.rotulo, descrever(h, h.mudancas[0]).replace(/\s/g, ' ')]).toEqual(['Placa (Pix)', 'Preço de venda: de R$ 50,00 para R$ 60,00'])
    await salvar(b, 'itens_pedido', item, { preco_centavos: 4000 }); await pagar('recebido', 100)
    await mudarEtapa(b, pedido, 'fila'); await mandarParaLixeira(b, 'pedidos', pedido); await restaurarDaLixeira(b, 'pedidos', pedido)
    const l = await de(b, pedido)
    expect(l.map(x => x.acao).sort()).toEqual(['alterou', 'alterou', 'criou', 'excluiu', 'restaurou'])
    expect(l.map(x => x.rotulo)).toContain('Pedido 1, Placa (Pix)')
  })
  it('nunca guarda dado pessoal', async () => {
    const { b, pedido, personalizar, pagar } = await loja()
    await personalizar({ nome: 'Maria', chave_pix: 'maria@x.com' }); await pagar('recebido', 100)
    await salvar(b, 'pedidos', pedido, { observacoes: 'casa da Maria' })
    await criar(b, 'itens_pedido', { ...(await b.itens_pedido.toArray())[0], variacao_id: null, descricao: 'Placa da Maria' })
    await salvar(b, 'clientes', (await b.clientes.toArray())[0].id, { email: 'maria@x.com' })
    expect(JSON.stringify(await b.historico.toArray())).not.toMatch(/maria/i)
  })
  it('chega ao outro aparelho uma vez só, e a falha ao gravar desfaz tudo', async () => {
    const { b, variacao } = await loja(), s = new Servidor(), c = new Banco(`f-${Math.random()}`)
    await sincronizar(b, s); await sincronizar(c, s); await sincronizar(c, s)
    expect(await c.historico.count()).toBe(await b.historico.count())
    const n = await b.historico.count()
    await expect(b.transaction('rw', b.tables, async () => { await salvar(b, 'variacoes', variacao, { preco_centavos: 1 }); throw new Error('x') })).rejects.toThrow('x')
    expect([await b.historico.count(), (await b.tabela('variacoes' as NomeTabela).get(variacao) as unknown as { preco_centavos: number }).preco_centavos]).toEqual([n, 5000])
  })
})
