import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { criar, mandarParaLixeira, salvar, gravar } from '../dados/banco'
import { useCatalogo, nomeVariacao, usosDoMaterial } from '../dados/catalogo'
import { useDados } from '../dados/contexto'
import { ajustar, comprar, custoMaterial, estoqueBaixo, hoje, nomeMaterial, retirar, somarSaldos } from '../dados/estoque'
import type { Material, TipoMovimento } from '../dados/tipos'
import { dataValida, lerDecimal, mostrarDecimal, quantia, reais } from '../numeros'
import { Campo, Janela, Segmentos, Voltar } from '../ui/pecas'

type Tipo = Material['tipo']

function custoPorUnidade(m: Material) {
  const c = custoMaterial(m, 1000)
  if (c == null) return 'Preço não preenchido'
  return `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })} por ${m.unidade}`
}

export function Estoque() {
  const { banco } = useDados()
  const ir = useNavigate()
  const [tipo, setTipo] = useState<Tipo>('filamento')
  const [novo, setNovo] = useState(false)
  const dados = useLiveQuery(async () => ({ materiais: await banco.materiais.toArray(), saldos: somarSaldos(await banco.movimentos.toArray()) }), [banco])
  if (!dados) return null
  const lista = dados.materiais.filter(m => !m.excluido_em && m.tipo === tipo)
    .sort((a, b) => Number(b.ativo) - Number(a.ativo) || nomeMaterial(a).localeCompare(nomeMaterial(b), 'pt-BR'))
  const nome = tipo === 'filamento' ? 'filamento' : 'insumo'
  return (
    <>
      <div className="titulo"><h1>Estoque</h1><button className="principal" onClick={() => setNovo(true)}>Novo {nome}</button></div>
      <Segmentos rotulo="Tipo de material" valor={tipo} mudar={setTipo} opcoes={[['filamento', 'Filamentos'], ['insumo', 'Insumos']]} />
      {lista.length === 0 ? <section className="cartao vazio"><p>{tipo === 'filamento' ? 'Cadastre cada cor e marca com o preço e o peso do rolo.' : 'Cadastre embalagem, cartão, fita e etiqueta com o custo de cada pacote.'}</p></section> : (
        <ul className="lista cartao">{lista.map(m => {
          const saldo = dados.saldos.get(m.id) ?? 0
          return (
            <li key={m.id}><Link to={`/estoque/${m.id}`}>
              <span className="cresce"><strong>{nomeMaterial(m)}</strong><small>{custoPorUnidade(m)}</small></span>
              {!m.ativo && <span className="etiqueta">Inativo</span>}
              {estoqueBaixo(m, saldo) && <span className="etiqueta alerta">Baixo</span>}
              <span className="numero">{quantia(saldo, m.unidade)}</span>
              <span aria-hidden="true">›</span>
            </Link></li>
          )
        })}</ul>
      )}
      {novo && <EditarMaterial tipo={tipo} material={null} fechar={id => { setNovo(false); if (id) ir(`/estoque/${id}`) }} />}
    </>
  )
}

function EditarMaterial({ tipo, material: m, fechar }: { tipo: Tipo; material: Material | null; fechar: (id?: string) => void }) {
  const { banco } = useDados()
  const [t, setT] = useState({
    nome: m?.nome ?? '', marca: m?.marca ?? '', material: m?.material ?? '', cor: m?.cor ?? '', unidade: m?.unidade ?? (tipo === 'filamento' ? 'g' : 'un'),
    preco: mostrarDecimal(m?.preco_centavos, 2), embalagem: mostrarDecimal(m?.embalagem_mil, 3, 0), minimo: mostrarDecimal(m?.minimo_mil, 3, 0), inicial: '',
  })
  const [ativo, setAtivo] = useState(m?.ativo ?? true)
  const [erros, setErros] = useState<Partial<Record<keyof typeof t, string>>>({})
  const campo = (k: keyof typeof t) => ({ valor: t[k], mudar: (v: string) => setT(a => ({ ...a, [k]: v })), erro: erros[k] })
  const filamento = tipo === 'filamento'
  const un = filamento ? 'g' : t.unidade || 'un'

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const preco = lerDecimal(t.preco, 2), embalagem = lerDecimal(t.embalagem, 3), minimo = lerDecimal(t.minimo, 3), inicial = lerDecimal(t.inicial, 3)
    const n: typeof erros = {}
    if (filamento) {
      if (!t.material.trim()) n.material = 'Informe o tipo, como PLA.'
      if (!t.cor.trim()) n.cor = 'Informe a cor.'
    } else {
      if (!t.nome.trim()) n.nome = 'Dê um nome ao insumo.'
      if (!t.unidade.trim()) n.unidade = 'Informe a unidade, como un ou m.'
    }
    if (preco === undefined) n.preco = 'Digite um valor como 89,90.'
    if (embalagem === undefined || embalagem === 0) n.embalagem = 'Digite um número maior que zero.'
    if (minimo === undefined) n.minimo = 'Digite um número.'
    if (inicial === undefined) n.inicial = 'Digite um número.'
    setErros(n)
    if (Object.keys(n).length) return
    const dados = {
      tipo, nome: filamento ? null : t.nome.trim(), marca: t.marca.trim() || null, material: filamento ? t.material.trim() : null, cor: filamento ? t.cor.trim() : null,
      unidade: filamento ? 'g' : t.unidade.trim(), preco_centavos: preco!, embalagem_mil: embalagem!, minimo_mil: minimo!, ativo,
    }
    let id = m?.id
    await gravar(banco, async () => {
      if (id) return salvar(banco, 'materiais', id, dados)
      id = await criar(banco, 'materiais', dados)
      if (inicial) await criar(banco, 'movimentos', { material_id: id, tipo: 'inicial', quantidade_mil: inicial, valor_centavos: null, motivo: null, data: hoje(), producao_id: null })
    })
    fechar(id)
  }

  return (
    <Janela titulo={m ? 'Editar material' : filamento ? 'Novo filamento' : 'Novo insumo'} fechar={() => fechar()}>
      <form onSubmit={enviar} noValidate>
        <div className="grade">
          {filamento ? <>
            <Campo rotulo="Tipo" maxLength={40} placeholder="PLA" {...campo('material')} />
            <Campo rotulo="Cor" maxLength={40} {...campo('cor')} />
            <Campo rotulo="Marca" maxLength={60} {...campo('marca')} />
          </> : <>
            <Campo rotulo="Nome" maxLength={80} placeholder="Caixa de papelão" {...campo('nome')} />
            <Campo rotulo="Unidade" maxLength={12} ajuda="un, m, folha" {...campo('unidade')} />
          </>}
          <Campo rotulo={filamento ? 'Preço pago no rolo' : 'Preço do pacote'} antes="R$" numerico {...campo('preco')} />
          <Campo rotulo={filamento ? 'Peso do rolo' : 'Quantidade no pacote'} depois={un} numerico ajuda={filamento ? 'Só o filamento, sem o carretel.' : undefined} {...campo('embalagem')} />
          <Campo rotulo="Estoque mínimo" depois={un} numerico ajuda="Avisa quando chegar neste valor." {...campo('minimo')} />
          {!m && <Campo rotulo="Quanto você tem agora" depois={un} numerico {...campo('inicial')} />}
        </div>
        {m && <label className="caixa"><input type="checkbox" checked={ativo} onChange={e => setAtivo(e.target.checked)} /> Material ativo</label>}
        <div className="linha-botoes"><button className="principal">Salvar material</button><button type="button" onClick={() => fechar()}>Cancelar</button></div>
      </form>
    </Janela>
  )
}

const NOMES: Record<TipoMovimento, string> = { inicial: 'Estoque inicial', compra: 'Compra', uso: 'Uso', perda: 'Perda', ajuste: 'Ajuste' }
type Acao = 'compra' | 'uso' | 'perda' | 'ajuste'

export function MaterialAberto() {
  const { id = '' } = useParams()
  const { banco } = useDados()
  const ir = useNavigate()
  const catalogo = useCatalogo()
  const movimentos = useLiveQuery(() => banco.movimentos.where('material_id').equals(id).toArray(), [banco, id])
  const [acao, setAcao] = useState<Acao | null>(null)
  const [editando, setEditando] = useState(false)
  if (!catalogo || !movimentos) return null
  const m = catalogo.materiais.get(id)
  if (!m || m.excluido_em) return <><Voltar para="/estoque">Estoque</Voltar><p>Este material não existe ou está na lixeira.</p></>
  const saldo = somarSaldos(movimentos).get(id) ?? 0
  const vivos = movimentos.filter(x => !x.excluido_em).sort((a, b) => b.data.localeCompare(a.data) || b.alterado_em - a.alterado_em)
  const usos = usosDoMaterial(id, catalogo)
  return (
    <>
      <Voltar para="/estoque">Estoque</Voltar>
      <div className="titulo"><h1>{nomeMaterial(m)}</h1><button onClick={() => setEditando(true)}>Editar</button></div>
      <section className="cartao">
        <p className="destaque">{quantia(saldo, m.unidade)} {estoqueBaixo(m, saldo) && <span className="etiqueta alerta">Baixo</span>}</p>
        <p className="suave">{custoPorUnidade(m)}{m.minimo_mil != null && `, mínimo de ${quantia(m.minimo_mil, m.unidade)}`}</p>
        {saldo < 0 && <p className="aviso">O saldo está negativo. Conte o material e faça um ajuste.</p>}
        <div className="linha-botoes">
          <button className="principal" onClick={() => setAcao('compra')}>Registrar compra</button>
          <button onClick={() => setAcao('uso')}>Uso</button>
          <button onClick={() => setAcao('perda')}>Perda</button>
          <button onClick={() => setAcao('ajuste')}>Ajustar</button>
        </div>
      </section>
      <section className="cartao">
        <h2>Movimentos</h2>
        {vivos.length === 0 ? <p className="suave">Nenhum movimento ainda.</p> : <ul className="lista">{vivos.map(x => (
          <li key={x.id} className="linha">
            <span className="cresce"><strong>{NOMES[x.tipo]}</strong><small>{x.data.split('-').reverse().join('/')}{x.valor_centavos != null && `, ${reais(x.valor_centavos)}`}{x.motivo && `, ${x.motivo}`}</small></span>
            <span className="numero">{x.quantidade_mil > 0 && '+'}{quantia(x.quantidade_mil, m.unidade)}</span>
            {x.producao_id ? <Link className="botao-texto" to="/producao">Produção</Link>
              : <button className="texto" aria-label={`Desfazer ${NOMES[x.tipo]}`} onClick={() => mandarParaLixeira(banco, 'movimentos', x.id)}>Desfazer</button>}
          </li>
        ))}</ul>}
      </section>
      {usos.length > 0
        ? <p className="suave">Usado em {usos.map(v => nomeVariacao(v, catalogo)).join(', ')}. Para parar de usar, edite e desmarque “Material ativo”.</p>
        : <button className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'materiais', id); ir('/estoque') }}>Mover para a lixeira</button>}
      {editando && <EditarMaterial tipo={m.tipo} material={m} fechar={() => setEditando(false)} />}
      {acao && <Movimentar acao={acao} material={m} saldo={saldo} fechar={() => setAcao(null)} />}
    </>
  )
}

const TITULOS: Record<Acao, string> = { compra: 'Registrar compra', uso: 'Registrar uso', perda: 'Registrar perda', ajuste: 'Ajustar estoque' }

function Movimentar({ acao, material: m, saldo, fechar }: { acao: Acao; material: Material; saldo: number; fechar: () => void }) {
  const { banco } = useDados()
  const [qtd, setQtd] = useState(acao === 'compra' ? '1' : '')
  const [preco, setPreco] = useState(mostrarDecimal(m.preco_centavos, 2))
  const [motivo, setMotivo] = useState('')
  const [data, setData] = useState(hoje())
  const [erro, setErro] = useState('')
  const pacote = m.tipo === 'filamento' ? 'rolo' : 'pacote'

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const q = lerDecimal(qtd, acao === 'compra' ? 0 : 3), p = lerDecimal(preco, 2), texto = motivo.trim() || null
    if (q == null || (q === 0 && acao !== 'ajuste')) return setErro(acao === 'compra' ? 'Informe quantos comprou, em número inteiro.' : 'Informe a quantidade.')
    if (!dataValida(data)) return setErro('Informe a data.')
    if (acao === 'compra') {
      if (p == null) return setErro('Informe o preço, como 89,90.')
      if (!m.embalagem_mil) return setErro(`Edite o material e preencha quanto vem em cada ${pacote}.`)
      if (q * m.embalagem_mil > 2_147_483_647 || q * p > 2_147_483_647) return setErro('Quantidade grande demais.')
      await comprar(banco, m, q, p, data)
    } else if (acao === 'ajuste') await ajustar(banco, m, q, texto, data)
    else {
      if (acao === 'perda' && !texto) return setErro('Informe o motivo da perda.')
      await retirar(banco, m, acao, q, texto, data)
    }
    fechar()
  }

  return (
    <Janela titulo={TITULOS[acao]} fechar={fechar}>
      <form onSubmit={enviar} noValidate>
        <div className="grade">
          {acao === 'compra' ? <>
            <Campo rotulo={`Quantos ${pacote}s`} numerico valor={qtd} mudar={setQtd} ajuda={m.embalagem_mil ? `Cada um com ${quantia(m.embalagem_mil, m.unidade)}` : undefined} />
            <Campo rotulo={`Preço por ${pacote}`} antes="R$" numerico valor={preco} mudar={setPreco} ajuda="Some o frete, se houver. Vira o novo custo." />
          </> : <Campo rotulo={acao === 'ajuste' ? 'Quanto há de verdade' : 'Quantidade'} depois={m.unidade} numerico valor={qtd} mudar={setQtd} ajuda={`No app: ${quantia(saldo, m.unidade)}`} />}
          <Campo rotulo="Data" tipo="date" valor={data} mudar={setData} />
        </div>
        {acao !== 'compra' && <Campo rotulo={acao === 'perda' ? 'Motivo' : 'Motivo (opcional)'} valor={motivo} mudar={setMotivo} maxLength={200} />}
        {erro && <p role="alert" className="aviso ruim">{erro}</p>}
        <div className="linha-botoes"><button className="principal">{TITULOS[acao]}</button><button type="button" onClick={fechar}>Cancelar</button></div>
      </form>
    </Janela>
  )
}
