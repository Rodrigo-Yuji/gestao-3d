import 'fake-indexeddb/auto'
import { writeFileSync, mkdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { Banco, criar, mandarParaLixeira, salvar } from '../src/dados/banco'
import { gerarRecorrentes } from '../src/dados/despesas'
import { comprar } from '../src/dados/estoque'
import { registrarProducao } from '../src/dados/producao'
import { sincronizar } from '../src/dados/sincronizar'
import { feitoDe, itensDe, mudarEtapa, pagamentosDe, vivos } from '../src/dados/vendas'
import { csv, xlsx } from '../src/exportar'
import { anterior, AVULSO, calcular, ranking, type Base, type Filtro } from '../src/financeiro'
import { custoAvulso, resumir } from '../src/pedidos'
import { planilhas } from '../src/telas/Financeiro'
import { loja } from './loja'
import { Servidor } from './servidor'

const DEZ: Filtro = { de: '2026-12-01', ate: '2026-12-31', cliente: '', canal: '', produto: '' }
async function ler(b: Banco): Promise<Base> {
  const vendas = await Promise.all(vivos(await b.pedidos.toArray()).map(async pedido => {
    const itens = await itensDe(b, pedido.id), pagamentos = await pagamentosDe(b, pedido.id), feito = await feitoDe(b, pedido.id)
    return { pedido, cliente: (await b.clientes.toArray())[0], itens, pagamentos, feito, resumo: resumir(pedido, itens, pagamentos, feito) }
  }))
  return { vendas, despesas: vivos(await b.despesas.toArray()), movimentos: vivos(await b.movimentos.toArray()), producoes: vivos(await b.producoes.toArray()), prontos: vivos(await b.prontos.toArray()), produtoDe: new Map((await b.variacoes.toArray()).map(v => [v.id, v.produto_id])) }
}
/** Pedido de R$ 100 (2 placas) aceito em 10/12, com R$ 50 recebidos. */
async function mes() {
  const l = await loja()
  await mudarEtapa(l.b, l.pedido, 'fila')
  await salvar(l.b, 'pedidos', l.pedido, { aceito_em: '2026-12-10' })
  await l.pagar('recebido', 5000)
  return l
}
const despesa = (b: Banco, d: object) => criar(b, 'despesas', { descricao: 'X', categoria: 'Outros', valor_centavos: 1000, so_caixa: false, data: '2026-12-05', paga_em: null, recorrencia_id: null, observacao: null, ...d })

describe('financeiro', () => {
  it('separa lucro de caixa e não desconta o filamento duas vezes', async () => {
    const { b, material_id } = await mes()
    await comprar(b, (await b.materiais.get(material_id))!, 1, 10000, '2026-12-03')
    await despesa(b, { paga_em: '2026-12-06' })
    await despesa(b, { so_caixa: true, valor_centavos: 3000, paga_em: '2026-12-06' })
    await despesa(b, { data: '2026-11-05', paga_em: null })
    const r = calcular(await ler(b), DEZ)
    // Pedido: 100 - material/energia/desgaste 21,20 - mão de obra 6 - taxa 10 - fixa 2 - imposto 5 = 55,80
    expect(r).toMatchObject({ faturamento: 10000, ticket: 10000, maoDeObra: 600 })
    expect(r.lucroPedidos).toBeCloseTo(5580)
    expect(r.geral!.lucroLiquido).toBeCloseTo(4580) // só a despesa comum
    // Caixa: 50 - metade das taxas (6) - compra 100 - despesas 40
    expect(r.caixa).toEqual({ recebido: 5000, taxas: 600, fretes: 0, compras: 10000, despesas: 4000, saldo: -9600 })
  })
  it('conta perda sem pedido uma vez só, e o prejuízo do cancelado', async () => {
    const { b, pedido, item, variacao, material_id } = await mes()
    const r = { quantidade: 1, impressao_min: 0, data: '2026-12-11', materiais: [{ material_id, quantidade_mil: 100_000 }] }
    const alvo = { variacao_id: variacao, descricao: 'Placa' }
    await registrarProducao(b, { ...alvo, pedido_id: null, item_id: null }, { ...r, tipo: 'perda', motivo: 'x' })
    await registrarProducao(b, { ...alvo, pedido_id: pedido, item_id: item }, { ...r, tipo: 'producao', motivo: null })
    await mudarEtapa(b, pedido, 'cancelado', 'desistiu')
    expect(calcular(await ler(b), DEZ)).toMatchObject({ faturamento: 0, lucroPedidos: 0, geral: { perdas: 1000, cancelados: 1000, lucroLiquido: -2000 } })
  })
  it('filtra e divide o pedido entre os produtos sem perder centavos', async () => {
    const { b, pedido, variacao } = await mes()
    await criar(b, 'itens_pedido', { pedido_id: pedido, variacao_id: null, descricao: 'Avulso', quantidade: 3, preco_centavos: 3333, custo: custoAvulso(1000), personalizacao: null })
    await salvar(b, 'pedidos', pedido, { desconto_bp: 700, frete_centavos: 1500, frete_custo_centavos: 1700 })
    const base = await ler(b), tudo = calcular(base, DEZ), produto = (await b.variacoes.get(variacao))!.produto_id
    const partes = [produto, AVULSO].map(p => calcular(base, { ...DEZ, produto: p }))
    expect(tudo.faturamento).toBeCloseTo(base.vendas[0].resumo.total)
    expect(tudo.lucroPedidos).toBeCloseTo(base.vendas[0].resumo.lucroReal)
    expect(partes[0].faturamento + partes[1].faturamento).toBeCloseTo(tudo.faturamento)
    expect(partes[0].lucroPedidos + partes[1].lucroPedidos).toBeCloseTo(tudo.lucroPedidos)
    expect(partes[0].geral).toBeNull()
    expect(ranking(tudo.linhas).map(p => p.pecas).sort()).toEqual([2, 3])
    expect(calcular(base, { ...DEZ, cliente: 'outro' }).pedidos).toHaveLength(0)
    expect(calcular(base, { ...DEZ, de: '2026-11-01', ate: '2026-11-30' }).faturamento).toBe(0)
  })
  it('compara com o período anterior certo', () => {
    expect(anterior({ de: '2027-03-01', ate: '2027-03-31' })).toEqual({ de: '2027-02-01', ate: '2027-02-28' })
    expect(anterior({ de: '2026-01-01', ate: '2026-12-31' })).toEqual({ de: '2025-01-01', ate: '2025-12-31' })
    expect(anterior({ de: '2026-12-08', ate: '2026-12-14' })).toEqual({ de: '2026-12-01', ate: '2026-12-07' })
  })
})

describe('despesas que se repetem', () => {
  const REC = { descricao: 'Internet', categoria: 'Internet e telefone', valor_centavos: 9990, so_caixa: false, dia: 31, inicio: '2026-12-31' }
  it('cria uma por mês, no último dia quando o mês é curto', async () => {
    const b = new Banco(`rec-${Math.random()}`)
    await criar(b, 'recorrencias', REC)
    await gerarRecorrentes(b, '2027-02-10'); await gerarRecorrentes(b, '2027-02-10')
    expect((await b.despesas.toArray()).map(d => d.data).sort()).toEqual(['2026-12-31', '2027-01-31', '2027-02-28'])
  })
  it('dois aparelhos não duplicam, e a criação automática não apaga o que já foi pago', async () => {
    const s = new Servidor(), a = new Banco(`rec-${Math.random()}`), b = new Banco(`rec-${Math.random()}`)
    const id = await criar(a, 'recorrencias', REC)
    await sincronizar(a, s); await sincronizar(b, s)
    await gerarRecorrentes(a, '2027-01-02'); await gerarRecorrentes(b, '2027-01-02')
    await salvar(a, 'despesas', `${id}:2026-12`, { paga_em: '2027-01-01' })
    await mandarParaLixeira(a, 'despesas', `${id}:2027-01`)
    await sincronizar(a, s); await sincronizar(b, s)
    await gerarRecorrentes(b, '2027-01-02'); await sincronizar(b, s); await sincronizar(a, s)
    for (const x of [a, b]) {
      expect(await x.despesas.count()).toBe(2)
      expect((await x.despesas.get(`${id}:2026-12`))?.paga_em).toBe('2027-01-01')
      expect((await x.despesas.get(`${id}:2027-01`))?.excluido_em).toBeTruthy()
    }
  })
})

it('exporta CSV seguro e grava a planilha para conferência', async () => {
  expect(csv({ nome: 'x', titulos: ['A', 'B'], linhas: [['=1+1', { centavos: -123456.4 }], ['a;"b"', 1.5]] })).toBe('\ufeffA;B\r\n\'=1+1;-1234,56\r\n"a;""b""";1,5\r\n')
  const { b } = await mes()
  await despesa(b, { descricao: '<Café & "pão">', paga_em: '2026-12-06' })
  const base = await ler(b)
  const arquivo = xlsx(planilhas(calcular(base, DEZ), base, DEZ, 'Dezembro', () => 'Placa', () => 'PLA'))
  mkdirSync('node_modules/.ajuda', { recursive: true })
  writeFileSync('node_modules/.ajuda/teste.xlsx', arquivo)
  expect(arquivo.slice(0, 2)).toEqual(new Uint8Array([0x50, 0x4b]))
})
