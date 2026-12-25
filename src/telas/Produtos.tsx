import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { HistoricoDe } from './Historico'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { calcularCusto } from '../calculo'
import { criar, mandarParaLixeira, salvar, gravar } from '../dados/banco'
import { duplicarProduto, kitsQueUsam, nomeVariacao, useCatalogo, type CatalogoCompleto } from '../dados/catalogo'
import { useDados } from '../dados/contexto'
import type { Produto, Variacao } from '../dados/tipos'
import { lerDecimal, mostrarDecimal, reais } from '../numeros'
import { Anexos, Foto } from '../ui/anexos'
import { abrirFicha, ContaCusto, EditorFicha, lerFicha } from '../ui/ficha'
import { Campo, Janela, Selecao, Voltar } from '../ui/pecas'

const SITUACOES: [Produto['situacao'], string][] = [['rascunho', 'Rascunho'], ['ativo', 'Ativo'], ['inativo', 'Inativo']]
const FICHA_VAZIA = { impressao_min: 0, trabalho_min: 0, itens: [], componentes: [], preco_centavos: null, ativa: true }
const variacoesDe = (id: string, c: CatalogoCompleto) => [...c.variacoes.values()].filter(v => v.produto_id === id && !v.excluido_em).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

export function Produtos() {
  const { banco } = useDados()
  const ir = useNavigate()
  const c = useCatalogo()
  const fotos = useLiveQuery(async () => new Map((await banco.anexos.toArray()).filter(a => a.tipo === 'foto' && !a.excluido_em && a.caminho).map(a => [a.dono_id, a.caminho!])), [banco])
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState<string | null>(null)
  if (!c || !fotos) return null
  const todos = [...c.produtos.values()].filter(p => !p.excluido_em)
  const limpo = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const lista = todos.filter(p => limpo(`${p.nome} ${p.categoria ?? ''}`).includes(limpo(busca.trim()))).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

  async function criarProduto(e: FormEvent) {
    e.preventDefault()
    if (!novo?.trim()) return
    const nome = novo.trim()
    const id = await gravar(banco, async () => {
      const p = await criar(banco, 'produtos', { nome, categoria: null, descricao: null, situacao: 'rascunho' })
      await criar(banco, 'variacoes', { ...FICHA_VAZIA, produto_id: p, nome: 'Básica' })
      return p
    })
    ir(`/produtos/${id}`)
  }

  return (
    <>
      <div className="titulo"><h1>Produtos</h1><button className="principal" onClick={() => setNovo('')}>Novo produto</button></div>
      {todos.length === 0 ? <section className="cartao vazio"><p>Cadastre o que você vende. Cada produto pode ter variações, como básica, com nome, com logo e kit.</p></section> : <>
        {todos.length > 5 && <Campo rotulo="Buscar" valor={busca} mudar={setBusca} />}
        <ul className="lista cartao">{lista.map(p => {
          const vs = variacoesDe(p.id, c)
          const precos = vs.flatMap(v => v.preco_centavos ?? [])
          const [min, max] = [Math.min(...precos), Math.max(...precos)]
          return <li key={p.id}><Link to={`/produtos/${p.id}`}>
            {fotos.has(p.id) ? <Foto key={fotos.get(p.id)} caminho={fotos.get(p.id)!} alt="" className="miniatura" /> : <span className="miniatura sem-foto" aria-hidden="true" />}
            <span className="cresce"><strong>{p.nome}</strong><small>{[p.categoria, `${vs.length} ${vs.length === 1 ? 'variação' : 'variações'}`].filter(Boolean).join(', ')}</small></span>
            {p.situacao !== 'ativo' && <span className="etiqueta">{SITUACOES.find(s => s[0] === p.situacao)![1]}</span>}
            <span className="numero">{precos.length ? (min === max ? reais(min) : `${reais(min)} a ${reais(max)}`) : 'Sem preço'}</span>
          </Link></li>
        })}</ul>
        {lista.length === 0 && <p className="suave">Nenhum produto encontrado.</p>}
      </>}
      {novo !== null && <Janela titulo="Novo produto" fechar={() => setNovo(null)}><form onSubmit={criarProduto}>
        <Campo rotulo="Nome" required maxLength={100} valor={novo} mudar={setNovo} placeholder="Placa Pix" />
        <div className="linha-botoes"><button className="principal">Criar produto</button><button type="button" onClick={() => setNovo(null)}>Cancelar</button></div>
      </form></Janela>}
    </>
  )
}

export function ProdutoAberto() {
  const { id = '' } = useParams()
  const { banco } = useDados()
  const ir = useNavigate()
  const c = useCatalogo()
  const [nova, setNova] = useState<string | null>(null)
  if (!c) return null
  const p = c.produtos.get(id)
  if (!p || p.excluido_em) return <><Voltar para="/produtos">Produtos</Voltar><p>Este produto não existe ou está na lixeira.</p></>
  const vs = variacoesDe(id, c)
  const kits = kitsQueUsam(vs.map(v => v.id), c).filter(v => v.produto_id !== id)
  return (
    <>
      <Voltar para="/produtos">Produtos</Voltar>
      <div className="titulo"><h1>{p.nome}</h1><button onClick={async () => ir(`/produtos/${await duplicarProduto(banco, id)}`)}>Duplicar</button></div>
      <DadosProduto key={id} produto={p} />
      <section className="cartao">
        <h2>Variações</h2>
        <ul className="lista">{vs.map(v => {
          const custo = calcularCusto(v, c)
          return <li key={v.id}><Link to={`/variacoes/${v.id}`}>
            <span className="cresce"><strong>{v.nome}</strong><small>Custo {reais(custo.total)}{custo.faltando.length > 0 && ' (incompleto)'}</small></span>
            {!v.ativa && <span className="etiqueta">Inativa</span>}
            <span className="numero">{v.preco_centavos == null ? 'Sem preço' : reais(v.preco_centavos)}</span><span aria-hidden="true">›</span>
          </Link></li>
        })}</ul>
        <button onClick={() => setNova('')}>Nova variação</button>
      </section>
      <Anexos key={`a${id}`} dono={id} />
      {kits.length ? <p className="suave">Faz parte de {kits.map(v => nomeVariacao(v, c)).join(', ')}, por isso não pode ir para a lixeira.</p>
        : <button className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'produtos', id); ir('/produtos') }}>Mover para a lixeira</button>}
      {nova !== null && <Janela titulo="Nova variação" fechar={() => setNova(null)}><form onSubmit={async e => {
        e.preventDefault()
        if (nova.trim()) ir(`/variacoes/${await criar(banco, 'variacoes', { ...FICHA_VAZIA, produto_id: id, nome: nova.trim() })}`)
      }}>
        <Campo rotulo="Nome" required maxLength={80} valor={nova} mudar={setNova} placeholder="Com logo" />
        <div className="linha-botoes"><button className="principal">Criar variação</button><button type="button" onClick={() => setNova(null)}>Cancelar</button></div>
      </form></Janela>}
    </>
  )
}

function DadosProduto({ produto: p }: { produto: Produto }) {
  const { banco } = useDados()
  const [t, setT] = useState({ nome: p.nome, categoria: p.categoria ?? '', descricao: p.descricao ?? '', situacao: p.situacao })
  const [aviso, setAviso] = useState('')
  const mudar = (d: Partial<typeof t>) => { setT(a => ({ ...a, ...d })); setAviso('Há alterações não salvas.') }
  return (
    <form className="cartao" onSubmit={async e => {
      e.preventDefault()
      if (!t.nome.trim()) return setAviso('Dê um nome ao produto.')
      await salvar(banco, 'produtos', p.id, { nome: t.nome.trim(), categoria: t.categoria.trim() || null, descricao: t.descricao.trim() || null, situacao: t.situacao })
      setAviso('Dados salvos.')
    }}>
      <div className="grade">
        <Campo rotulo="Nome" maxLength={100} valor={t.nome} mudar={nome => mudar({ nome })} />
        <Campo rotulo="Categoria" maxLength={60} valor={t.categoria} mudar={categoria => mudar({ categoria })} />
        <Selecao rotulo="Situação" valor={t.situacao} mudar={s => mudar({ situacao: s as Produto['situacao'] })} opcoes={SITUACOES} />
      </div>
      <div className="campo"><label htmlFor="descricao">Descrição</label><textarea id="descricao" className="entrada" rows={3} maxLength={2000} value={t.descricao} onChange={e => mudar({ descricao: e.target.value })} /></div>
      <div className="barra-salvar"><button className="principal">Salvar dados</button><span role="status">{aviso}</span></div>
    </form>
  )
}

export function VariacaoAberta() {
  const { id = '' } = useParams()
  const c = useCatalogo()
  if (!c) return null
  const v = c.variacoes.get(id)
  if (!v || v.excluido_em) return <><Voltar para="/produtos">Produtos</Voltar><p>Esta variação não existe ou está na lixeira.</p></>
  return <EditarVariacao key={id} variacao={v} catalogo={c} />
}

function EditarVariacao({ variacao: v, catalogo: c }: { variacao: Variacao; catalogo: CatalogoCompleto }) {
  const { banco } = useDados()
  const ir = useNavigate()
  const [nome, setNome] = useState(v.nome)
  const [preco, setPreco] = useState(mostrarDecimal(v.preco_centavos, 2))
  const [ativa, setAtiva] = useState(v.ativa)
  const [r, setR] = useState(() => abrirFicha(v))
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null)
  const produto = c.produtos.get(v.produto_id)
  const lida = lerFicha(r)
  const kits = kitsQueUsam([v.id], c)
  const unica = variacoesDe(v.produto_id, c).length === 1
  const mexeu = <T,>(f: (x: T) => void) => (x: T) => { f(x); setAviso({ erro: false, texto: 'Há alterações não salvas.' }) }

  async function guardar() {
    const preco_centavos = lerDecimal(preco, 2)
    const erro = !nome.trim() ? 'Dê um nome à variação.' : preco_centavos === undefined ? 'Digite o preço como 49,90.' : 'erro' in lida ? lida.erro : ''
    if (erro || 'erro' in lida) { setAviso({ erro: true, texto: erro }); return false }
    await salvar(banco, 'variacoes', v.id, { nome: nome.trim(), preco_centavos, ativa, ...lida.ficha })
    setAviso({ erro: false, texto: 'Variação salva.' })
    return true
  }

  return (
    <form noValidate onSubmit={e => { e.preventDefault(); void guardar() }}>
      <Voltar para={`/produtos/${v.produto_id}`}>{produto?.nome ?? 'Produto'}</Voltar>
      <h1>{v.nome}</h1>
      <section className="cartao">
        <div className="grade">
          <Campo rotulo="Nome da variação" maxLength={80} valor={nome} mudar={mexeu(setNome)} />
          <Campo rotulo="Preço de venda" antes="R$" numerico valor={preco} mudar={mexeu(setPreco)} ajuda="Use a calculadora para descobrir." />
        </div>
        <label className="caixa"><input type="checkbox" checked={ativa} onChange={e => mexeu(setAtiva)(e.target.checked)} /> Variação ativa</label>
      </section>
      <EditorFicha valor={r} mudar={mexeu(setR)} catalogo={c} propria={v.id} />
      <section className="cartao">
        <h2>Custo de uma unidade</h2>
        {'erro' in lida ? <p className="suave">{lida.erro}</p> : <ContaCusto custo={calcularCusto(lida.ficha, c)} catalogo={c} />}
      </section>
      <div className="barra-salvar">
        <button className="principal">Salvar variação</button>
        <button type="button" onClick={async () => { if (await guardar()) ir(`/calculadora?v=${v.id}`) }}>Salvar e calcular preço</button>
        <span role="status" className={aviso?.erro ? 'texto-erro' : ''}>{aviso?.texto}</span>
      </div>
      <HistoricoDe id={v.id} />
      {kits.length ? <p className="suave">Faz parte de {kits.map(k => nomeVariacao(k, c)).join(', ')}.</p>
        : !unica && <button type="button" className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'variacoes', v.id); ir(`/produtos/${v.produto_id}`) }}>Mover para a lixeira</button>}
    </form>
  )
}
