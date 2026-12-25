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
  ativo: boolean
}

export interface Tabelas {
  configuracoes: Configuracoes
  canais: Canal
}
export type NomeTabela = keyof Tabelas

type Regra = (v: unknown) => boolean
const inteiro = (max = 2_147_483_647): Regra => v => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max)

/** Colunas de negócio de cada tabela. Usado na sincronização e na validação do backup. */
export const COLUNAS: Record<NomeTabela, Record<string, Regra>> = {
  configuracoes: {
    kwh_centesimos_centavo: inteiro(),
    consumo_watts: inteiro(),
    desgaste_hora_centavos: inteiro(),
    hora_trabalho_centavos: inteiro(),
    falhas_bp: inteiro(10000),
    imposto_bp: inteiro(9999),
    margem_bp: inteiro(9999),
  },
  canais: {
    nome: v => typeof v === 'string' && v.trim().length > 0 && v.length <= 60,
    taxa_bp: inteiro(9999),
    taxa_fixa_centavos: inteiro(),
    ativo: v => typeof v === 'boolean',
  },
}
export const TABELAS = Object.keys(COLUNAS) as NomeTabela[]
