import { custoMaterial, nomeMaterial } from './dados/estoque'
import type { Canal, Configuracoes, Ficha, Material, Variacao } from './dados/tipos'

/**
 * Todos os valores são em centavos, com fração. Arredonde só ao mostrar ou gravar.
 *   Produção = (filamento + energia + desgaste) x (1 + falhas)
 *   Custo    = produção + mão de obra + insumos
 *   Preço    = (custo + taxa fixa) / (1 - taxa - imposto - margem)
 */
export interface Catalogo {
  config?: Configuracoes
  materiais: Map<string, Material>
  variacoes: Map<string, Variacao>
}
/** `usos` separa o total (com descarte) por parte da peça. */
export interface Parcela { material: Material; quantidade_mil: number; descarte_mil: number; centavos: number; usos: Uso[] }
export interface Uso { uso: string; quantidade_mil: number }
export interface Custo {
  filamentos: Parcela[]; insumos: Parcela[]
  filamento: number; energia: number; desgaste: number; falhas: number; producao: number
  trabalho: number; insumo: number; total: number
  impressao_min: number; trabalho_min: number
  /** O que falta preencher. Entra na conta como zero, então o custo real é maior. */
  faltando: string[]
}

/** A variação `de` usa `alvo`, direta ou indiretamente? */
export function contem(de: string, alvo: string, variacoes: Map<string, Variacao>, vistos = new Set<string>()): boolean {
  if (de === alvo) return true
  if (vistos.has(de)) return false
  vistos.add(de)
  return (variacoes.get(de)?.componentes ?? []).some(c => contem(c.variacao_id, alvo, variacoes, vistos))
}

export function calcularCusto(ficha: Ficha, { config, materiais, variacoes }: Catalogo): Custo {
  const usados = new Map<string, { quantidade_mil: number; descarte_mil: number; usos: Uso[] }>()
  const faltando = new Set<string>()
  let impressao_min = 0, trabalho_min = 0

  function somar(f: Ficha, vezes: number, caminho: string[]) {
    impressao_min += f.impressao_min * vezes
    trabalho_min += f.trabalho_min * vezes
    for (const i of f.itens) {
      const u = usados.get(i.material_id) ?? { quantidade_mil: 0, descarte_mil: 0, usos: [] }
      const uso = i.uso ?? '', total = (i.quantidade_mil + i.descarte_mil) * vezes
      const igual = u.usos.find(x => x.uso.toLocaleLowerCase('pt-BR') === uso.toLocaleLowerCase('pt-BR'))
      if (igual) igual.quantidade_mil += total
      else u.usos.push({ uso, quantidade_mil: total })
      usados.set(i.material_id, { quantidade_mil: u.quantidade_mil + i.quantidade_mil * vezes, descarte_mil: u.descarte_mil + i.descarte_mil * vezes, usos: u.usos })
    }
    for (const c of f.componentes) {
      const v = variacoes.get(c.variacao_id)
      if (!v) faltando.add('um produto do kit que não existe mais')
      else if (caminho.includes(v.id)) faltando.add(`kit que contém ele mesmo (${v.nome})`)
      else somar(v, vezes * c.quantidade, [...caminho, v.id])
    }
  }
  somar(ficha, 1, [])

  const filamentos: Parcela[] = [], insumos: Parcela[] = []
  for (const [id, u] of usados) {
    const material = materiais.get(id)
    if (!material) { faltando.add('um material que não existe mais'); continue }
    const custo = custoMaterial(material, u.quantidade_mil + u.descarte_mil)
    if (custo == null) faltando.add(`preço de ${nomeMaterial(material)}`)
    ;(material.tipo === 'filamento' ? filamentos : insumos).push({ material, ...u, centavos: custo ?? 0 })
  }

  const usar = (v: number | null | undefined, nome: string, precisa = true) => {
    if (v == null && precisa) faltando.add(nome)
    return v ?? 0
  }
  const imprime = impressao_min > 0
  const soma = (ps: Parcela[]) => ps.reduce((t, p) => t + p.centavos, 0)
  const horas = impressao_min / 60
  const filamento = soma(filamentos)
  const energia = (horas * usar(config?.consumo_watts, 'consumo da impressora', imprime) * usar(config?.kwh_centesimos_centavo, 'preço do kWh', imprime)) / 100_000
  const desgaste = horas * usar(config?.desgaste_hora_centavos, 'desgaste por hora', imprime)
  const base = filamento + energia + desgaste
  const falhas = (base * usar(config?.falhas_bp, '% de falhas', imprime || filamentos.length > 0)) / 10_000
  const producao = base + falhas
  const trabalho = (trabalho_min / 60) * usar(config?.hora_trabalho_centavos, 'valor da sua hora', trabalho_min > 0)
  const insumo = soma(insumos)
  return {
    filamentos, insumos, filamento, energia, desgaste, falhas, producao, trabalho, insumo,
    total: producao + trabalho + insumo, impressao_min, trabalho_min, faltando: [...faltando],
  }
}

export type Taxas = Pick<Canal, 'taxa_fixa_por_unidade'> & { taxa_bp: number; taxa_fixa_centavos: number; imposto_bp: number }

const fixaTotal = (t: Taxas, quantidade: number) => t.taxa_fixa_centavos * (t.taxa_fixa_por_unidade ? quantidade : 1)

/** Preço unitário com fração, ou null se as porcentagens somarem 100% ou mais. */
export function precoPara(custoUnitario: number, t: Taxas, margem_bp: number, quantidade: number): number | null {
  const resto = 10_000 - t.taxa_bp - t.imposto_bp - margem_bp
  if (resto <= 0) return null
  return ((custoUnitario * quantidade + fixaTotal(t, quantidade)) * 10_000) / resto / quantidade
}

export function precoSugerido(custoUnitario: number, t: Taxas, margem_bp: number, quantidade: number) {
  const p = precoPara(custoUnitario, t, margem_bp, quantidade)
  return p == null ? null : Math.round(p)
}

/** Arredonda para cima: um centavo a menos já daria prejuízo. */
export function precoMinimo(custoUnitario: number, t: Taxas, quantidade: number) {
  const p = precoPara(custoUnitario, t, 0, quantidade)
  return p == null ? null : Math.ceil(p - 1e-6)
}

export interface Venda { unitario: number; receita: number; custo: number; taxa: number; fixa: number; imposto: number; lucro: number; margem: number | null }

export function simularVenda(custoUnitario: number, t: Taxas, preco_centavos: number, quantidade: number, desconto_bp: number): Venda {
  const unitario = Math.round((preco_centavos * (10_000 - desconto_bp)) / 10_000)
  const receita = unitario * quantidade
  const custo = custoUnitario * quantidade
  const taxa = (receita * t.taxa_bp) / 10_000
  const imposto = (receita * t.imposto_bp) / 10_000
  const fixa = fixaTotal(t, quantidade)
  const lucro = receita - custo - taxa - imposto - fixa
  return { unitario, receita, custo, taxa, fixa, imposto, lucro, margem: receita ? lucro / receita : null }
}
