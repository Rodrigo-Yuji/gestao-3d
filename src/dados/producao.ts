import { impedimento, pecasFaltando } from '../pedidos'
import { criar, gravar, mandarParaLixeira, restaurarDaLixeira, type Banco } from './banco'
import { custoMaterial, hoje } from './estoque'
import type { Configuracoes, ItemPedido, Material, Producao, Pronto } from './tipos'
import { feitoDe, itensDe, mudarEtapa, temPrevia } from './vendas'

export interface Alvo { pedido_id: string | null; item_id: string | null; variacao_id: string | null; descricao: string }
export interface Registro {
  tipo: Producao['tipo']; quantidade: number; impressao_min: number; motivo: string | null; data: string
  /** Total gasto de cada material, não por peça. */
  materiais: { material_id: string; quantidade_mil: number }[]
}

/** Um lançamento por material, mesmo que ele sirva a várias partes da peça. */
export function juntarMateriais(l: Registro['materiais']): Registro['materiais'] {
  const m = new Map<string, number>()
  for (const x of l) m.set(x.material_id, (m.get(x.material_id) ?? 0) + x.quantidade_mil)
  return [...m].map(([material_id, quantidade_mil]) => ({ material_id, quantidade_mil }))
}

export function somarProntos(l: Pronto[]) {
  const m = new Map<string, number>()
  for (const x of l) if (!x.excluido_em) m.set(x.variacao_id, (m.get(x.variacao_id) ?? 0) + x.quantidade)
  return m
}

/** Material, energia e desgaste do que foi gasto, em milésimos de centavo. */
export function custoDaImpressao(r: Pick<Registro, 'impressao_min' | 'materiais'>, materiais: Map<string, Material>, c?: Configuracoes) {
  const horas = r.impressao_min / 60
  const material = r.materiais.reduce((t, x) => { const m = materiais.get(x.material_id); return t + ((m && custoMaterial(m, x.quantidade_mil)) ?? 0) }, 0)
  const energia = (horas * (c?.consumo_watts ?? 0) * (c?.kwh_centesimos_centavo ?? 0)) / 100_000
  return Math.round((material + energia + horas * (c?.desgaste_hora_centavos ?? 0)) * 1000)
}

/** Registra uma impressão e dá baixa no estoque. Devolve o motivo de não poder, ou vazio. */
export async function registrarProducao(b: Banco, alvo: Alvo, r: Registro): Promise<string> {
  if (r.tipo !== 'producao' && !r.motivo) return 'Informe o motivo.'
  return gravar(b, async () => {
    const p = alvo.pedido_id ? await b.pedidos.get(alvo.pedido_id) : undefined
    if (p) {
      if (p.etapa === 'orcamento' || p.etapa === 'cancelado') return 'O cliente ainda não aceitou este pedido, ou ele foi cancelado.'
      const falta = impedimento(p, await itensDe(b, p.id), await temPrevia(b, p), 'imprimindo')
      if (falta) return falta
    }
    const materiais = new Map((await b.materiais.toArray()).map(m => [m.id, m]))
    const usados = r.materiais.filter(x => x.quantidade_mil > 0)
    const id = await criar(b, 'producoes', {
      ...alvo, tipo: r.tipo, quantidade: r.quantidade, impressao_min: r.impressao_min, motivo: r.motivo, data: r.data,
      custo_mc: custoDaImpressao({ ...r, materiais: usados }, materiais, await b.configuracoes.get('padrao')),
    })
    for (const x of usados) {
      const m = materiais.get(x.material_id), custo = m && r.tipo === 'perda' ? custoMaterial(m, x.quantidade_mil) : null
      await criar(b, 'movimentos', {
        material_id: x.material_id, tipo: r.tipo === 'perda' ? 'perda' : 'uso', quantidade_mil: -x.quantidade_mil,
        valor_centavos: custo == null ? null : Math.round(custo), motivo: `${r.quantidade}x ${alvo.descricao}`.slice(0, 200), data: r.data, producao_id: id,
      })
    }
    if (!p && r.tipo === 'producao' && alvo.variacao_id)
      await criar(b, 'prontos', { variacao_id: alvo.variacao_id, tipo: 'producao', quantidade: r.quantidade, valor_centavos: null, pedido_id: null, item_id: null, producao_id: id, motivo: null, data: r.data })
    if (p) await acompanharEtapa(b, p.id)
    return ''
  })
}

/** Começou a imprimir: vai para Imprimindo. Terminou tudo: vai para Acabamento. Nunca volta sozinho. */
async function acompanharEtapa(b: Banco, id: string) {
  const p = (await b.pedidos.get(id))!, feito = await feitoDe(b, id)
  const pronto = (await itensDe(b, id)).every(i => pecasFaltando(i, feito) === 0)
  if (['dados', 'aprovacao', 'fila', 'imprimindo'].includes(p.etapa)) {
    const nova = pronto ? 'acabamento' : 'imprimindo'
    if (nova !== p.etapa) await mudarEtapa(b, id, nova)
  }
}

/** Atende um item com peças que já estavam prontas. */
export async function usarProntos(b: Banco, i: ItemPedido, quantidade: number): Promise<string> {
  return gravar(b, async () => {
    const p = await b.pedidos.get(i.pedido_id)
    if (!p || p.etapa === 'orcamento' || p.etapa === 'cancelado') return 'O cliente ainda não aceitou este pedido, ou ele foi cancelado.'
    const saldo = i.variacao_id ? (somarProntos(await b.prontos.where('variacao_id').equals(i.variacao_id).toArray()).get(i.variacao_id) ?? 0) : 0
    if (!i.variacao_id || quantidade < 1 || quantidade > saldo) return 'Não há peças prontas suficientes.'
    await criar(b, 'prontos', { variacao_id: i.variacao_id, tipo: 'venda', quantidade: -quantidade, valor_centavos: null, pedido_id: i.pedido_id, item_id: i.id, producao_id: null, motivo: null, data: hoje() })
    if (!impedimento(p, await itensDe(b, p.id), await temPrevia(b, p), 'imprimindo')) await acompanharEtapa(b, p.id)
    return ''
  })
}

/** Desfaz (ou refaz) a impressão junto com tudo que ela mexeu no estoque. */
export const desfazerProducao = (b: Banco, id: string, refazer = false) => gravar(b, async () => {
  const mudar = refazer ? restaurarDaLixeira : mandarParaLixeira
  await mudar(b, 'producoes', id)
  for (const m of await b.movimentos.where('producao_id').equals(id).toArray()) await mudar(b, 'movimentos', m.id)
  for (const x of await b.prontos.where('producao_id').equals(id).toArray()) await mudar(b, 'prontos', x.id)
})

export const ajustarProntos = (b: Banco, variacao_id: string, tipo: 'perda' | 'ajuste', n: number, motivo: string | null, custoUnidade: number) => gravar(b, async () => {
  const saldo = somarProntos(await b.prontos.where('variacao_id').equals(variacao_id).toArray()).get(variacao_id) ?? 0
  const quantidade = tipo === 'perda' ? -n : n - saldo
  if (quantidade) await criar(b, 'prontos', { variacao_id, tipo, quantidade, valor_centavos: tipo === 'perda' ? Math.round(custoUnidade * n) : null, pedido_id: null, item_id: null, producao_id: null, motivo, data: hoje() })
})

export interface Necessidade { material_id: string; precisa: number; tem: number }
/** Quanto material falta para imprimir as peças informadas. */
export function necessidades(lista: { item: ItemPedido; falta: number }[], saldos: Map<string, number>): Necessidade[] {
  const m = new Map<string, number>()
  for (const { item, falta } of lista) for (const x of item.custo.materiais) m.set(x.material_id, (m.get(x.material_id) ?? 0) + x.quantidade_mil * falta)
  return [...m].map(([material_id, precisa]) => ({ material_id, precisa, tem: saldos.get(material_id) ?? 0 }))
}
