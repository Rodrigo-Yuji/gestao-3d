import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { calcularCusto, contem, precoMinimo, precoSugerido, simularVenda, type Taxas } from '../src/calculo'
import { Banco, criar, salvar } from '../src/dados/banco'
import { duplicarProduto, kitsQueUsam, lerCatalogo, usosDoMaterial } from '../src/dados/catalogo'
import { ajustar, comprar, estoqueBaixo, retirar, somarSaldos } from '../src/dados/estoque'
import { COLUNAS, type Ficha } from '../src/dados/tipos'
import { abrirFicha, filamentoPorParte, lerFicha, RASCUNHO_VAZIO } from '../src/ui/ficha'
import { CAIXA, CONFIG, PLA } from './exemplos'

let n = 0
async function preparar() {
  const banco = new Banco(`calc-${n++}`)
  await salvar(banco, 'configuracoes', 'padrao', CONFIG)
  return { banco, pla: await criar(banco, 'materiais', PLA), caixa: await criar(banco, 'materiais', CAIXA) }
}
const taxas = (t: Partial<Taxas> = {}): Taxas => ({ taxa_bp: 1500, taxa_fixa_centavos: 600, taxa_fixa_por_unidade: false, imposto_bp: 500, ...t })

/*
 * Exemplo conferido à mão, em centavos:
 *   filamento (40 g + 10 g de descarte) x R$ 0,10 = 500
 *   energia   3 h x 0,1 kW x R$ 1,00              =  30
 *   desgaste  3 h x R$ 0,50                       = 150
 *   produção  680 x 1,10                          = 748
 *   trabalho  10 min de R$ 30/h                   = 500
 *   insumo    1 caixa de R$ 50 / 25               = 200
 *   custo total                                   = 1448
 */
const placa = (pla: string, caixa: string): Ficha => ({
  impressao_min: 180, trabalho_min: 10, componentes: [],
  itens: [{ material_id: pla, quantidade_mil: 40_000, descarte_mil: 10_000 }, { material_id: caixa, quantidade_mil: 1000, descarte_mil: 0 }],
})

describe('custo', () => {
  it('segue a fórmula, item por item', async () => {
    const { banco, pla, caixa } = await preparar()
    const c = calcularCusto(placa(pla, caixa), await lerCatalogo(banco))
    expect(c.filamento).toBeCloseTo(500); expect(c.energia).toBeCloseTo(30); expect(c.desgaste).toBeCloseTo(150)
    expect(c.falhas).toBeCloseTo(68); expect(c.producao).toBeCloseTo(748); expect(c.trabalho).toBeCloseTo(500); expect(c.insumo).toBeCloseTo(200)
    expect(c.total).toBeCloseTo(1448)
    expect(c.faltando).toEqual([])
  })

  it('kit soma os produtos e o que é só dele', async () => {
    const { banco, pla, caixa } = await preparar()
    const p = await criar(banco, 'produtos', { nome: 'Placa', categoria: null, descricao: null, situacao: 'ativo' })
    const v = await criar(banco, 'variacoes', { ...placa(pla, caixa), produto_id: p, nome: 'Básica', preco_centavos: null, ativa: true })
    const c = calcularCusto({ impressao_min: 0, trabalho_min: 0, itens: [{ material_id: caixa, quantidade_mil: 1000, descarte_mil: 0 }], componentes: [{ variacao_id: v, quantidade: 2 }] }, await lerCatalogo(banco))
    expect(c.total).toBeCloseTo(1448 * 2 + 200)
    expect(c.impressao_min).toBe(360)
  })

  it('avisa o que falta em vez de fingir que é zero', async () => {
    const { banco, pla } = await preparar()
    await salvar(banco, 'configuracoes', 'padrao', { kwh_centesimos_centavo: null })
    await salvar(banco, 'materiais', pla, { preco_centavos: null })
    const c = calcularCusto({ impressao_min: 60, trabalho_min: 0, componentes: [], itens: [{ material_id: pla, quantidade_mil: 1000, descarte_mil: 0 }] }, await lerCatalogo(banco))
    expect(c.faltando).toEqual(['preço de PLA Preto X', 'preço do kWh'])
  })

  it('kit em círculo não trava', async () => {
    const { banco } = await preparar()
    const base = { produto_id: 'p', impressao_min: 60, trabalho_min: 0, itens: [], preco_centavos: null, ativa: true }
    await salvar(banco, 'variacoes', 'a', { ...base, nome: 'A', componentes: [{ variacao_id: 'b', quantidade: 1 }] })
    await salvar(banco, 'variacoes', 'b', { ...base, nome: 'B', componentes: [{ variacao_id: 'a', quantidade: 1 }] })
    const cat = await lerCatalogo(banco)
    expect(calcularCusto(cat.variacoes.get('a')!, cat).faltando.join()).toContain('contém ele mesmo')
    expect(contem('a', 'b', cat.variacoes)).toBe(true)
    expect(contem('a', 'z', cat.variacoes)).toBe(false)
  })
})

describe('preço', () => {
  it('sugerido = (1448 + 600) / (1 - 15% - 5% - 30%) = 4096', () => {
    expect(precoSugerido(1448, taxas(), 3000, 1)).toBe(4096)
    const v = simularVenda(1448, taxas(), 4096, 1, 0)
    expect(v.margem).toBeCloseTo(0.3)
    expect(v.receita - v.custo - v.taxa - v.imposto - v.fixa).toBeCloseTo(v.lucro)
  })
  it('recusa porcentagens que somam 100% ou mais', () => {
    expect(precoSugerido(1448, taxas(), 7999, 1)).not.toBeNull()
    expect(precoSugerido(1448, taxas(), 8000, 1)).toBeNull()
    expect(precoSugerido(1448, taxas(), 9000, 1)).toBeNull()
  })
  it('no mínimo não há prejuízo, e um centavo abaixo há', () => {
    for (const custo of [1448, 1, 333.33, 98765.4321]) for (const q of [1, 3, 10]) for (const por of [true, false]) {
      const t = taxas({ taxa_fixa_por_unidade: por }), min = precoMinimo(custo, t, q)!
      expect(simularVenda(custo, t, min, q, 0).lucro).toBeGreaterThanOrEqual(-1e-3)
      expect(simularVenda(custo, t, min - 1, q, 0).lucro).toBeLessThan(0)
    }
  })
  it('quantidade dilui a taxa fixa só quando ela é por venda', () => {
    expect(precoSugerido(1448, taxas(), 3000, 10)).toBe(3016) // (14480 + 600) / 0,5 / 10
    expect(precoSugerido(1448, taxas({ taxa_fixa_por_unidade: true }), 3000, 10)).toBe(4096)
  })
  it('desconto reduz a receita e as taxas', () => {
    const v = simularVenda(1448, taxas(), 5000, 2, 1000)
    expect(v).toMatchObject({ unitario: 4500, receita: 9000, taxa: 1350, imposto: 450, fixa: 600, custo: 2896 })
    expect(v.lucro).toBeCloseTo(3704)
    expect(simularVenda(1448, taxas(), 5000, 1, 10000).margem).toBeNull()
  })
})

describe('estoque', () => {
  it('compra, uso, perda e ajuste formam o saldo', async () => {
    const { banco, pla } = await preparar()
    const m = async () => (await banco.materiais.get(pla))!
    const saldo = async () => somarSaldos(await banco.movimentos.toArray()).get(pla)
    await comprar(banco, await m(), 2, 12000, '2026-12-25')
    expect(await saldo()).toBe(2_000_000)
    expect((await m()).preco_centavos).toBe(12000)
    await retirar(banco, await m(), 'uso', 500_000, null, '2026-12-25')
    await retirar(banco, await m(), 'perda', 100_000, 'entupiu', '2026-12-25')
    expect((await banco.movimentos.toArray()).find(x => x.tipo === 'perda')?.valor_centavos).toBe(1200)
    await ajustar(banco, await m(), 200_000, null, '2026-12-25')
    expect(await saldo()).toBe(200_000)
    expect(estoqueBaixo(await m(), 200_000)).toBe(true)
    expect(estoqueBaixo(await m(), 200_001)).toBe(false)
  })
})

describe('produtos', () => {
  it('duplicar copia a ficha e religa o kit às cópias', async () => {
    const { banco, pla, caixa } = await preparar()
    const p = await criar(banco, 'produtos', { nome: 'Placa', categoria: 'Pix', descricao: null, situacao: 'ativo' })
    const v = await criar(banco, 'variacoes', { ...placa(pla, caixa), produto_id: p, nome: 'Básica', preco_centavos: 4096, ativa: true })
    await criar(banco, 'variacoes', { produto_id: p, nome: 'Kit', impressao_min: 0, trabalho_min: 0, itens: [], componentes: [{ variacao_id: v, quantidade: 2 }], preco_centavos: null, ativa: true })
    const novo = await duplicarProduto(banco, p)
    const copias = await banco.variacoes.where('produto_id').equals(novo).toArray()
    const basica = copias.find(x => x.nome === 'Básica')!, kit = copias.find(x => x.nome === 'Kit')!
    expect(basica.itens).toEqual(placa(pla, caixa).itens)
    expect(kit.componentes).toEqual([{ variacao_id: basica.id, quantidade: 2 }])
    expect(basica.id).not.toBe(v)
    const cat = await lerCatalogo(banco)
    expect(usosDoMaterial(pla, cat)).toHaveLength(2)
    expect(kitsQueUsam([v], cat).map(x => x.nome)).toEqual(['Kit'])
  })
  it('a ficha digitada volta igual, e linha incompleta é recusada', () => {
    const f = { ...placa('a', 'b'), itens: placa('a', 'b').itens.map(i => ({ ...i, uso: 'base' })), impressao_min: 200, componentes: [{ variacao_id: 'k', quantidade: 3 }] }
    expect(lerFicha(abrirFicha(f))).toEqual({ ficha: f })
    expect(lerFicha({ ...RASCUNHO_VAZIO, itens: [{ material_id: 'a', quantidade: '', descarte: '', uso: '' }] })).toHaveProperty('erro')
  })
  it('guarda para que serve o filamento e soma por parte, sem mudar o custo', async () => {
    const { banco, pla } = await preparar()
    const linha = (quantidade: string, descarte: string, uso: string) => ({ material_id: pla, quantidade, descarte, uso })
    const itens = [linha('4,441', '1,356', 'Peça 1 '), linha('0,053', '0,454', 'peça 1'), linha('5,764', '', 'Peça 2'), linha('1', '', '')]
    const lida = lerFicha({ ...RASCUNHO_VAZIO, itens })
    if ('erro' in lida) throw new Error(lida.erro)
    expect(lida.ficha.itens.map(i => i.uso)).toEqual(['Peça 1', 'peça 1', 'Peça 2', undefined])
    expect(COLUNAS.variacoes.itens(lida.ficha.itens)).toBe(true)
    expect(COLUNAS.variacoes.itens([{ ...lida.ficha.itens[0], uso: 5 }])).toBe(false)
    expect(filamentoPorParte(itens)).toEqual([{ nome: 'Peça 1', mil: 6304 }, { nome: 'Peça 2', mil: 5764 }, { nome: 'Sem indicação', mil: 1000 }])
    expect(filamentoPorParte([linha('1', '', '')])).toEqual([])
    const cat = await lerCatalogo(banco)
    expect(calcularCusto(lida.ficha, cat).total).toBe(calcularCusto({ ...lida.ficha, itens: lida.ficha.itens.map(({ uso: _, ...i }) => i) }, cat).total)
  })
})
