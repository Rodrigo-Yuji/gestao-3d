import { criar, salvar, type Banco } from './banco'
import type { Material, Movimento, TipoMovimento } from './tipos'

export const hoje = () => new Date().toLocaleDateString('sv-SE')

export const nomeMaterial = (m: Material) =>
  m.tipo === 'filamento' ? [m.material, m.cor, m.marca].filter(Boolean).join(' ') : (m.nome ?? '')

export function somarSaldos(movimentos: Movimento[]) {
  const saldos = new Map<string, number>()
  for (const m of movimentos) if (!m.excluido_em) saldos.set(m.material_id, (saldos.get(m.material_id) ?? 0) + m.quantidade_mil)
  return saldos
}

export const estoqueBaixo = (m: Material, saldo: number) => !m.excluido_em && m.ativo && m.minimo_mil != null && saldo <= m.minimo_mil

/** Custo de uma quantidade, em centavos com fração. null se faltar preço ou tamanho da embalagem. */
export const custoMaterial = (m: Material, quantidade_mil: number) =>
  m.preco_centavos == null || !m.embalagem_mil ? null : (quantidade_mil * m.preco_centavos) / m.embalagem_mil

export async function comprar(banco: Banco, m: Material, embalagens: number, preco_centavos: number, data: string) {
  if (!m.embalagem_mil) throw new Error('Preencha o tamanho da embalagem antes de comprar.')
  const embalagem_mil = m.embalagem_mil
  await banco.transaction('rw', banco.materiais, banco.movimentos, async () => {
    await criar(banco, 'movimentos', { material_id: m.id, tipo: 'compra', quantidade_mil: embalagens * embalagem_mil, valor_centavos: embalagens * preco_centavos, motivo: null, data })
    // O custo dos produtos segue o preço da última compra.
    if (m.preco_centavos !== preco_centavos) await salvar(banco, 'materiais', m.id, { preco_centavos })
  })
}

export async function retirar(banco: Banco, m: Material, tipo: Extract<TipoMovimento, 'uso' | 'perda'>, quantidade_mil: number, motivo: string | null, data: string) {
  const custo = tipo === 'perda' ? custoMaterial(m, quantidade_mil) : null
  await criar(banco, 'movimentos', { material_id: m.id, tipo, quantidade_mil: -quantidade_mil, valor_centavos: custo == null ? null : Math.round(custo), motivo, data })
}

/** Você informa quanto há de verdade; o app registra a diferença. */
export async function ajustar(banco: Banco, m: Material, contado_mil: number, motivo: string | null, data: string) {
  await banco.transaction('rw', banco.movimentos, async () => {
    const saldo = somarSaldos(await banco.movimentos.where('material_id').equals(m.id).toArray()).get(m.id) ?? 0
    if (contado_mil !== saldo)
      await criar(banco, 'movimentos', { material_id: m.id, tipo: 'ajuste', quantidade_mil: contado_mil - saldo, valor_centavos: null, motivo, data })
  })
}
