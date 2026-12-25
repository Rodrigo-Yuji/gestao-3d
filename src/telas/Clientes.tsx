import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { criar, mandarParaLixeira, salvar } from '../dados/banco'
import { useDados } from '../dados/contexto'
import type { Cliente } from '../dados/tipos'
import { apagarDadosPessoais, clienteNovo, criarPedido, exportarCliente } from '../dados/vendas'
import { reais } from '../numeros'
import { linkWhatsApp } from '../pedidos'
import { baixarBlob } from '../ui/android'
import { Campo, Janela, Texto, Voltar } from '../ui/pecas'
import { ListaPedidos, semAcento, useVendas } from './Pedidos'

export function Clientes() {
  const { banco } = useDados()
  const ir = useNavigate()
  const clientes = useLiveQuery(async () => (await banco.clientes.toArray()).filter(c => !c.excluido_em).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [banco])
  const [busca, setBusca] = useState('')
  const [novo, setNovo] = useState<string | null>(null)
  if (!clientes) return null
  const lista = clientes.filter(c => semAcento([c.nome, c.contato, c.instagram, c.whatsapp].join(' ')).includes(semAcento(busca)))
  return (
    <>
      <div className="titulo"><h1>Clientes</h1><button className="principal" onClick={() => setNovo('')}>Novo cliente</button></div>
      {clientes.length === 0 ? <section className="cartao vazio"><p>Cadastre um cliente aqui ou direto ao criar um orçamento.</p></section> : <>
        <Campo rotulo="Buscar" valor={busca} mudar={setBusca} />
        <ul className="lista cartao">{lista.map(c => <li key={c.id}><Link to={`/clientes/${c.id}`}>
          <span className="cresce"><strong>{c.nome}</strong><small>{[c.contato, c.whatsapp, c.instagram].filter(Boolean).join(', ')}</small></span><span aria-hidden="true">›</span>
        </Link></li>)}</ul>
        {lista.length === 0 && <p className="suave">Nenhum cliente encontrado.</p>}
      </>}
      {novo !== null && <Janela titulo="Novo cliente" fechar={() => setNovo(null)}><form onSubmit={async e => {
        e.preventDefault()
        if (novo.trim()) ir(`/clientes/${await criar(banco, 'clientes', clienteNovo(novo.trim()))}`)
      }}>
        <Campo rotulo="Nome ou loja" required maxLength={100} valor={novo} mudar={setNovo} />
        <div className="linha-botoes"><button className="principal">Criar cliente</button><button type="button" onClick={() => setNovo(null)}>Cancelar</button></div>
      </form></Janela>}
    </>
  )
}

export function ClienteAberto() {
  const { id = '' } = useParams()
  const { banco } = useDados()
  const ir = useNavigate()
  const r = useLiveQuery(async () => ({ cliente: await banco.clientes.get(id) }), [banco, id])
  const vendas = useVendas()
  const [apagar, setApagar] = useState(false)
  const [erro, setErro] = useState('')
  if (!r || !vendas) return null
  const c = r.cliente
  if (!c || c.excluido_em) return <><Voltar para="/clientes">Clientes</Voltar><p>{c?.anonimizado ? 'Os dados pessoais deste cliente foram apagados.' : 'Este cliente não existe ou está na lixeira.'}</p></>
  const dele = vendas.filter(v => v.pedido.cliente_id === id)
  const comprado = dele.filter(v => v.pedido.aceito_em && v.pedido.etapa !== 'cancelado').reduce((t, v) => t + v.resumo.total, 0)
  return (
    <>
      <Voltar para="/clientes">Clientes</Voltar>
      <div className="titulo"><h1>{c.nome}</h1><div className="linha-botoes">
        {c.whatsapp && <a className="botao" href={linkWhatsApp(c.whatsapp)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        <button className="principal" onClick={async () => ir(`/pedidos/${await criarPedido(banco, c)}`)}>Novo orçamento</button>
      </div></div>
      <section className="cartao">
        <h2>Pedidos</h2>
        {dele.length ? <>
          <dl className="numeros"><div><dt>Total comprado</dt><dd>{reais(comprado)}</dd></div><div><dt>A receber</dt><dd>{reais(dele.reduce((t, v) => t + v.resumo.aReceber, 0))}</dd></div></dl>
          <ListaPedidos vendas={dele} />
        </> : <p className="suave">Nenhum pedido ainda.</p>}
      </section>
      <DadosCliente key={id} cliente={c} />
      <section className="cartao">
        <h2>Privacidade</h2>
        <p className="suave">Se o cliente pedir uma cópia ou a exclusão dos dados dele, use estes botões.</p>
        <div className="linha-botoes">
          <button onClick={async () => baixarBlob(new Blob([JSON.stringify(await exportarCliente(banco, c), null, 2)], { type: 'application/json' }), 'dados-do-cliente.json')}>Exportar dados</button>
          <button className="texto perigo" onClick={() => { setErro(''); setApagar(true) }}>Apagar dados pessoais</button>
        </div>
      </section>
      <button className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'clientes', id); ir('/clientes') }}>Mover para a lixeira</button>
      {apagar && <Janela titulo="Apagar os dados pessoais?" fechar={() => setApagar(false)}>
        <p>Nome, contatos, documento, endereço, chaves Pix, personalizações, observações e arquivos dos pedidos serão apagados. Isso não pode ser desfeito.</p>
        <p>Os valores dos pedidos continuam nas suas contas. Backups que você já baixou não mudam.</p>
        {erro && <p role="alert" className="aviso ruim">{erro}</p>}
        <div className="linha-botoes">
          <button className="perigo" onClick={async () => { const e = await apagarDadosPessoais(banco, id); if (e) setErro(e); else ir('/clientes') }}>Apagar de vez</button>
          <button onClick={() => setApagar(false)}>Cancelar</button>
        </div>
      </Janela>}
    </>
  )
}

function DadosCliente({ cliente: c }: { cliente: Cliente }) {
  const { banco } = useDados()
  const [t, setT] = useState({ nome: c.nome, contato: c.contato ?? '', whatsapp: c.whatsapp ?? '', instagram: c.instagram ?? '', email: c.email ?? '', documento: c.documento ?? '', endereco: c.endereco ?? '', observacoes: c.observacoes ?? '' })
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null)
  const campo = (k: keyof typeof t) => ({ valor: t[k], mudar: (v: string) => { setT(a => ({ ...a, [k]: v })); setAviso({ erro: false, texto: 'Há alterações não salvas.' }) } })
  return (
    <form className="cartao" onSubmit={async e => {
      e.preventDefault()
      if (!t.nome.trim()) return setAviso({ erro: true, texto: 'Informe o nome.' })
      const n = t.whatsapp.replace(/\D/g, '').length
      if (t.whatsapp.trim() && (n < 10 || n > 15)) return setAviso({ erro: true, texto: 'Informe o WhatsApp com DDD.' })
      const { nome, ...resto } = t
      await salvar(banco, 'clientes', c.id, { nome: nome.trim(), ...Object.fromEntries(Object.entries(resto).map(([k, v]) => [k, v.trim() || null])) })
      setAviso({ erro: false, texto: 'Dados salvos.' })
    }}>
      <h2>Dados</h2>
      <div className="grade">
        <Campo rotulo="Nome ou loja" maxLength={100} {...campo('nome')} />
        <Campo rotulo="Pessoa de contato" maxLength={100} {...campo('contato')} />
        <Campo rotulo="WhatsApp" tipo="tel" maxLength={30} {...campo('whatsapp')} placeholder="(11) 91234-5678" />
        <Campo rotulo="Instagram" maxLength={60} {...campo('instagram')} placeholder="@loja" />
        <Campo rotulo="E-mail (opcional)" maxLength={120} {...campo('email')} />
        <Campo rotulo="CPF ou CNPJ (opcional)" maxLength={20} {...campo('documento')} ajuda="Só preencha se for emitir nota." />
      </div>
      <Texto rotulo="Endereço de entrega" max={400} linhas={2} {...campo('endereco')} />
      <Texto rotulo="Observações" max={2000} {...campo('observacoes')} ajuda="Nunca anote senhas do cliente." />
      <div className="barra-salvar"><button className="principal">Salvar dados</button><span role="status" className={aviso?.erro ? 'texto-erro' : ''}>{aviso?.texto}</span></div>
    </form>
  )
}
