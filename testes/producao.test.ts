import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { calcularCusto } from '../src/calculo'
import { Banco, salvar } from '../src/dados/banco'
import { lerCatalogo } from '../src/dados/catalogo'
import { somarSaldos } from '../src/dados/estoque'
import { ajustarProntos, desfazerProducao, juntarMateriais, necessidades, registrarProducao, somarProntos, usarProntos, type Registro } from '../src/dados/producao'
import { sincronizar } from '../src/dados/sincronizar'
import { COLUNAS, type CustoCopiado, type ItemPedido } from '../src/dados/tipos'
import { mudarEtapa } from '../src/dados/vendas'
import { comPartes, copiarCusto } from '../src/pedidos'
import { loja } from './loja'
import { Servidor } from './servidor'

/** Loja com 1 pedido de 2 placas. Uma placa: 100 g (R$ 10) + energia 0,10 + desgaste 0,50 = R$ 10,60. */
async function fabrica(aceitar = true) {
  const l = await loja()
  if (aceitar) await mudarEtapa(l.b, l.pedido, 'fila')
  const alvo = { pedido_id: l.pedido, item_id: l.item, variacao_id: l.variacao, descricao: 'Placa' }
  const r = (d: Partial<Registro> = {}): Registro => {
    const quantidade = d.quantidade ?? 1
    return { tipo: 'producao', quantidade, impressao_min: 60 * quantidade, motivo: null, data: '2026-12-26', materiais: [{ material_id: l.material_id, quantidade_mil: 100_000 * quantidade }], ...d }
  }
  const imprimir = (d?: Partial<Registro>) => registrarProducao(l.b, alvo, r(d))
  const paraEstoque = (q: number) => registrarProducao(l.b, { ...alvo, pedido_id: null, item_id: null }, r({ quantidade: q }))
  const saldo = async () => somarSaldos(await l.b.movimentos.toArray()).get(l.material_id) ?? 0
  const prontos = async () => somarProntos(await l.b.prontos.toArray()).get(l.variacao) ?? 0
  return { ...l, imprimir, paraEstoque, saldo, prontos }
}

describe('produção', () => {
  it('pedido antigo ganha as partes da ficha de hoje, sem mudar o total', () => {
    const m = (material_id: string, quantidade_mil: number, uso?: string) => ({ material_id, quantidade_mil, ...(uso && { uso }) })
    const com = (...materiais: ReturnType<typeof m>[]) => ({ materiais }) as CustoCopiado
    const ficha = com(m('pr', 1310, 'Relevo'), m('pr', 18_050, 'Base'), m('br', 21_060, 'Fundo'))
    expect(comPartes(com(m('pr', 19_360), m('br', 21_060), m('caixa', 1000)), ficha).materiais).toEqual([...ficha.materiais, m('caixa', 1000)])
    // A ficha mudou depois: divide na mesma proporção.
    const outra = comPartes(com(m('pr', 1001)), com(m('pr', 1, 'a'), m('pr', 1, 'b'), m('pr', 1, 'c'))).materiais
    expect(outra.reduce((t, x) => t + x.quantidade_mil, 0)).toBe(1001)
    expect(outra.map(x => x.uso)).toEqual(['a', 'b', 'c'])
    const nova = com(m('pr', 10, 'Placa'))
    expect(comPartes(nova, ficha)).toBe(nova)
    expect(comPartes(com(m('pr', 10)), com(m('pr', 20))).materiais).toEqual([m('pr', 10)])
  })
  it('mostra o filamento por parte e lança um movimento só por material', async () => {
    const { b, variacao, material_id } = await loja()
    const parte = (quantidade_mil: number, descarte_mil: number, uso?: string) => ({ material_id, quantidade_mil, descarte_mil, ...(uso && { uso }) })
    await salvar(b, 'variacoes', variacao, { itens: [parte(40_000, 1000, 'Base'), parte(5000, 500, 'Logo'), parte(2000, 0, 'base'), parte(1000, 0)] })
    const c = await lerCatalogo(b), custo = calcularCusto(c.variacoes.get(variacao)!, c), copia = copiarCusto(custo)
    expect(custo.filamentos).toHaveLength(1)
    expect(copia.materiais).toEqual([{ material_id, quantidade_mil: 43_000, uso: 'Base' }, { material_id, quantidade_mil: 5500, uso: 'Logo' }, { material_id, quantidade_mil: 1000 }])
    expect(COLUNAS.itens_pedido.custo(copia)).toBe(true)
    expect(juntarMateriais(copia.materiais)).toEqual([{ material_id, quantidade_mil: 49_500 }])
    expect(necessidades([{ item: { custo: copia } as ItemPedido, falta: 2 }], new Map())).toEqual([{ material_id, precisa: 99_000, tem: 0 }])
  })
  it('baixa o estoque e acompanha a etapa', async () => {
    const f = await fabrica()
    expect(await f.imprimir()).toBe('')
    expect(await f.saldo()).toBe(-100_000)
    expect((await f.ler()).p.etapa).toBe('imprimindo')
    await f.imprimir()
    expect((await f.ler()).p.etapa).toBe('acabamento')
    // 100 - 21,20 - mão de obra 6 - taxa 10 - fixa 2 - imposto 5
    expect((await f.ler()).r).toMatchObject({ custoReal: 2720, lucroReal: 5580, perdas: 0 })
  })
  it('perda e reimpressão tiram do lucro real, sem contar como peça pronta', async () => {
    const f = await fabrica()
    expect(await f.imprimir({ tipo: 'perda' })).toMatch(/motivo/)
    await f.imprimir({ tipo: 'perda', motivo: 'descolou' })
    expect((await f.ler()).p.etapa).toBe('imprimindo')
    await f.imprimir({ quantidade: 2 })
    await mudarEtapa(f.b, f.pedido, 'entregue')
    await f.imprimir({ tipo: 'reimpressao', motivo: 'nome errado' })
    const { p, r } = await f.ler()
    expect(p.etapa).toBe('entregue')
    expect(r).toMatchObject({ perdas: 2120, custoReal: 4840, lucroReal: 3460 })
    expect(r.lucro).toBe(5368) // o previsto continua com a % de falhas
    expect(await f.saldo()).toBe(-400_000)
  })
  it('desfazer e refazer mexem no estoque junto', async () => {
    const f = await fabrica()
    await f.paraEstoque(3)
    const id = (await f.b.producoes.toArray())[0].id
    await desfazerProducao(f.b, id)
    expect([await f.saldo(), await f.prontos()]).toEqual([0, 0])
    await desfazerProducao(f.b, id, true)
    expect([await f.saldo(), await f.prontos()]).toEqual([-300_000, 3])
  })
  it('não imprime orçamento nem pedido sem conferência', async () => {
    const f = await fabrica(false)
    expect(await f.imprimir()).toMatch(/aceitou/)
    await f.personalizar({ nome: 'Maria' })
    await mudarEtapa(f.b, f.pedido, 'fila')
    expect(await f.imprimir()).toMatch(/prévia/)
    expect(await f.saldo()).toBe(0)
  })
  it('atende com peças prontas e não deixa usar mais do que há', async () => {
    const f = await fabrica()
    await f.paraEstoque(1)
    const item = (await f.ler()).itens[0]
    expect(await usarProntos(f.b, item, 2)).toMatch(/suficientes/)
    expect(await usarProntos(f.b, item, 1)).toBe('')
    expect(await f.prontos()).toBe(0)
    await ajustarProntos(f.b, f.variacao, 'ajuste', 5, null, 0)
    await ajustarProntos(f.b, f.variacao, 'perda', 2, 'quebrou', 1060)
    expect(await f.prontos()).toBe(3)
    expect((await f.b.prontos.toArray()).find(x => x.tipo === 'perda')?.valor_centavos).toBe(2120)
  })
  it('cancelar devolve os prontos, e guardar as impressas evita o prejuízo; reabrir desfaz', async () => {
    const f = await fabrica()
    await f.paraEstoque(1)
    await usarProntos(f.b, (await f.ler()).itens[0], 1)
    await f.imprimir()
    await mudarEtapa(f.b, f.pedido, 'cancelado', 'desistiu')
    expect(await f.prontos()).toBe(1)
    expect((await f.ler()).r.lucroReal).toBe(-1060)
    await mudarEtapa(f.b, f.pedido, 'fila')
    expect(await f.prontos()).toBe(0)
    await mudarEtapa(f.b, f.pedido, 'cancelado', 'desistiu', true)
    expect(await f.prontos()).toBe(2)
    expect((await f.ler()).r.lucroReal).toBeCloseTo(0)
  })
  it('calcula a falta de material e sincroniza na ordem certa', async () => {
    const f = await fabrica()
    const item = (await f.ler()).itens[0]
    expect(necessidades([{ item, falta: 2 }], new Map([[f.material_id, 50_000]]))).toEqual([{ material_id: f.material_id, precisa: 200_000, tem: 50_000 }])
    await f.paraEstoque(1)
    const s = new Servidor(), outro = new Banco(`outro-${Math.random()}`)
    await sincronizar(f.b, s); await sincronizar(outro, s)
    expect(s.ordem.slice(-4)).toEqual(['producoes', 'prontos', 'movimentos', 'historico'])
    expect(await outro.prontos.count()).toBe(1)
  })
})
