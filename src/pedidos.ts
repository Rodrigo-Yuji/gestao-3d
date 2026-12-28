import type { Custo } from './calculo'
import type { Cliente, CustoCopiado, Etapa, ItemPedido, Pagamento, Pedido, Personalizacao, Producao, Pronto, TipoChave } from './dados/tipos'
import { dataBR, reais } from './numeros'

export const ETAPAS: [Etapa, string][] = [
  ['orcamento', 'Orçamento'], ['dados', 'Aguardando dados'], ['aprovacao', 'Aguardando aprovação'], ['fila', 'Na fila'], ['imprimindo', 'Imprimindo'],
  ['acabamento', 'Acabamento'], ['pronto', 'Pronto'], ['entregue', 'Entregue'], ['cancelado', 'Cancelado'],
]
export const nomeEtapa = (e: Etapa) => ETAPAS.find(x => x[0] === e)![1]
export const EXIGEM_CHECKLIST: Etapa[] = ['imprimindo', 'acabamento', 'pronto', 'entregue']
export const proximaEtapa = (e: Etapa): Etapa | null => (e === 'entregue' || e === 'cancelado' ? null : ETAPAS[ETAPAS.findIndex(x => x[0] === e) + 1][0])
export const emAberto = (p: Pedido) => p.etapa !== 'entregue' && p.etapa !== 'cancelado'
export const atrasado = (p: Pedido, hoje: string) => emAberto(p) && p.etapa !== 'orcamento' && !!p.prazo && p.prazo < hoje

/** Congela o custo do dia. Guarda milésimos de centavo para arredondar só no fim. */
export function copiarCusto(c: Custo): CustoCopiado {
  const mc = (v: number) => Math.round(v * 1000)
  return {
    filamento_mc: mc(c.filamento), energia_mc: mc(c.energia), desgaste_mc: mc(c.desgaste), falhas_mc: mc(c.falhas), trabalho_mc: mc(c.trabalho), insumo_mc: mc(c.insumo),
    impressao_min: c.impressao_min, trabalho_min: c.trabalho_min,
    materiais: [...c.filamentos, ...c.insumos].flatMap(p => p.usos.map(u => ({ material_id: p.material.id, quantidade_mil: u.quantidade_mil, ...(u.uso && { uso: u.uso }) }))),
    faltando: c.faltando,
  }
}
/**
 * Pedido feito antes de a ficha dizer para que serve cada filamento: separa pelas partes da ficha de hoje.
 * O total de cada material continua o que foi copiado no pedido.
 */
export function comPartes(copia: CustoCopiado, hoje: CustoCopiado): CustoCopiado {
  if (copia.materiais.some(x => x.uso)) return copia
  return { ...copia, materiais: copia.materiais.flatMap(x => {
    const partes = hoje.materiais.filter(h => h.material_id === x.material_id), total = partes.reduce((t, h) => t + h.quantidade_mil, 0)
    if (!total || !partes.some(h => h.uso)) return [x]
    let resta = x.quantidade_mil
    return partes.map((h, n) => {
      const quantidade_mil = n === partes.length - 1 ? resta : Math.min(resta, Math.round((x.quantidade_mil * h.quantidade_mil) / total))
      resta -= quantidade_mil
      return { ...h, quantidade_mil }
    })
  }) }
}
/** Item avulso: só um valor informado. null = você não sabe o custo. */
export const custoAvulso = (centavos: number | null): CustoCopiado => ({
  filamento_mc: 0, energia_mc: 0, desgaste_mc: 0, falhas_mc: 0, trabalho_mc: 0, insumo_mc: (centavos ?? 0) * 1000,
  impressao_min: 0, trabalho_min: 0, materiais: [], faltando: centavos == null ? ['custo do item avulso'] : [],
})
export const custoUnitario = (c: CustoCopiado) => (c.filamento_mc + c.energia_mc + c.desgaste_mc + c.falhas_mc + c.trabalho_mc + c.insumo_mc) / 1000

export interface Resumo {
  subtotal: number; desconto: number; produtos: number; total: number
  custo: number; trabalho: number; taxa: number; fixa: number; imposto: number; frete: number; lucro: number; margem: number | null
  recebido: number; aReceber: number; aDevolver: number; faltando: string[]
  /** Com o gasto de verdade: perdas e reimpressões entram, a % de falhas não. */
  perdas: number; custoReal: number; lucroReal: number
}

export interface Feito { producoes: Producao[]; prontos: Pronto[] }
const somaQtd = (l: { quantidade: number }[]) => l.reduce((t, x) => t + x.quantidade, 0)

/** Peças do item já prontas: impressas para ele ou tiradas do estoque de prontos. */
export const pecasFeitas = (item: string, { producoes, prontos }: Feito) =>
  somaQtd(producoes.filter(x => x.item_id === item && x.tipo === 'producao')) - somaQtd(prontos.filter(x => x.item_id === item && x.tipo === 'venda'))
export const pecasFaltando = (i: ItemPedido, f: Feito) => Math.max(0, i.quantidade - pecasFeitas(i.id, f))

/** Custo do item com o que foi gasto de verdade. O que ainda não foi impresso entra pelo previsto, sem a % de falhas. */
export function gastoReal(i: ItemPedido, { producoes, prontos }: Feito, cancelado: boolean) {
  const dele = producoes.filter(x => x.item_id === i.id), boas = dele.filter(x => x.tipo === 'producao')
  const custo = (l: Producao[]) => l.reduce((t, x) => t + x.custo_mc, 0) / 1000
  const n = somaQtd(boas), perdas = custo(dele.filter(x => x.tipo !== 'producao'))
  if (cancelado) {
    // Peças guardadas nos prontos continuam valendo; o resto virou prejuízo.
    const guardadas = somaQtd(prontos.filter(x => x.item_id === i.id && (x.tipo === 'cancelamento' || x.tipo === 'venda')))
    return { perdas, custo: perdas + custo(boas) * (n ? 1 - Math.min(1, Math.max(0, guardadas) / n) : 0) }
  }
  const previsto = custoUnitario(i.custo) - (i.custo.falhas_mc + i.custo.trabalho_mc) / 1000
  return { perdas, custo: perdas + custo(boas) + previsto * Math.max(0, i.quantidade - n) + (i.custo.trabalho_mc * i.quantidade) / 1000 }
}

/** Em centavos. Taxa e imposto incidem sobre os produtos já com desconto, sem o frete. */
export function resumir(p: Pedido, itens: ItemPedido[], pagamentos: Pagamento[], feito: Feito = { producoes: [], prontos: [] }): Resumo {
  const soma = <T,>(l: T[], f: (x: T) => number) => l.reduce((t, x) => t + f(x), 0)
  const subtotal = soma(itens, i => i.preco_centavos * i.quantidade)
  const desconto = Math.min(subtotal, p.desconto_bp == null ? p.desconto_centavos : Math.round((subtotal * p.desconto_bp) / 10_000))
  const produtos = subtotal - desconto
  const total = produtos + p.frete_centavos
  const custo = soma(itens, i => custoUnitario(i.custo) * i.quantidade)
  const trabalho = soma(itens, i => (i.custo.trabalho_mc * i.quantidade) / 1000)
  const taxa = (produtos * (p.taxa_bp ?? 0)) / 10_000
  const imposto = (produtos * (p.imposto_bp ?? 0)) / 10_000
  const fixa = itens.length ? (p.taxa_fixa_centavos ?? 0) * (p.taxa_fixa_por_unidade ? soma(itens, i => i.quantidade) : 1) : 0
  const frete = p.frete_centavos - p.frete_custo_centavos
  const lucro = produtos + frete - custo - taxa - fixa - imposto
  const recebido = soma(pagamentos, x => (x.tipo === 'recebido' ? x.valor_centavos : -x.valor_centavos))
  const devido = p.etapa === 'cancelado' ? 0 : total
  const reais = itens.map(i => gastoReal(i, feito, p.etapa === 'cancelado'))
  const custoReal = soma(reais, x => x.custo), perdas = soma(reais, x => x.perdas)
  const faltando = new Set(itens.flatMap(i => i.custo.faltando))
  if (p.taxa_bp == null || p.taxa_fixa_centavos == null) faltando.add('taxa do canal')
  if (p.imposto_bp == null) faltando.add('imposto')
  return {
    subtotal, desconto, produtos, total, custo, trabalho, taxa, fixa, imposto, frete, lucro, margem: produtos ? lucro / produtos : null,
    recebido, aReceber: p.etapa === 'orcamento' ? 0 : Math.max(0, devido - recebido), aDevolver: Math.max(0, recebido - devido), faltando: [...faltando],
    perdas, custoReal, lucroReal: p.etapa === 'cancelado' ? -custoReal : produtos + frete - custoReal - taxa - fixa - imposto,
  }
}

export const PERSONALIZACAO_VAZIA: Personalizacao = { cor_placa: '', cor_relevo: '', cor_suporte: '', nome: '', tipo_chave: '', chave_pix: '', copia_cola: '', instagram: '', observacao: '' }
const temPix = (i: ItemPedido) => !!(i.personalizacao?.chave_pix || i.personalizacao?.copia_cola)

/** O que o pedido precisa conferir antes de imprimir. Peça sem personalização não exige nada. */
export function exigencias(itens: ItemPedido[]) {
  return {
    previa: itens.some(i => i.personalizacao),
    qr: itens.some(i => temPix(i) || i.personalizacao?.instagram),
    recebedor: itens.some(temPix),
  }
}
export function pendencias(p: Pedido, itens: ItemPedido[], temPrevia: boolean): string[] {
  const e = exigencias(itens)
  return [
    e.qr && !p.qr_lido && 'ler o QR Code com o celular',
    e.recebedor && !p.recebedor_conferido && 'conferir o nome do recebedor',
    e.previa && !(p.previa_aprovada_em && temPrevia) && 'registrar a prévia aprovada, com data e anexo',
  ].filter((x): x is string => !!x)
}

/** Motivo para não poder ir a esta etapa, ou vazio. */
export function impedimento(p: Pedido, itens: ItemPedido[], temPrevia: boolean, nova: Etapa): string {
  if (nova === 'cancelado' || nova === 'orcamento') return ''
  if (!itens.length) return 'Adicione pelo menos um item.'
  const falta = EXIGEM_CHECKLIST.includes(nova) ? pendencias(p, itens, temPrevia) : []
  return falta.length ? `Antes de imprimir, falta ${falta.join('; ')}.` : ''
}

/** Forma padrão da chave, ou null se não parece válida para o tipo. */
export function normalizarChave(tipo: TipoChave, chave: string): string | null {
  const t = chave.trim(), so = t.replace(/\D/g, '')
  if (tipo === 'cpf') return so.length === 11 ? so : null
  if (tipo === 'cnpj') { const c = t.replace(/[.\-/\s]/g, '').toUpperCase(); return /^[0-9A-Z]{12}\d{2}$/.test(c) ? c : null }
  if (tipo === 'celular') { const n = so.length === 13 && so.startsWith('55') ? so.slice(2) : so; return n.length === 11 ? `+55${n}` : null }
  if (tipo === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t.toLowerCase() : null
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(t) ? t.toLowerCase() : null
}

function campos(t: string): Map<string, string> | null {
  const m = new Map<string, string>()
  for (let i = 0; i < t.length; ) {
    const n = Number(t.slice(i + 2, i + 4))
    if (!/^\d{4}$/.test(t.slice(i, i + 4)) || i + 4 + n > t.length) return null
    m.set(t.slice(i, i + 2), t.slice(i + 4, i + 4 + n))
    i += 4 + n
  }
  return m
}
export function crc16(t: string) {
  let c = 0xffff
  for (const b of new TextEncoder().encode(t)) {
    c ^= b << 8
    for (let i = 0; i < 8; i++) c = (c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1) & 0xffff
  }
  return c.toString(16).toUpperCase().padStart(4, '0')
}
/** Lê o Pix Copia e Cola e confere o código verificador. null = código inválido. */
export function lerPix(codigo: string): { recebedor: string; chave: string | null; valor: string | null } | null {
  const t = codigo.trim(), m = campos(t)
  if (!m || !t.startsWith('000201') || t.slice(-8, -4) !== '6304' || crc16(t.slice(0, -4)) !== t.slice(-4).toUpperCase()) return null
  for (let i = 26; i <= 51; i++) {
    const conta = campos(m.get(String(i)) ?? '')
    if (conta?.get('00')?.toLowerCase() === 'br.gov.bcb.pix') return { recebedor: m.get('59') ?? '', chave: conta.get('01') ?? null, valor: m.get('54') ?? null }
  }
  return null
}

export function linkWhatsApp(numero: string | null | undefined, texto = '') {
  let n = (numero ?? '').replace(/\D/g, '').replace(/^0+/, '')
  if (n.length === 10 || n.length === 11) n = `55${n}`
  return `https://wa.me/${n}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`
}

export function textoOrcamento(p: Pedido, itens: ItemPedido[], cliente: Cliente | undefined, negocio: string | null | undefined) {
  const r = resumir(p, itens, [])
  const blocos = [
    [`*${p.etapa === 'orcamento' ? 'Orçamento' : 'Pedido'} ${p.numero}*${negocio ? ` - ${negocio}` : ''}`, cliente && !cliente.anonimizado && `Cliente: ${cliente.nome}`],
    itens.map(i => `${i.quantidade}x ${i.descricao}: ${reais(i.preco_centavos * i.quantidade)}`),
    [r.desconto > 0 && `Desconto: -${reais(r.desconto)}`, p.frete_centavos > 0 && `Frete: ${reais(p.frete_centavos)}`, `*Total: ${reais(r.total)}*`],
    [p.prazo && `Prazo: ${dataBR(p.prazo)}`, p.validade && p.etapa === 'orcamento' && `Válido até ${dataBR(p.validade)}`],
  ]
  return blocos.map(b => b.filter(Boolean).join('\n')).filter(Boolean).join('\n\n')
}
