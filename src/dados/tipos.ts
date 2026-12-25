export interface Linha {
  id: string
  alterado_em: number
  excluido_em: number | null
  /** 1 = ainda não enviado. Existe só no aparelho. */
  pendente: 0 | 1
}

export interface Configuracoes extends Linha {
  kwh_centesimos_centavo: number | null
  consumo_watts: number | null
  desgaste_hora_centavos: number | null
  hora_trabalho_centavos: number | null
  falhas_bp: number | null
  imposto_bp: number | null
  margem_bp: number | null
}

export interface Canal extends Linha {
  nome: string
  taxa_bp: number | null
  taxa_fixa_centavos: number | null
  taxa_fixa_por_unidade: boolean
  ativo: boolean
}

/** Sufixo _mil = milésimos: 12,5 g = 12500. */
export interface Material extends Linha {
  tipo: 'filamento' | 'insumo'
  nome: string | null
  marca: string | null
  material: string | null
  cor: string | null
  unidade: string
  preco_centavos: number | null
  embalagem_mil: number | null
  minimo_mil: number | null
  ativo: boolean
}

export type TipoMovimento = 'inicial' | 'compra' | 'uso' | 'perda' | 'ajuste'
export interface Movimento extends Linha {
  material_id: string
  tipo: TipoMovimento
  quantidade_mil: number
  valor_centavos: number | null
  motivo: string | null
  data: string
}

export interface Produto extends Linha {
  nome: string
  categoria: string | null
  descricao: string | null
  situacao: 'rascunho' | 'ativo' | 'inativo'
}

export interface ItemFicha { material_id: string; quantidade_mil: number; descarte_mil: number }
export interface Componente { variacao_id: string; quantidade: number }
export interface Ficha { impressao_min: number; trabalho_min: number; itens: ItemFicha[]; componentes: Componente[] }
export interface Variacao extends Linha, Ficha {
  produto_id: string
  nome: string
  preco_centavos: number | null
  ativa: boolean
}

export interface Anexo extends Linha {
  dono_id: string
  tipo: 'foto' | 'arquivo' | 'link'
  nome: string
  url: string | null
  caminho: string | null
  tamanho: number | null
}

export interface Tabelas {
  configuracoes: Configuracoes
  canais: Canal
  materiais: Material
  movimentos: Movimento
  produtos: Produto
  variacoes: Variacao
  anexos: Anexo
}
export type NomeTabela = keyof Tabelas

type Regra = (v: unknown) => boolean
const MAX = 2_147_483_647
const numero = (min = 0, max = MAX): Regra => v => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const texto = (max: number): Regra => v => typeof v === 'string' && v.trim().length > 0 && v.length <= max
const vazioOu = (r: Regra): Regra => v => v === null || r(v)
const inteiro = (max = MAX) => vazioOu(numero(0, max))
const textoLivre = (max: number): Regra => v => v === null || (typeof v === 'string' && v.length <= max)
const umDe = (...op: string[]): Regra => v => op.includes(v as string)
const logico: Regra = v => typeof v === 'boolean'
const lista = (campos: Record<string, Regra>): Regra => v =>
  Array.isArray(v) && v.every(i => i && typeof i === 'object' && Object.entries(campos).every(([c, r]) => r(i[c])))
export const urlSegura: Regra = v => typeof v === 'string' && v.length <= 2000 && /^https?:\/\//i.test(v) && URL.canParse(v)

/**
 * Colunas de negócio de cada tabela, para sincronização e validação do backup.
 * A ordem importa: quem é referenciado vem antes.
 */
export const COLUNAS: Record<NomeTabela, Record<string, Regra>> = {
  configuracoes: {
    kwh_centesimos_centavo: inteiro(), consumo_watts: inteiro(), desgaste_hora_centavos: inteiro(),
    hora_trabalho_centavos: inteiro(), falhas_bp: inteiro(10000), imposto_bp: inteiro(9999), margem_bp: inteiro(9999),
  },
  canais: { nome: texto(60), taxa_bp: inteiro(9999), taxa_fixa_centavos: inteiro(), taxa_fixa_por_unidade: logico, ativo: logico },
  materiais: {
    tipo: umDe('filamento', 'insumo'), nome: textoLivre(80), marca: textoLivre(60), material: textoLivre(40), cor: textoLivre(40),
    unidade: texto(12), preco_centavos: inteiro(), embalagem_mil: vazioOu(numero(1)), minimo_mil: inteiro(), ativo: logico,
  },
  movimentos: {
    material_id: texto(64), tipo: umDe('inicial', 'compra', 'uso', 'perda', 'ajuste'), quantidade_mil: numero(-MAX),
    valor_centavos: inteiro(), motivo: textoLivre(200), data: v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v),
  },
  produtos: { nome: texto(100), categoria: textoLivre(60), descricao: textoLivre(2000), situacao: umDe('rascunho', 'ativo', 'inativo') },
  variacoes: {
    produto_id: texto(64), nome: texto(80), impressao_min: numero(), trabalho_min: numero(),
    itens: lista({ material_id: texto(64), quantidade_mil: numero(), descarte_mil: numero() }),
    componentes: lista({ variacao_id: texto(64), quantidade: numero(1) }),
    preco_centavos: inteiro(), ativa: logico,
  },
  anexos: {
    dono_id: texto(64), tipo: umDe('foto', 'arquivo', 'link'), nome: texto(160), url: vazioOu(urlSegura),
    caminho: textoLivre(64), tamanho: inteiro(),
  },
}
export const TABELAS = Object.keys(COLUNAS) as NomeTabela[]

/** Valor de colunas que não existiam em versões anteriores do app. */
export const PADROES: Partial<Record<NomeTabela, Record<string, unknown>>> = { canais: { taxa_fixa_por_unidade: false } }
