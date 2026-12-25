import type { Cliente, Despesa, ItemPedido, Movimento, Pagamento, Pedido, Producao, Pronto } from './dados/tipos'
import { atrasado, gastoReal, type Feito, type Resumo } from './pedidos'

export interface VendaCompleta { pedido: Pedido; cliente?: Cliente; itens: ItemPedido[]; pagamentos: Pagamento[]; feito: Feito; resumo: Resumo }
export interface Base {
  vendas: VendaCompleta[]; despesas: Despesa[]; movimentos: Movimento[]; producoes: Producao[]; prontos: Pronto[]
  /** De qual produto é cada variação. */
  produtoDe: Map<string, string>
}
export interface Filtro { de: string; ate: string; cliente: string; canal: string; produto: string }
export const AVULSO = 'avulso'

const dia = (d: Date) => d.toLocaleDateString('sv-SE')
const lerDia = (t: string) => { const [a, m, d] = t.split('-').map(Number); return new Date(a, m - 1, d) }
export const mesDe = (t: string, somar = 0) => { const d = lerDia(t); return { de: dia(new Date(d.getFullYear(), d.getMonth() + somar, 1)), ate: dia(new Date(d.getFullYear(), d.getMonth() + somar + 1, 0)) } }

/** Período anterior do mesmo tamanho: meses inteiros comparam com meses inteiros. */
export function anterior({ de, ate }: { de: string; ate: string }) {
  const a = lerDia(de), b = lerDia(ate)
  if (a.getDate() === 1 && ate === mesDe(ate).ate) {
    const meses = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() + 1
    return { de: mesDe(de, -meses).de, ate: mesDe(de, -1).ate }
  }
  const dias = Math.round((b.getTime() - a.getTime()) / 86_400_000) + 1
  return { de: dia(new Date(a.getFullYear(), a.getMonth(), a.getDate() - dias)), ate: dia(new Date(a.getFullYear(), a.getMonth(), a.getDate() - 1)) }
}

export interface LinhaItem { venda: VendaCompleta; item: ItemPedido; produto: string; faturamento: number; lucro: number }
/** Divide desconto, frete e taxas entre os itens pelo valor de cada um. A soma dá o pedido. */
export function ratear(v: VendaCompleta, produtoDe: Map<string, string>): LinhaItem[] {
  const { resumo: r, itens } = v, pecas = itens.reduce((t, i) => t + i.quantidade, 0)
  const semCusto = r.produtos + r.frete - r.taxa - r.fixa - r.imposto
  return itens.map(item => {
    const parte = r.subtotal ? (item.preco_centavos * item.quantidade) / r.subtotal : item.quantidade / pecas
    return { venda: v, item, produto: (item.variacao_id && produtoDe.get(item.variacao_id)) || AVULSO, faturamento: r.total * parte, lucro: semCusto * parte - gastoReal(item, v.feito, false).custo }
  })
}

export interface Resultado {
  linhas: LinhaItem[]; pedidos: VendaCompleta[]
  faturamento: number; lucroPedidos: number; ticket: number | null; maoDeObra: number
  /** Só existem sem filtro de cliente, canal ou produto. */
  geral: { despesas: number; perdas: number; cancelados: number; lucroLiquido: number } | null
  caixa: { recebido: number; taxas: number; fretes: number; compras: number | null; despesas: number | null; saldo: number | null } | null
}

const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((t, x) => t + f(x), 0)

/** Venda conta no dia em que o cliente aceitou. Caixa conta no dia em que o dinheiro entrou ou saiu. */
export function calcular(b: Base, f: Filtro): Resultado {
  const dentro = (d: string | null) => !!d && d >= f.de && d <= f.ate
  const escolhidas = b.vendas.filter(v => (!f.cliente || v.pedido.cliente_id === f.cliente) && (!f.canal || v.pedido.canal_id === f.canal))
  const linhas = escolhidas.filter(v => dentro(v.pedido.aceito_em) && v.pedido.etapa !== 'cancelado').flatMap(v => ratear(v, b.produtoDe)).filter(l => !f.produto || l.produto === f.produto)
  const pedidos = [...new Set(linhas.map(l => l.venda))]
  const faturamento = soma(linhas, l => l.faturamento), lucroPedidos = soma(linhas, l => l.lucro)
  const semFiltro = !f.cliente && !f.canal && !f.produto

  let geral: Resultado['geral'] = null
  if (semFiltro) {
    const despesas = soma(b.despesas.filter(d => dentro(d.data) && !d.so_caixa), d => d.valor_centavos)
    // Perdas de pedidos já estão no lucro de cada um; aqui entram as que não têm pedido.
    const perdas = soma(b.producoes.filter(p => dentro(p.data) && !p.pedido_id && p.tipo !== 'producao'), p => p.custo_mc / 1000)
      + soma(b.movimentos.filter(m => dentro(m.data) && m.tipo === 'perda' && !m.producao_id), m => m.valor_centavos ?? 0)
      + soma(b.prontos.filter(p => dentro(p.data) && p.tipo === 'perda'), p => p.valor_centavos ?? 0)
    const cancelados = -soma(b.vendas.filter(v => v.pedido.etapa === 'cancelado' && dentro(v.pedido.aceito_em)), v => v.resumo.lucroReal)
    geral = { despesas, perdas, cancelados, lucroLiquido: lucroPedidos - despesas - perdas - cancelados }
  }

  let caixa: Resultado['caixa'] = null
  if (!f.produto) {
    let recebido = 0, taxas = 0
    for (const v of escolhidas) for (const p of v.pagamentos) if (dentro(p.data)) {
      const valor = p.tipo === 'recebido' ? p.valor_centavos : -p.valor_centavos
      recebido += valor
      if (v.pedido.etapa !== 'cancelado' && v.resumo.total) taxas += ((v.resumo.taxa + v.resumo.fixa) * valor) / v.resumo.total
    }
    const fretes = soma(escolhidas.filter(v => dentro(v.pedido.entregue_em)), v => v.pedido.frete_custo_centavos)
    const compras = semFiltro ? soma(b.movimentos.filter(m => m.tipo === 'compra' && dentro(m.data)), m => m.valor_centavos ?? 0) : null
    const despesas = semFiltro ? soma(b.despesas.filter(d => dentro(d.paga_em)), d => d.valor_centavos) : null
    caixa = { recebido, taxas, fretes, compras, despesas, saldo: compras == null || despesas == null ? null : recebido - taxas - fretes - compras - despesas }
  }
  return {
    linhas, pedidos, faturamento, lucroPedidos, ticket: pedidos.length ? faturamento / pedidos.length : null,
    maoDeObra: soma(linhas, l => (l.item.custo.trabalho_mc * l.item.quantidade) / 1000), geral, caixa,
  }
}

export interface Posicao { produto: string; pecas: number; faturamento: number; lucro: number }
export function ranking(linhas: LinhaItem[]): Posicao[] {
  const m = new Map<string, Posicao>()
  for (const l of linhas) {
    const p = m.get(l.produto) ?? { produto: l.produto, pecas: 0, faturamento: 0, lucro: 0 }
    p.pecas += l.item.quantidade; p.faturamento += l.faturamento; p.lucro += l.lucro
    m.set(l.produto, p)
  }
  return [...m.values()]
}

/** Situação de hoje, sem depender do período. */
export const situacao = (vendas: VendaCompleta[], hoje: string) => ({ aReceber: soma(vendas, v => v.resumo.aReceber), atrasados: vendas.filter(v => atrasado(v.pedido, hoje)).length })
