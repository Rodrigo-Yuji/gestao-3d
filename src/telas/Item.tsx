import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useNavigate, useParams } from 'react-router-dom'
import { mandarParaLixeira, salvar } from '../dados/banco'
import { useDados } from '../dados/contexto'
import type { ItemPedido, Personalizacao, TipoChave } from '../dados/tipos'
import { itensDe, REFAZER_CHECKLIST, salvarItem } from '../dados/vendas'
import { lerDecimal, mostrarDecimal, reais } from '../numeros'
import { custoAvulso, custoUnitario, lerPix, normalizarChave, PERSONALIZACAO_VAZIA } from '../pedidos'
import { Anexos } from '../ui/anexos'
import { Campo, Selecao, Texto, Voltar } from '../ui/pecas'

const CHAVES: [TipoChave, string][] = [['cpf', 'CPF'], ['cnpj', 'CNPJ'], ['celular', 'Celular'], ['email', 'E-mail'], ['aleatoria', 'Aleatória']]

export function ItemAberto() {
  const { id = '' } = useParams()
  const { banco } = useDados()
  const r = useLiveQuery(async () => {
    const item = await banco.itens_pedido.get(id)
    const cores = [...new Set((await banco.materiais.toArray()).filter(m => !m.excluido_em && m.tipo === 'filamento').map(m => m.cor!))].sort()
    const juntos = item ? [[item.pedido_id, ''], ...(await itensDe(banco, item.pedido_id)).map(x => [x.id, x.descricao])] as [string, string][] : []
    return { item, juntos, numero: item && (await banco.pedidos.get(item.pedido_id))?.numero, cores, usado: (await banco.producoes.toArray()).some(x => x.item_id === id && !x.excluido_em) || (await banco.prontos.toArray()).some(x => x.item_id === id && !x.excluido_em) }
  }, [banco, id])
  if (!r) return null
  if (!r.item || r.item.excluido_em) return <><Voltar para="/pedidos">Pedidos</Voltar><p>Este item não existe ou está na lixeira.</p></>
  return <EditarItem key={id} item={r.item} numero={r.numero ?? 0} cores={r.cores} juntos={r.juntos} usado={r.usado} />
}

function EditarItem({ item: i, numero, cores, juntos, usado }: { item: ItemPedido; numero: number; cores: string[]; juntos: [string, string][]; usado: boolean }) {
  const { banco } = useDados()
  const ir = useNavigate()
  const avulso = !i.variacao_id
  const [t, setT] = useState({ descricao: i.descricao, qtd: String(i.quantidade), preco: mostrarDecimal(i.preco_centavos, 2), custo: i.custo.faltando.length ? '' : mostrarDecimal(Math.round(custoUnitario(i.custo)), 2) })
  const [z, setZ] = useState<Personalizacao | null>(i.personalizacao)
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null)
  const mexeu = () => setAviso({ erro: false, texto: 'Há alterações não salvas.' })
  const campo = (k: keyof typeof t) => ({ valor: t[k], mudar: (v: string) => { setT(a => ({ ...a, [k]: v })); mexeu() } })
  const pers = (k: keyof Personalizacao) => ({ valor: z![k], mudar: (v: string) => { setZ(a => ({ ...a!, [k]: v })); mexeu() } })
  const falha = (texto: string) => setAviso({ erro: true, texto })
  const pix = z?.copia_cola.trim() ? lerPix(z.copia_cola) : undefined
  const chave = z?.tipo_chave && z.chave_pix.trim() ? normalizarChave(z.tipo_chave, z.chave_pix) : null
  const voltar = `/pedidos/${i.pedido_id}`

  async function guardar(e: FormEvent) {
    e.preventDefault()
    const quantidade = lerDecimal(t.qtd, 0), preco = lerDecimal(t.preco, 2), custo = lerDecimal(t.custo, 2)
    if (!t.descricao.trim()) return falha('Descreva o item.')
    if (!quantidade || quantidade > 100_000) return falha('Informe uma quantidade a partir de 1.')
    if (preco == null) return falha('Informe o preço por unidade, como 49,90.')
    if (avulso && custo === undefined) return falha('Digite o custo como 12,50 ou deixe vazio.')
    if (z?.chave_pix.trim() && !z.tipo_chave) return falha('Escolha o tipo da chave Pix.')
    if (z?.chave_pix.trim() && !chave) return falha('A chave Pix não combina com o tipo escolhido.')
    if (pix === null) return falha('O Copia e Cola está incompleto ou foi alterado. Peça ao cliente para copiar de novo.')
    const limpa = z && (Object.fromEntries(Object.entries({ ...z, chave_pix: chave ?? '' }).map(([k, v]) => [k, v.trim()])) as unknown as Personalizacao)
    await salvarItem(banco, i, {
      descricao: t.descricao.trim(), quantidade, preco_centavos: preco, ...(avulso ? { custo: custoAvulso(custo ?? null) } : {}),
      personalizacao: limpa && Object.values(limpa).some(Boolean) ? limpa : null,
    })
    setAviso({ erro: false, texto: 'Item salvo.' })
  }

  return (
    <>
      <Voltar para={voltar}>Pedido {numero}</Voltar>
      <h1>{i.descricao}</h1>
      <form onSubmit={guardar} noValidate>
        <section className="cartao">
          <Campo rotulo="Descrição" maxLength={200} {...campo('descricao')} ajuda="É assim que aparece no orçamento." />
          <div className="grade">
            <Campo rotulo="Quantidade" numerico {...campo('qtd')} />
            <Campo rotulo="Preço por unidade" antes="R$" numerico {...campo('preco')} />
            {avulso && <Campo rotulo="Custo por unidade" antes="R$" numerico {...campo('custo')} />}
          </div>
          {!avulso && <p className="suave">Custo copiado: {reais(custoUnitario(i.custo))} por unidade{i.custo.faltando.length > 0 && ' (incompleto)'}.</p>}
        </section>
        <section className="cartao">
          <h2>Personalização</h2>
          {!z ? <button type="button" onClick={() => { setZ(PERSONALIZACAO_VAZIA); mexeu() }}>Personalizar este item</button> : <>
            <p className="suave">Ao mudar algo aqui, a conferência antes de imprimir recomeça.</p>
            <datalist id="cores">{cores.map(c => <option key={c} value={c} />)}</datalist>
            <div className="grade">
              <Campo rotulo="Cor da placa" list="cores" maxLength={40} {...pers('cor_placa')} />
              <Campo rotulo="Cor do relevo" list="cores" maxLength={40} {...pers('cor_relevo')} />
              <Campo rotulo="Cor do suporte" list="cores" maxLength={40} {...pers('cor_suporte')} />
              <Campo rotulo="Nome na peça" maxLength={100} {...pers('nome')} />
              <Campo rotulo="Instagram" maxLength={60} {...pers('instagram')} placeholder="@loja" />
            </div>
            <h3>Pix</h3>
            <div className="grade">
              <Selecao rotulo="Tipo de chave" vazio="Sem chave" opcoes={CHAVES} {...pers('tipo_chave')} />
              <Campo rotulo="Chave Pix" maxLength={120} {...pers('chave_pix')} />
            </div>
            <Texto rotulo="Pix Copia e Cola" max={1000} {...pers('copia_cola')} ajuda="Cole o código do cliente. Nunca peça nem guarde a senha do banco." />
            {pix === null && <p className="aviso ruim">Este código está incompleto ou foi alterado.</p>}
            {pix && <p className="aviso">Recebedor no código: <strong>{pix.recebedor || 'não informado'}</strong>{pix.valor && `, com valor fixo de R$ ${pix.valor.replace('.', ',')}`}. Confirme também no app do banco.</p>}
            {pix?.chave && chave && pix.chave.toLowerCase() !== chave.toLowerCase() && <p className="aviso ruim">A chave digitada é diferente da que está no Copia e Cola.</p>}
            <Texto rotulo="Observações da personalização" max={1000} {...pers('observacao')} />
            <button type="button" className="texto perigo" onClick={() => { setZ(null); mexeu() }}>Tirar personalização</button>
          </>}
        </section>
        <div className="barra-salvar"><button className="principal">Salvar item</button><button type="button" onClick={() => ir(voltar)}>Voltar ao pedido</button><span role="status" className={aviso?.erro ? 'texto-erro' : ''}>{aviso?.texto}</span></div>
      </form>
      <Anexos dono={i.id} titulo="Arquivos do pedido" comFoto={false} juntos={juntos} aoMudar={dono => { if (dono !== i.pedido_id) void salvar(banco, 'pedidos', i.pedido_id, REFAZER_CHECKLIST) }} />
      {usado ? <p className="suave">Tem impressões registradas. Desfaça-as no pedido antes de remover este item.</p>
        : <button className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'itens_pedido', i.id); ir(voltar) }}>Remover do pedido</button>}
    </>
  )
}
