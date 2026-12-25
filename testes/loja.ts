import { Banco, criar, salvar } from '../src/dados/banco'
import type { Personalizacao } from '../src/dados/tipos'
import { adicionarProduto, criarPedido, feitoDe, itensDe, pagamentosDe, salvarItem } from '../src/dados/vendas'
import { PERSONALIZACAO_VAZIA, resumir } from '../src/pedidos'
import { CONFIG, PLA } from './exemplos'

let n = 0
/** Placa: 100 g de PLA (R$ 10), 1 h de impressão e 6 min de trabalho (R$ 3). Custo: (10 + 0,10 + 0,50) x 1,1 + 3 = R$ 14,66. */
export async function loja() {
  const b = new Banco(`loja-${Math.random()}-${n++}`)
  await salvar(b, 'configuracoes', 'padrao', CONFIG)
  await criar(b, 'canais', { nome: 'Loja', taxa_bp: 1000, taxa_fixa_centavos: 200, taxa_fixa_por_unidade: false, ativo: true })
  const material_id = await criar(b, 'materiais', PLA)
  const produto_id = await criar(b, 'produtos', { nome: 'Placa', categoria: null, descricao: null, situacao: 'ativo' })
  const variacao = await criar(b, 'variacoes', { produto_id, nome: 'Pix', impressao_min: 60, trabalho_min: 6, itens: [{ material_id, quantidade_mil: 90_000, descarte_mil: 10_000 }], componentes: [], preco_centavos: 5000, ativa: true })
  const pedido = await criarPedido(b, { nome: 'Maria' })
  const item = await adicionarProduto(b, pedido, variacao, 2, 5000)
  const ler = async () => { const p = (await b.pedidos.get(pedido))!; return { p, itens: await itensDe(b, pedido), r: resumir(p, await itensDe(b, pedido), await pagamentosDe(b, pedido), await feitoDe(b, pedido)) } }
  const personalizar = async (d: Partial<Personalizacao>) => salvarItem(b, (await b.itens_pedido.get(item))!, { personalizacao: { ...PERSONALIZACAO_VAZIA, ...d } })
  const pagar = (tipo: 'recebido' | 'devolvido', valor_centavos: number) => criar(b, 'pagamentos', { pedido_id: pedido, tipo, valor_centavos, forma: 'pix', data: '2026-12-25', observacao: 'da Maria' })
  return { b, pedido, item, variacao, material_id, ler, personalizar, pagar }
}
