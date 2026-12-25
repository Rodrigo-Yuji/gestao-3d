import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { mandarParaLixeira, salvar } from '../dados/banco'
import { useDados } from '../dados/contexto'
import type { Canal } from '../dados/tipos'
import { lerDecimal, mostrarDecimal, reais } from '../numeros'
import { Campo, Janela } from '../ui/pecas'

const SUGERIDOS = [['direto', 'Venda direta'], ['mercado-livre', 'Mercado Livre'], ['shopee', 'Shopee']]

export function Canais() {
  const { banco } = useDados()
  const [editando, setEditando] = useState<Canal | 'novo' | null>(null)
  const todos = useLiveQuery(() => banco.canais.toArray(), [banco])
  if (!todos) return null
  const canais = todos.filter(c => !c.excluido_em).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))

  async function sugerir() {
    for (const [id, nome] of SUGERIDOS)
      await salvar(banco, 'canais', id, { nome, taxa_bp: null, taxa_fixa_centavos: null, taxa_fixa_por_unidade: false, ativo: true })
  }

  return (
    <>
      <div className="titulo"><h1>Canais de venda</h1>{canais.length > 0 && <button className="principal" onClick={() => setEditando('novo')}>Novo canal</button>}</div>
      {canais.length === 0 ? (
        <section className="cartao vazio">
          <h2>Onde você vende?</h2>
          <p>Cada canal tem sua taxa. As sugestões vêm sem valores, para você preencher com as taxas da sua conta.</p>
          <div className="linha-botoes">
            <button className="principal" onClick={sugerir}>Adicionar direta, Mercado Livre e Shopee</button>
            <button onClick={() => setEditando('novo')}>Criar outro canal</button>
          </div>
        </section>
      ) : (
        <ul className="lista cartao">
          {canais.map(c => (
            <li key={c.id}><button onClick={() => setEditando(c)}>
              <span className="cresce"><strong>{c.nome}</strong>
                <small>{c.taxa_bp == null || c.taxa_fixa_centavos == null ? 'Taxa não preenchida' : `${mostrarDecimal(c.taxa_bp, 2, 0)}% + ${reais(c.taxa_fixa_centavos)} ${c.taxa_fixa_por_unidade ? 'por unidade' : 'por venda'}`}</small></span>
              {!c.ativo && <span className="etiqueta">Inativo</span>}
              <span aria-hidden="true">›</span>
            </button></li>
          ))}
        </ul>
      )}
      {editando && <Editar canal={editando === 'novo' ? null : editando} fechar={() => setEditando(null)} />}
    </>
  )
}

function Editar({ canal, fechar }: { canal: Canal | null; fechar: () => void }) {
  const { banco } = useDados()
  const [nome, setNome] = useState(canal?.nome ?? '')
  const [taxa, setTaxa] = useState(mostrarDecimal(canal?.taxa_bp, 2))
  const [fixa, setFixa] = useState(mostrarDecimal(canal?.taxa_fixa_centavos, 2))
  const [ativo, setAtivo] = useState(canal?.ativo ?? true)
  const [porUnidade, setPorUnidade] = useState(canal?.taxa_fixa_por_unidade ?? false)
  const [erros, setErros] = useState<{ nome?: string; taxa?: string; fixa?: string }>({})

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const taxa_bp = lerDecimal(taxa, 2), taxa_fixa_centavos = lerDecimal(fixa, 2)
    const novos: typeof erros = {}
    if (!nome.trim()) novos.nome = 'Dê um nome ao canal.'
    if (taxa_bp === undefined || (taxa_bp ?? 0) > 9999) novos.taxa = 'Digite um número menor que 100, como 12,50.'
    if (taxa_fixa_centavos === undefined) novos.fixa = 'Digite um valor como 6,00.'
    setErros(novos)
    if (Object.keys(novos).length) return
    await salvar(banco, 'canais', canal?.id ?? crypto.randomUUID(), { nome: nome.trim(), taxa_bp, taxa_fixa_centavos, taxa_fixa_por_unidade: porUnidade, ativo })
    fechar()
  }

  return (
    <Janela titulo={canal ? 'Editar canal' : 'Novo canal'} fechar={fechar}>
      <form onSubmit={enviar} noValidate>
        <Campo rotulo="Nome" valor={nome} mudar={setNome} erro={erros.nome} maxLength={60} />
        <div className="grade">
          <Campo rotulo="Taxa" depois="%" numerico valor={taxa} mudar={setTaxa} erro={erros.taxa} ajuda="Sem taxa? Digite 0." />
          <Campo rotulo="Taxa fixa" antes="R$" numerico valor={fixa} mudar={setFixa} erro={erros.fixa} ajuda="Valor em reais, além da taxa." />
        </div>
        <label className="caixa"><input type="checkbox" checked={porUnidade} onChange={e => setPorUnidade(e.target.checked)} /> Taxa fixa cobrada por unidade vendida</label>
        <label className="caixa"><input type="checkbox" checked={ativo} onChange={e => setAtivo(e.target.checked)} /> Canal ativo</label>
        <div className="linha-botoes">
          <button className="principal">Salvar canal</button>
          <button type="button" onClick={fechar}>Cancelar</button>
          {canal && <button type="button" className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'canais', canal.id); fechar() }}>Mover para a lixeira</button>}
        </div>
      </form>
    </Janela>
  )
}
