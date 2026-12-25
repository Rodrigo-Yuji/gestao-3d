import { calcularCusto } from '../calculo'
import { copiarCusto, emAberto, impedimento, pecasFeitas, type Feito } from '../pedidos'
import { criar, mandarParaLixeira, salvar, type Banco, type DadosDe, gravar } from './banco'
import { lerCatalogo, nomeVariacao } from './catalogo'
import { hoje } from './estoque'
import type { Anexo, Canal, Cliente, Etapa, ItemPedido, Pedido } from './tipos'

export const vivos = <T extends { excluido_em: number | null }>(l: T[]) => l.filter(x => !x.excluido_em)
export const itensDe = async (b: Banco, pedido: string) =>
  vivos(await b.itens_pedido.where('pedido_id').equals(pedido).toArray()).sort((x, y) => x.descricao.localeCompare(y.descricao, 'pt-BR') || (x.id < y.id ? -1 : 1))
export const pagamentosDe = async (b: Banco, pedido: string) => vivos(await b.pagamentos.where('pedido_id').equals(pedido).toArray()).sort((x, y) => (x.data < y.data ? -1 : 1))

export const feitoDe = async (b: Banco, pedido: string): Promise<Feito> => ({
  producoes: vivos(await b.producoes.where('pedido_id').equals(pedido).toArray()), prontos: vivos(await b.prontos.where('pedido_id').equals(pedido).toArray()),
})

export const copiarCanal = (c: Canal | undefined) => ({
  canal_id: c?.id ?? null, canal_nome: c?.nome ?? null, taxa_bp: c?.taxa_bp ?? null, taxa_fixa_centavos: c?.taxa_fixa_centavos ?? null, taxa_fixa_por_unidade: c?.taxa_fixa_por_unidade ?? false,
})
/** Item novo ou personalização alterada: o que foi conferido antes não vale mais. */
export const REFAZER_CHECKLIST = { qr_lido: false, recebedor_conferido: false, previa_aprovada_em: null, previa_anexo_id: null }

export const clienteNovo = (nome: string): DadosDe<'clientes'> =>
  ({ nome, contato: null, whatsapp: null, instagram: null, email: null, documento: null, endereco: null, observacoes: null, anonimizado: false })

export async function criarPedido(b: Banco, cliente: { id: string } | { nome: string } | null) {
  return gravar(b, async () => {
    const cliente_id = !cliente ? null : 'id' in cliente ? cliente.id : await criar(b, 'clientes', clienteNovo(cliente.nome))
    const numero = (await b.pedidos.toArray()).reduce((m, p) => Math.max(m, p.numero), 0) + 1
    const canais = vivos(await b.canais.toArray()).filter(c => c.ativo)
    const validade = new Date()
    validade.setDate(validade.getDate() + 7)
    return criar(b, 'pedidos', {
      numero, cliente_id, etapa: 'orcamento', ...copiarCanal(canais.length === 1 ? canais[0] : undefined),
      imposto_bp: (await b.configuracoes.get('padrao'))?.imposto_bp ?? null,
      desconto_centavos: 0, desconto_bp: null, frete_centavos: 0, frete_custo_centavos: 0,
      data: hoje(), validade: validade.toLocaleDateString('sv-SE'), prazo: null, aceito_em: null, entregue_em: null,
      observacoes: null, motivo_cancelamento: null, ...REFAZER_CHECKLIST,
    })
  })
}

export async function adicionarProduto(b: Banco, pedido_id: string, variacao_id: string, quantidade: number, preco_centavos: number) {
  const c = await lerCatalogo(b), v = c.variacoes.get(variacao_id)
  if (!v) throw new Error('Produto não encontrado.')
  return criar(b, 'itens_pedido', { pedido_id, variacao_id, descricao: nomeVariacao(v, c), quantidade, preco_centavos, custo: copiarCusto(calcularCusto(v, c)), personalizacao: null })
}

/** Traz custos, taxas e imposto de hoje. Os preços combinados não mudam. */
export async function atualizarCustos(b: Banco, p: Pedido) {
  const c = await lerCatalogo(b)
  const canal = p.canal_id ? await b.canais.get(p.canal_id) : undefined
  await gravar(b, async () => {
    await salvar(b, 'pedidos', p.id, { ...(canal ? copiarCanal(canal) : {}), imposto_bp: c.config?.imposto_bp ?? null })
    for (const i of await itensDe(b, p.id)) {
      const v = i.variacao_id ? c.variacoes.get(i.variacao_id) : undefined
      if (v) await salvar(b, 'itens_pedido', i.id, { custo: copiarCusto(calcularCusto(v, c)) })
    }
  })
}

export async function temPrevia(b: Banco, p: Pedido) {
  const a = p.previa_anexo_id ? await b.anexos.get(p.previa_anexo_id) : undefined
  return !!a && !a.excluido_em
}

/** Muda a etapa ou devolve o motivo de não poder. */
export async function mudarEtapa(b: Banco, id: string, nova: Etapa, motivo = '', guardar = false): Promise<string> {
  return gravar(b, async () => {
    const p = await b.pedidos.get(id)
    if (!p || p.excluido_em) return 'Pedido não encontrado.'
    const erro = nova === 'cancelado' && !motivo.trim() ? 'Informe o motivo do cancelamento.' : impedimento(p, await itensDe(b, id), await temPrevia(b, p), nova)
    if (erro) return erro
    if (nova === 'cancelado' && p.etapa !== 'cancelado') {
      // O que veio dos prontos volta. O que foi impresso só volta se você quiser guardar.
      const feito = await feitoDe(b, id)
      for (const i of await itensDe(b, id)) {
        const dosProntos = -feito.prontos.filter(x => x.item_id === i.id && x.tipo === 'venda').reduce((t, x) => t + x.quantidade, 0)
        const volta = guardar ? pecasFeitas(i.id, feito) : dosProntos
        if (i.variacao_id && volta > 0) await criar(b, 'prontos', { variacao_id: i.variacao_id, tipo: 'cancelamento', quantidade: volta, valor_centavos: null, pedido_id: id, item_id: i.id, producao_id: null, motivo: null, data: hoje() })
      }
    }
    if (p.etapa === 'cancelado' && nova !== 'cancelado')
      for (const x of vivos(await b.prontos.where('pedido_id').equals(id).toArray())) if (x.tipo === 'cancelamento') await mandarParaLixeira(b, 'prontos', x.id)
    await salvar(b, 'pedidos', id, {
      etapa: nova,
      // A venda passa a contar quando o cliente aceita. Cancelado guarda a data, mas não conta.
      aceito_em: nova === 'orcamento' ? null : nova === 'cancelado' ? p.aceito_em : (p.aceito_em ?? hoje()),
      entregue_em: nova === 'entregue' ? (p.entregue_em ?? hoje()) : null,
      motivo_cancelamento: nova === 'cancelado' ? motivo.trim() : null,
    })
    return ''
  })
}

export async function salvarItem(b: Banco, i: ItemPedido, dados: Partial<DadosDe<'itens_pedido'>>) {
  await gravar(b, async () => {
    await salvar(b, 'itens_pedido', i.id, dados)
    if ('personalizacao' in dados && JSON.stringify(dados.personalizacao) !== JSON.stringify(i.personalizacao)) await salvar(b, 'pedidos', i.pedido_id, REFAZER_CHECKLIST)
  })
}

export async function exportarCliente(b: Banco, c: Cliente) {
  const limpar = ({ pendente: _, ...l }: object & { pendente?: unknown }) => l
  const pedidos = await b.pedidos.where('cliente_id').equals(c.id).toArray()
  return {
    exportado_em: new Date().toISOString(), cliente: limpar(c),
    pedidos: await Promise.all(pedidos.map(async p => {
      const itens = await b.itens_pedido.where('pedido_id').equals(p.id).toArray()
      const anexos = await b.anexos.where('dono_id').anyOf([p.id, ...itens.map(i => i.id)]).toArray()
      // Custos e taxas são do negócio, não do cliente.
      return {
        numero: p.numero, data: p.data, etapa: p.etapa, prazo: p.prazo, entregue_em: p.entregue_em, observacoes: p.observacoes,
        itens: itens.map(i => ({ descricao: i.descricao, quantidade: i.quantidade, preco_centavos: i.preco_centavos, personalizacao: i.personalizacao })),
        pagamentos: (await pagamentosDe(b, p.id)).map(x => ({ tipo: x.tipo, valor_centavos: x.valor_centavos, forma: x.forma, data: x.data, observacao: x.observacao })),
        arquivos: anexos.map(a => a.nome),
      }
    })),
  }
}

/** Apaga o conteúdo de vez, aqui e no servidor, se nenhum outro anexo usa o mesmo arquivo. */
export async function apagarAnexo(b: Banco, a: Anexo) {
  await gravar(b, async () => {
    await salvar(b, 'anexos', a.id, { nome: 'Removido', apagado: true, ...(a.tipo === 'link' ? { url: 'https://removido.invalid' } : {}) }, a.excluido_em ?? Date.now())
    if (!a.caminho || (await b.anexos.toArray()).some(x => x.id !== a.id && !x.apagado && x.caminho === a.caminho)) return
    await b.arquivos.delete(a.caminho)
    await b.apagar.put({ caminho: a.caminho })
  })
}

/** LGPD: apaga os dados pessoais de vez e mantém os valores dos pedidos. */
export async function apagarDadosPessoais(b: Banco, id: string): Promise<string> {
  return gravar(b, async () => {
    const pedidos = await b.pedidos.where('cliente_id').equals(id).toArray()
    const abertos = vivos(pedidos).filter(emAberto)
    if (abertos.length) return `Entregue ou cancele antes: ${abertos.map(p => `nº ${p.numero}`).join(', ')}.`
    await salvar(b, 'clientes', id, { ...clienteNovo('Cliente removido'), anonimizado: true }, Date.now())
    for (const p of pedidos) {
      await salvar(b, 'pedidos', p.id, { observacoes: null, motivo_cancelamento: p.motivo_cancelamento && 'Removido', previa_anexo_id: null }, p.excluido_em)
      const itens = await b.itens_pedido.where('pedido_id').equals(p.id).toArray()
      for (const i of itens) await salvar(b, 'itens_pedido', i.id, { personalizacao: null, ...(i.variacao_id ? {} : { descricao: 'Item avulso' }) }, i.excluido_em)
      for (const x of await b.pagamentos.where('pedido_id').equals(p.id).toArray()) await salvar(b, 'pagamentos', x.id, { observacao: null }, x.excluido_em)
      for (const x of await b.producoes.where('pedido_id').equals(p.id).toArray()) await salvar(b, 'producoes', x.id, { motivo: x.motivo && 'Removido', ...(x.variacao_id ? {} : { descricao: 'Item avulso' }) }, x.excluido_em)
      for (const x of (await b.producoes.where('pedido_id').equals(p.id).toArray()).filter(y => !y.variacao_id))
        for (const m of await b.movimentos.where('producao_id').equals(x.id).toArray()) await salvar(b, 'movimentos', m.id, { motivo: null }, m.excluido_em)
      for (const a of await b.anexos.where('dono_id').anyOf([p.id, ...itens.map(i => i.id)]).toArray()) await apagarAnexo(b, a)
    }
    return ''
  })
}
