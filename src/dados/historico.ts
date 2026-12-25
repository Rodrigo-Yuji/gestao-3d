import { dataBR, mostrarDecimal, porcento, reais } from '../numeros'
import { nomeEtapa } from '../pedidos'
import type { Banco } from './banco'
import type { Etapa, Historico, Linha, Mudanca, NomeTabela } from './tipos'

type Valor = Mudanca['de']
type Mostrar = (v: Valor) => string
const dinheiro: Mostrar = v => reais(Number(v)), pct: Mostrar = v => porcento(Number(v) / 10_000), simNao: Mostrar = v => (v ? 'sim' : 'não')
const dia: Mostrar = v => dataBR(String(v)), simples: Mostrar = String
const FORMAS: Record<string, string> = { pix: 'Pix', dinheiro: 'dinheiro', cartao: 'cartão', plataforma: 'plataforma', outro: 'outro', recebido: 'recebido', devolvido: 'devolvido' }

/** Campos acompanhados. Sem formato = guarda só que mudou, nunca o conteúdo (dado pessoal ou texto livre). */
export const CAMPOS: Partial<Record<NomeTabela, Record<string, [string, Mostrar?]>>> = {
  pedidos: {
    etapa: ['Etapa', v => nomeEtapa(v as Etapa)], cliente_id: ['Cliente'], canal_nome: ['Canal', simples], taxa_bp: ['Taxa do canal', pct], taxa_fixa_centavos: ['Taxa fixa do canal', dinheiro], imposto_bp: ['Imposto', pct],
    desconto_centavos: ['Desconto', dinheiro], desconto_bp: ['Desconto em %', pct], frete_centavos: ['Frete cobrado', dinheiro], frete_custo_centavos: ['Frete pago', dinheiro],
    validade: ['Validade', dia], prazo: ['Prazo', dia], aceito_em: ['Aceito em', dia], entregue_em: ['Entregue em', dia], observacoes: ['Observações'], motivo_cancelamento: ['Motivo do cancelamento'],
    qr_lido: ['QR Code lido', simNao], recebedor_conferido: ['Recebedor conferido', simNao], previa_aprovada_em: ['Prévia aprovada em', dia], previa_anexo_id: ['Arquivo da prévia'],
  },
  itens_pedido: { descricao: ['Descrição'], quantidade: ['Quantidade', simples], preco_centavos: ['Preço', dinheiro], custo: ['Custo copiado'], personalizacao: ['Personalização'] },
  pagamentos: { tipo: ['Tipo', v => FORMAS[String(v)]], valor_centavos: ['Valor', dinheiro], forma: ['Forma', v => FORMAS[String(v)]], data: ['Data', dia], observacao: ['Observação'] },
  variacoes: { preco_centavos: ['Preço de venda', dinheiro] },
  materiais: { preco_centavos: ['Preço da embalagem', dinheiro], embalagem_mil: ['Tamanho da embalagem', v => mostrarDecimal(Number(v), 3, 0)] },
  canais: { taxa_bp: ['Taxa', pct], taxa_fixa_centavos: ['Taxa fixa', dinheiro], taxa_fixa_por_unidade: ['Taxa fixa por unidade', simNao] },
  configuracoes: {
    kwh_centesimos_centavo: ['Preço do kWh', v => `R$ ${mostrarDecimal(Number(v), 4)}`], consumo_watts: ['Consumo médio', v => `${v} W`], desgaste_hora_centavos: ['Desgaste por hora', dinheiro],
    hora_trabalho_centavos: ['Valor da sua hora', dinheiro], falhas_bp: ['Falhas', pct], imposto_bp: ['Impostos', pct], margem_bp: ['Margem desejada', pct],
  },
}
const DO_PEDIDO = ['pedidos', 'itens_pedido', 'pagamentos']

export function descrever(h: Pick<Historico, 'tabela'>, m: Mudanca): string {
  const c = CAMPOS[h.tabela as NomeTabela]?.[m.campo]
  if (!c?.[1]) return `${c?.[0] ?? m.campo}: alterado`
  const ver = (v: Valor) => (v == null ? 'vazio' : c[1]!(v))
  return m.de == null ? `${c[0]}: ${ver(m.para)}` : `${c[0]}: de ${ver(m.de)} para ${ver(m.para)}`
}

async function rotular(b: Banco, tabela: NomeTabela, l: Record<string, unknown>): Promise<string> {
  if (tabela === 'pedidos') return `Pedido ${l.numero}`
  if (tabela === 'itens_pedido' || tabela === 'pagamentos') {
    const p = await b.pedidos.get(l.pedido_id as string)
    // Item avulso pode ter o nome do cliente na descrição.
    const oque = tabela === 'pagamentos' ? 'pagamento' : l.variacao_id ? String(l.descricao) : 'item avulso'
    return `Pedido ${p?.numero ?? '?'}, ${oque}`.slice(0, 200)
  }
  if (tabela === 'variacoes') return `${(await b.produtos.get(l.produto_id as string))?.nome ?? 'Produto'} (${l.nome})`.slice(0, 200)
  if (tabela === 'materiais') return ([l.nome, l.material, l.cor, l.marca].filter(Boolean).join(' ') || 'Material').slice(0, 200)
  return tabela === 'canais' ? `Canal ${l.nome}` : 'Custos'
}

const linhaNova = (d: Omit<Historico, keyof Linha>): Historico => ({ ...d, id: crypto.randomUUID(), alterado_em: d.em, excluido_em: null, pendente: 1 })

/** Chamado por salvar, na mesma transação: ou grava a alteração com o histórico, ou nenhum dos dois. */
export async function registrar(b: Banco, tabela: NomeTabela, antes: Linha | undefined, depois: Linha) {
  const campos = CAMPOS[tabela]
  if (!campos) return
  const a = (antes ?? {}) as unknown as Record<string, unknown>, d = depois as unknown as Record<string, unknown>
  const acao = !antes ? 'criou' : !antes.excluido_em && depois.excluido_em ? 'excluiu' : antes.excluido_em && !depois.excluido_em ? 'restaurou' : 'alterou'
  const mudancas: Mudanca[] = []
  for (const [campo, [, mostrar]] of Object.entries(campos)) {
    const de = a[campo] ?? null, para = d[campo] ?? null
    if (JSON.stringify(de) !== JSON.stringify(para)) mudancas.push(mostrar ? { campo, de: de as Valor, para: para as Valor } : { campo, de: null, para: null })
  }
  // Cadastro novo só interessa quando faz parte de um pedido.
  if (acao === 'criou' ? !DO_PEDIDO.includes(tabela) : acao === 'alterou' && !mudancas.length) return
  await b.historico.add(linhaNova({
    tabela, registro_id: depois.id, grupo_id: tabela === 'itens_pedido' || tabela === 'pagamentos' ? String(d.pedido_id) : depois.id,
    acao, rotulo: await rotular(b, tabela, d), em: depois.alterado_em,
    // Pedido e item nascem com muitos valores; o que importa é o que mudou depois.
    mudancas: acao === 'criou' && tabela === 'pedidos' ? [] : acao === 'criou' ? mudancas.filter(m => ['quantidade', 'preco_centavos', 'valor_centavos'].includes(m.campo)) : mudancas,
  }))
}

export const registrarBackup = (b: Banco, rotulo: string) =>
  b.historico.add(linhaNova({ tabela: 'backup', registro_id: 'backup', grupo_id: 'backup', acao: 'restaurou', rotulo, mudancas: [], em: Date.now() }))
