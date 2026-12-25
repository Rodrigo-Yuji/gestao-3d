import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate } from 'react-router-dom'
import { useDados } from '../dados/contexto'
import { hoje } from '../dados/estoque'
import type { Cliente, ItemPedido, Pagamento, Pedido, Producao, Pronto } from '../dados/tipos'
import { criarPedido, mudarEtapa, vivos } from '../dados/vendas'
import { dataBR, reais } from '../numeros'
import { atrasado, emAberto, ETAPAS, nomeEtapa, proximaEtapa, resumir, type Feito, type Resumo } from '../pedidos'
import { Campo, Janela, Segmentos, Selecao } from '../ui/pecas'

export const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').trim().toLowerCase()
export interface VendaAberta { pedido: Pedido; cliente?: Cliente; itens: ItemPedido[]; pagamentos: Pagamento[]; feito: Feito; resumo: Resumo }

function agrupar<T extends { pedido_id: string }>(l: T[]) {
  const m = new Map<string, T[]>()
  for (const x of l) m.set(x.pedido_id, [...(m.get(x.pedido_id) ?? []), x])
  return m
}

/** Todos os pedidos fora da lixeira, primeiro os de prazo mais próximo. */
export function useVendas(): VendaAberta[] | undefined {
  const { banco } = useDados()
  return useLiveQuery(async () => {
    const [pedidos, clientes, itens, pagamentos] = await Promise.all([banco.pedidos.toArray(), banco.clientes.toArray(), banco.itens_pedido.toArray(), banco.pagamentos.toArray()])
    const producoes = agrupar(vivos(await banco.producoes.toArray()).filter(x => x.pedido_id) as (Producao & { pedido_id: string })[]), prontos = agrupar(vivos(await banco.prontos.toArray()).filter(x => x.pedido_id) as (Pronto & { pedido_id: string })[])
    const nomes = new Map(clientes.map(c => [c.id, c])), is = agrupar(vivos(itens)), ps = agrupar<Pagamento>(vivos(pagamentos))
    return vivos(pedidos).map(pedido => {
      const deste = is.get(pedido.id) ?? [], pagos = ps.get(pedido.id) ?? [], feito = { producoes: producoes.get(pedido.id) ?? [], prontos: prontos.get(pedido.id) ?? [] }
      return { pedido, cliente: nomes.get(pedido.cliente_id ?? ''), itens: deste, pagamentos: pagos, feito, resumo: resumir(pedido, deste, pagos, feito) }
    }).sort((a, b) => (a.pedido.prazo ?? '9999').localeCompare(b.pedido.prazo ?? '9999') || b.pedido.numero - a.pedido.numero)
  }, [banco])
}

const situacaoPrazo = (p: Pedido) =>
  atrasado(p, hoje()) ? <span className="etiqueta alerta">Atrasado</span>
    : p.etapa === 'orcamento' && p.validade && p.validade < hoje() ? <span className="etiqueta alerta">Vencido</span> : null

export function ListaPedidos({ vendas }: { vendas: VendaAberta[] }) {
  return <ul className="lista">{vendas.map(({ pedido: p, cliente, resumo }) => <li key={p.id}><Link to={`/pedidos/${p.id}`} className="linha-pedido">
    <span className="cresce"><strong>{p.numero}. {cliente?.nome ?? 'Sem cliente'}</strong><small>{[p.prazo && `Prazo ${dataBR(p.prazo)}`, resumo.aReceber > 0 && `falta receber ${reais(resumo.aReceber)}`].filter(Boolean).join(', ')}</small></span>
    {situacaoPrazo(p)}<span className="etiqueta">{nomeEtapa(p.etapa)}</span><span className="numero">{reais(resumo.total)}</span>
  </Link></li>)}</ul>
}

type Filtro = 'abertos' | 'orcamentos' | 'encerrados' | 'todos'
export function Pedidos() {
  const { banco } = useDados()
  const vendas = useVendas()
  const [modo, setModo] = useState<'lista' | 'quadro'>(() => (localStorage.getItem('gestao3d.pedidos') === 'quadro' ? 'quadro' : 'lista'))
  const [filtro, setFiltro] = useState<Filtro>('abertos')
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState(false)
  const [erro, setErro] = useState('')
  if (!vendas) return null
  const achados = vendas.filter(v => semAcento([v.pedido.numero, v.cliente?.nome, ...v.itens.map(i => i.descricao)].join(' ')).includes(semAcento(busca)))
  const lista = achados.filter(({ pedido: p }) => filtro === 'todos' || (filtro === 'orcamentos' ? p.etapa === 'orcamento' : filtro === 'abertos' ? emAberto(p) : !emAberto(p)))
  return (
    <>
      <div className="titulo"><h1>Pedidos</h1><button className="principal" onClick={() => setNovo(true)}>Novo orçamento</button></div>
      {vendas.length === 0 ? <section className="cartao vazio"><p>Todo pedido começa como orçamento. Quando o cliente aceitar, ele vira pedido em um clique.</p></section> : <>
        <Segmentos rotulo="Modo de ver" valor={modo} mudar={m => { setModo(m); localStorage.setItem('gestao3d.pedidos', m) }} opcoes={[['lista', 'Lista'], ['quadro', 'Quadro']]} />
        <div className="grade">
          <Campo rotulo="Buscar" valor={busca} mudar={setBusca} placeholder="Cliente, produto ou número" />
          {modo === 'lista' && <Selecao rotulo="Mostrar" valor={filtro} mudar={f => setFiltro(f as Filtro)} opcoes={[['abertos', 'Em aberto'], ['orcamentos', 'Só orçamentos'], ['encerrados', 'Entregues e cancelados'], ['todos', 'Todos']]} />}
        </div>
        {modo === 'lista' ? (lista.length ? <section className="cartao lista-cartao"><ListaPedidos vendas={lista} /></section> : <p className="suave">Nenhum pedido encontrado.</p>) : <>
          {erro && <p role="alert" className="aviso ruim">{erro}</p>}
          <div className="quadro" tabIndex={0} role="region" aria-label="Quadro de pedidos">{ETAPAS.filter(([e]) => e !== 'entregue' && e !== 'cancelado').map(([e, nome]) => {
            const coluna = achados.filter(v => v.pedido.etapa === e), prox = proximaEtapa(e)
            return <section key={e} className="coluna"><h2>{nome} <small>{coluna.length}</small></h2>{coluna.map(({ pedido: p, cliente, resumo, itens }) => (
              <article key={p.id} className="cartao">
                <Link to={`/pedidos/${p.id}`}><strong>{p.numero}. {cliente?.nome ?? 'Sem cliente'}</strong></Link>
                <small>{itens.map(i => `${i.quantidade}x ${i.descricao}`).join(', ') || 'Sem itens'}</small>
                <small>{reais(resumo.total)}{p.prazo && `, prazo ${dataBR(p.prazo)}`}</small>
                {situacaoPrazo(p)}
                {prox && <button onClick={async () => { const m = await mudarEtapa(banco, p.id, prox); setErro(m && `Pedido ${p.numero}: ${m}`) }}>{e === 'orcamento' ? 'Cliente aceitou' : `Para ${nomeEtapa(prox)}`}</button>}
              </article>
            ))}</section>
          })}</div>
        </>}
      </>}
      {novo && <NovoPedido fechar={() => setNovo(false)} />}
    </>
  )
}

function NovoPedido({ fechar }: { fechar: () => void }) {
  const { banco } = useDados()
  const ir = useNavigate()
  const clientes = useLiveQuery(async () => vivos(await banco.clientes.toArray()).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [banco]) ?? []
  const [id, setId] = useState('')
  const [nome, setNome] = useState('')
  async function criar(e: FormEvent) {
    e.preventDefault()
    ir(`/pedidos/${await criarPedido(banco, id ? { id } : nome.trim() ? { nome: nome.trim() } : null)}`)
  }
  return (
    <Janela titulo="Novo orçamento" fechar={fechar}><form onSubmit={criar}>
      {clientes.length > 0 && <Selecao rotulo="Cliente" valor={id} mudar={setId} vazio="Cliente novo ou sem cliente" opcoes={clientes.map(c => [c.id, c.nome])} />}
      {!id && <Campo rotulo="Nome do cliente novo" maxLength={100} valor={nome} mudar={setNome} ajuda="Pode deixar vazio e escolher depois." />}
      <div className="linha-botoes"><button className="principal">Criar orçamento</button><button type="button" onClick={fechar}>Cancelar</button></div>
    </form></Janela>
  )
}
