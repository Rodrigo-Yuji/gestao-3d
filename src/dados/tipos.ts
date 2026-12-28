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
  negocio_nome: string | null
  negocio_contato: string | null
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
  /** Preenchido quando veio de uma impressão registrada. */
  producao_id: string | null
}

export interface Produto extends Linha {
  nome: string
  categoria: string | null
  descricao: string | null
  situacao: 'rascunho' | 'ativo' | 'inativo'
}

/** `uso` diz para que parte da peça vai o filamento. Só aparece quando preenchido. */
export interface ItemFicha { material_id: string; quantidade_mil: number; descarte_mil: number; uso?: string }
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
  apagado: boolean
}

export interface Cliente extends Linha {
  nome: string
  contato: string | null
  whatsapp: string | null
  instagram: string | null
  email: string | null
  documento: string | null
  endereco: string | null
  observacoes: string | null
  /** Dados pessoais apagados a pedido (LGPD). */
  anonimizado: boolean
}

export type Etapa = 'orcamento' | 'dados' | 'aprovacao' | 'fila' | 'imprimindo' | 'acabamento' | 'pronto' | 'entregue' | 'cancelado'
export interface Pedido extends Linha {
  numero: number
  cliente_id: string | null
  etapa: Etapa
  /** Cópia do canal e do imposto no dia. */
  canal_id: string | null
  canal_nome: string | null
  taxa_bp: number | null
  taxa_fixa_centavos: number | null
  taxa_fixa_por_unidade: boolean
  imposto_bp: number | null
  desconto_centavos: number
  /** Se preenchido, vale no lugar de desconto_centavos. */
  desconto_bp: number | null
  frete_centavos: number
  frete_custo_centavos: number
  data: string
  validade: string | null
  prazo: string | null
  aceito_em: string | null
  entregue_em: string | null
  observacoes: string | null
  motivo_cancelamento: string | null
  qr_lido: boolean
  recebedor_conferido: boolean
  previa_aprovada_em: string | null
  previa_anexo_id: string | null
}

/** Cópia do custo de uma unidade no dia. Sufixo _mc = milésimos de centavo. */
export interface CustoCopiado {
  filamento_mc: number; energia_mc: number; desgaste_mc: number; falhas_mc: number; trabalho_mc: number; insumo_mc: number
  impressao_min: number; trabalho_min: number
  /** O mesmo material aparece uma vez para cada parte da peça. */
  materiais: { material_id: string; quantidade_mil: number; uso?: string }[]
  faltando: string[]
}
export type TipoChave = 'cpf' | 'cnpj' | 'celular' | 'email' | 'aleatoria'
export interface Personalizacao {
  cor_placa: string; cor_relevo: string; cor_suporte: string; nome: string
  tipo_chave: TipoChave | ''; chave_pix: string; copia_cola: string; instagram: string; observacao: string
}
export interface ItemPedido extends Linha {
  pedido_id: string
  variacao_id: string | null
  descricao: string
  quantidade: number
  preco_centavos: number
  custo: CustoCopiado
  personalizacao: Personalizacao | null
}

export interface Pagamento extends Linha {
  pedido_id: string
  tipo: 'recebido' | 'devolvido'
  valor_centavos: number
  forma: 'pix' | 'dinheiro' | 'cartao' | 'plataforma' | 'outro'
  data: string
  observacao: string | null
}

/** Uma impressão que terminou. perda = não serviu; reimpressao = refez uma peça que já contava. */
export interface Producao extends Linha {
  pedido_id: string | null
  item_id: string | null
  variacao_id: string | null
  descricao: string
  tipo: 'producao' | 'perda' | 'reimpressao'
  quantidade: number
  impressao_min: number
  custo_mc: number
  motivo: string | null
  data: string
}

/** Entrada ou saída de produtos prontos. */
export interface Pronto extends Linha {
  variacao_id: string
  tipo: 'producao' | 'venda' | 'perda' | 'ajuste' | 'cancelamento'
  quantidade: number
  valor_centavos: number | null
  pedido_id: string | null
  item_id: string | null
  producao_id: string | null
  motivo: string | null
  data: string
}

export interface Recorrencia extends Linha { descricao: string; categoria: string; valor_centavos: number; so_caixa: boolean; dia: number; inicio: string }
export interface Despesa extends Linha {
  descricao: string
  categoria: string
  valor_centavos: number
  /** Já está no custo das peças: sai do caixa, mas não desconta do lucro outra vez. */
  so_caixa: boolean
  data: string
  paga_em: string | null
  recorrencia_id: string | null
  observacao: string | null
}
/** O id é o mês, como 2026-12. */
export interface Meta extends Linha { faturamento_centavos: number | null; lucro_centavos: number | null }

export interface Mudanca { campo: string; de: string | number | boolean | null; para: string | number | boolean | null }
/** Escrito uma vez, nunca alterado. */
export interface Historico extends Linha {
  tabela: string; registro_id: string
  /** O pedido, no caso de itens e pagamentos. */
  grupo_id: string
  acao: 'criou' | 'alterou' | 'excluiu' | 'restaurou'; rotulo: string; mudancas: Mudanca[]; em: number
}

export interface Tabelas {
  configuracoes: Configuracoes
  canais: Canal
  materiais: Material
  movimentos: Movimento
  produtos: Produto
  variacoes: Variacao
  clientes: Cliente
  pedidos: Pedido
  itens_pedido: ItemPedido
  pagamentos: Pagamento
  producoes: Producao
  prontos: Pronto
  recorrencias: Recorrencia
  despesas: Despesa
  metas: Meta
  historico: Historico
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
const objeto = (campos: Record<string, Regra>): Regra => v =>
  !!v && typeof v === 'object' && !Array.isArray(v) && Object.entries(campos).every(([c, r]) => r((v as Record<string, unknown>)[c]))
const data: Regra = v => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v)
const cadeia = (max: number): Regra => v => typeof v === 'string' && v.length <= max
const usoOpcional: Regra = v => v === undefined || cadeia(40)(v)
const simples: Regra = v => v === null || ['string', 'number', 'boolean'].includes(typeof v)
const mc = numero(0, Number.MAX_SAFE_INTEGER)
export const urlSegura: Regra = v => typeof v === 'string' && v.length <= 2000 && /^https?:\/\//i.test(v) && URL.canParse(v)

/**
 * Colunas de negócio de cada tabela, para sincronização e validação do backup.
 * A ordem importa: quem é referenciado vem antes.
 */
export const COLUNAS: Record<NomeTabela, Record<string, Regra>> = {
  configuracoes: {
    kwh_centesimos_centavo: inteiro(), consumo_watts: inteiro(), desgaste_hora_centavos: inteiro(),
    hora_trabalho_centavos: inteiro(), falhas_bp: inteiro(10000), imposto_bp: inteiro(9999), margem_bp: inteiro(9999),
    negocio_nome: textoLivre(80), negocio_contato: textoLivre(200),
  },
  canais: { nome: texto(60), taxa_bp: inteiro(9999), taxa_fixa_centavos: inteiro(), taxa_fixa_por_unidade: logico, ativo: logico },
  materiais: {
    tipo: umDe('filamento', 'insumo'), nome: textoLivre(80), marca: textoLivre(60), material: textoLivre(40), cor: textoLivre(40),
    unidade: texto(12), preco_centavos: inteiro(), embalagem_mil: vazioOu(numero(1)), minimo_mil: inteiro(), ativo: logico,
  },
  produtos: { nome: texto(100), categoria: textoLivre(60), descricao: textoLivre(2000), situacao: umDe('rascunho', 'ativo', 'inativo') },
  variacoes: {
    produto_id: texto(64), nome: texto(80), impressao_min: numero(), trabalho_min: numero(),
    itens: lista({ material_id: texto(64), quantidade_mil: numero(), descarte_mil: numero(), uso: usoOpcional }),
    componentes: lista({ variacao_id: texto(64), quantidade: numero(1) }),
    preco_centavos: inteiro(), ativa: logico,
  },
  clientes: {
    nome: texto(100), contato: textoLivre(100), whatsapp: textoLivre(30), instagram: textoLivre(60), email: textoLivre(120),
    documento: textoLivre(20), endereco: textoLivre(400), observacoes: textoLivre(2000), anonimizado: logico,
  },
  pedidos: {
    numero: numero(1), cliente_id: textoLivre(64),
    etapa: umDe('orcamento', 'dados', 'aprovacao', 'fila', 'imprimindo', 'acabamento', 'pronto', 'entregue', 'cancelado'),
    canal_id: textoLivre(64), canal_nome: textoLivre(60), taxa_bp: inteiro(9999), taxa_fixa_centavos: inteiro(), taxa_fixa_por_unidade: logico,
    imposto_bp: inteiro(9999), desconto_centavos: numero(), desconto_bp: inteiro(10000), frete_centavos: numero(), frete_custo_centavos: numero(),
    data, validade: vazioOu(data), prazo: vazioOu(data), aceito_em: vazioOu(data), entregue_em: vazioOu(data),
    observacoes: textoLivre(2000), motivo_cancelamento: textoLivre(300),
    qr_lido: logico, recebedor_conferido: logico, previa_aprovada_em: vazioOu(data), previa_anexo_id: textoLivre(64),
  },
  itens_pedido: {
    pedido_id: texto(64), variacao_id: textoLivre(64), descricao: texto(200), quantidade: numero(1, 100_000), preco_centavos: numero(),
    custo: objeto({
      filamento_mc: mc, energia_mc: mc, desgaste_mc: mc, falhas_mc: mc, trabalho_mc: mc, insumo_mc: mc, impressao_min: numero(), trabalho_min: numero(),
      materiais: lista({ material_id: texto(64), quantidade_mil: numero(), uso: usoOpcional }), faltando: v => Array.isArray(v) && v.every(cadeia(300)),
    }),
    personalizacao: vazioOu(objeto({
      cor_placa: cadeia(40), cor_relevo: cadeia(40), cor_suporte: cadeia(40), nome: cadeia(100), tipo_chave: umDe('', 'cpf', 'cnpj', 'celular', 'email', 'aleatoria'),
      chave_pix: cadeia(120), copia_cola: cadeia(1000), instagram: cadeia(60), observacao: cadeia(1000),
    })),
  },
  pagamentos: {
    pedido_id: texto(64), tipo: umDe('recebido', 'devolvido'), valor_centavos: numero(1),
    forma: umDe('pix', 'dinheiro', 'cartao', 'plataforma', 'outro'), data, observacao: textoLivre(200),
  },
  producoes: {
    pedido_id: textoLivre(64), item_id: textoLivre(64), variacao_id: textoLivre(64), descricao: texto(200), tipo: umDe('producao', 'perda', 'reimpressao'),
    quantidade: numero(1, 100_000), impressao_min: numero(), custo_mc: mc, motivo: textoLivre(200), data,
  },
  prontos: {
    variacao_id: texto(64), tipo: umDe('producao', 'venda', 'perda', 'ajuste', 'cancelamento'), quantidade: numero(-MAX), valor_centavos: inteiro(),
    pedido_id: textoLivre(64), item_id: textoLivre(64), producao_id: textoLivre(64), motivo: textoLivre(200), data,
  },
  movimentos: {
    material_id: texto(64), tipo: umDe('inicial', 'compra', 'uso', 'perda', 'ajuste'), quantidade_mil: numero(-MAX),
    valor_centavos: inteiro(), motivo: textoLivre(200), data, producao_id: textoLivre(64),
  },
  recorrencias: { descricao: texto(120), categoria: texto(40), valor_centavos: numero(1), so_caixa: logico, dia: numero(1, 31), inicio: data },
  despesas: {
    descricao: texto(120), categoria: texto(40), valor_centavos: numero(1), so_caixa: logico, data, paga_em: vazioOu(data),
    recorrencia_id: textoLivre(64), observacao: textoLivre(300),
  },
  metas: { faturamento_centavos: inteiro(), lucro_centavos: inteiro() },
  historico: {
    tabela: texto(40), registro_id: texto(64), grupo_id: texto(64), acao: umDe('criou', 'alterou', 'excluiu', 'restaurou'), rotulo: texto(200),
    mudancas: lista({ campo: texto(60), de: simples, para: simples }), em: mc,
  },
  anexos: {
    dono_id: texto(64), tipo: umDe('foto', 'arquivo', 'link'), nome: texto(160), url: vazioOu(urlSegura),
    caminho: textoLivre(64), tamanho: inteiro(), apagado: logico,
  },
}
export const TABELAS = Object.keys(COLUNAS) as NomeTabela[]

/** Valor de colunas que não existiam em versões anteriores do app. */
export const PADROES: Partial<Record<NomeTabela, Record<string, unknown>>> = {
  configuracoes: Object.fromEntries(Object.keys(COLUNAS.configuracoes).map(c => [c, null])),
  canais: { taxa_fixa_por_unidade: false },
  movimentos: { producao_id: null },
  anexos: { apagado: false },
}
