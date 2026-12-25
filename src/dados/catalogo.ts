import { useLiveQuery } from 'dexie-react-hooks'
import type { Catalogo } from '../calculo'
import type { Banco } from './banco'
import { criar } from './banco'
import { useDados } from './contexto'
import type { Produto, Variacao } from './tipos'

const mapa = <T extends { id: string }>(l: T[]) => new Map(l.map(x => [x.id, x]))
export type CatalogoCompleto = Catalogo & { produtos: Map<string, Produto> }

export async function lerCatalogo(banco: Banco): Promise<CatalogoCompleto> {
  const [config, materiais, variacoes, produtos] = await Promise.all([
    banco.configuracoes.get('padrao'), banco.materiais.toArray(), banco.variacoes.toArray(), banco.produtos.toArray(),
  ])
  return { config, materiais: mapa(materiais), variacoes: mapa(variacoes), produtos: mapa(produtos) }
}

export function useCatalogo() {
  const { banco } = useDados()
  return useLiveQuery(() => lerCatalogo(banco), [banco])
}

export const nomeVariacao = (v: Variacao, c: CatalogoCompleto) => `${c.produtos.get(v.produto_id)?.nome ?? 'Produto'} (${v.nome})`

export const variacoesVivas = (c: CatalogoCompleto) =>
  [...c.variacoes.values()].filter(v => !v.excluido_em && !c.produtos.get(v.produto_id)?.excluido_em)

/** Onde um material ou variação é usado. Quem está em uso não pode ir para a lixeira. */
export const usosDoMaterial = (id: string, c: CatalogoCompleto) => variacoesVivas(c).filter(v => v.itens.some(i => i.material_id === id))
export const kitsQueUsam = (ids: string[], c: CatalogoCompleto) =>
  variacoesVivas(c).filter(v => !ids.includes(v.id) && v.componentes.some(k => ids.includes(k.variacao_id)))

export async function duplicarProduto(banco: Banco, id: string) {
  return banco.transaction('rw', banco.produtos, banco.variacoes, banco.anexos, async () => {
    const p = await banco.produtos.get(id)
    if (!p) throw new Error('Produto não encontrado.')
    const novo = await criar(banco, 'produtos', { nome: `${p.nome.slice(0, 92)} (cópia)`, categoria: p.categoria, descricao: p.descricao, situacao: 'rascunho' })
    const originais = (await banco.variacoes.where('produto_id').equals(id).toArray()).filter(v => !v.excluido_em)
    const ids = new Map<string, string>()
    for (const v of originais)
      ids.set(v.id, await criar(banco, 'variacoes', {
        produto_id: novo, nome: v.nome, impressao_min: v.impressao_min, trabalho_min: v.trabalho_min,
        itens: v.itens, componentes: v.componentes, preco_centavos: v.preco_centavos, ativa: v.ativa,
      }))
    // Kit formado por variações do próprio produto passa a usar as cópias.
    for (const v of originais)
      if (v.componentes.some(c => ids.has(c.variacao_id)))
        await banco.variacoes.update(ids.get(v.id)!, { componentes: v.componentes.map(c => ({ ...c, variacao_id: ids.get(c.variacao_id) ?? c.variacao_id })) })
    for (const a of await banco.anexos.where('dono_id').equals(id).toArray())
      if (!a.excluido_em) await criar(banco, 'anexos', { dono_id: novo, tipo: a.tipo, nome: a.nome, url: a.url, caminho: a.caminho, tamanho: a.tamanho, apagado: false })
    return novo
  })
}

