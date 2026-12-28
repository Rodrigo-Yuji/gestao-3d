import { HistoricoDe } from './Historico'
import { useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { criar, mandarParaLixeira, salvar, gravar } from '../dados/banco'
import { nomeVariacao, useCatalogo, variacoesVivas } from '../dados/catalogo'
import { useDados } from '../dados/contexto'
import { hoje } from '../dados/estoque'
import type { Anexo, Canal, Cliente, Etapa, ItemPedido, Pagamento, Pedido } from '../dados/tipos'
import { adicionarProduto, atualizarCustos, copiarCanal, feitoDe, itensDe, mudarEtapa, pagamentosDe, REFAZER_CHECKLIST, vivos } from '../dados/vendas'
import { dataBR, dataValida, lerDecimal, mostrarDecimal, porcento, reais } from '../numeros'
import { atrasado, custoAvulso, ETAPAS, exigencias, linkWhatsApp, nomeEtapa, pendencias, proximaEtapa, resumir, textoOrcamento, type Resumo } from '../pedidos'
import { Anexos, Foto } from '../ui/anexos'
import { LinhaConta } from '../ui/ficha'
import { Campo, Janela, Selecao, Texto, Voltar } from '../ui/pecas'
import { ProducaoDoPedido } from './Producao'

export function usePedido(id: string) {
  const { banco } = useDados()
  return useLiveQuery(async () => {
    const pedido = await banco.pedidos.get(id)
    return {
      pedido, cliente: pedido?.cliente_id ? await banco.clientes.get(pedido.cliente_id) : undefined,
      itens: await itensDe(banco, id), pagamentos: await pagamentosDe(banco, id), feito: await feitoDe(banco, id),
      anexos: vivos(await banco.anexos.where('dono_id').equals(id).toArray()),
      clientes: vivos(await banco.clientes.toArray()), canais: vivos(await banco.canais.toArray()),
      negocio: await banco.configuracoes.get('padrao'),
    }
  }, [banco, id])
}

export function PedidoAberto() {
  const { id = '' } = useParams()
  const { banco } = useDados()
  const ir = useNavigate()
  const d = usePedido(id)
  const [cancelar, setCancelar] = useState<string | null>(null)
  const [guardar, setGuardar] = useState(false)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')
  if (!d) return null
  const p = d.pedido
  if (!p || p.excluido_em) return <><Voltar para="/pedidos">Pedidos</Voltar><p>Este pedido não existe ou está na lixeira.</p></>
  const r = resumir(p, d.itens, d.pagamentos, d.feito)
  const impressas = d.feito.producoes.filter(x => x.tipo === 'producao' && x.variacao_id).reduce((t, x) => t + x.quantidade, 0)
  const orcamento = p.etapa === 'orcamento', prox = proximaEtapa(p.etapa)
  const texto = textoOrcamento(p, d.itens, d.cliente, d.negocio?.negocio_nome)
  const ir_a = async (e: Etapa) => { if (e === 'cancelado') setCancelar(''); else setErro(await mudarEtapa(banco, id, e)) }
  const alertaPrazo = atrasado(p, hoje())
  return (
    <>
      <Voltar para="/pedidos">Pedidos</Voltar>
      <div className="titulo">
        <h1>{orcamento ? 'Orçamento' : 'Pedido'} {p.numero}</h1>
        {d.cliente && !d.cliente.excluido_em && <div className="linha-botoes">
          <Link className="botao" to={`/clientes/${d.cliente.id}`}>{d.cliente.nome}</Link>
          {d.cliente.whatsapp && <a className="botao" href={linkWhatsApp(d.cliente.whatsapp)} target="_blank" rel="noopener noreferrer">WhatsApp</a>}
        </div>}
      </div>
      <section className="cartao">
        <Selecao rotulo="Etapa" valor={p.etapa} mudar={e => void ir_a(e as Etapa)} opcoes={ETAPAS} />
        {alertaPrazo && <p className="aviso ruim">O prazo era {dataBR(p.prazo!)}.</p>}
        {orcamento && p.validade && p.validade < hoje() && <p className="aviso">Este orçamento venceu em {dataBR(p.validade)}.</p>}
        {p.motivo_cancelamento && <p className="aviso">Cancelado: {p.motivo_cancelamento}</p>}
        {erro && <p role="alert" className="aviso ruim">{erro}</p>}
        <div className="linha-botoes">
          {prox && <button className="principal" onClick={() => void ir_a(prox)}>{orcamento ? 'Cliente aceitou: virar pedido' : `Avançar para ${nomeEtapa(prox)}`}</button>}
          {p.etapa !== 'cancelado' && p.etapa !== 'entregue' && <button className="texto perigo" onClick={() => setCancelar('')}>Cancelar pedido</button>}
        </div>
        {p.aceito_em && <p className="suave">Aceito em {dataBR(p.aceito_em)}{p.entregue_em && `, entregue em ${dataBR(p.entregue_em)}`}.</p>}
      </section>

      <Itens pedido={p} itens={d.itens} />
      <Condicoes key={`c${id}`} pedido={p} clientes={d.clientes} cliente={d.cliente} canais={d.canais} subtotal={r.subtotal} />
      <Valores pedido={p} r={r} atualizar={() => atualizarCustos(banco, p)} />

      {d.itens.length > 0 && p.etapa !== 'cancelado' && <section className="cartao">
        <h2>Enviar ao cliente</h2>
        <pre className="previa-texto">{texto}</pre>
        <div className="linha-botoes">
          <a className="botao principal" href={linkWhatsApp(d.cliente?.whatsapp, texto)} target="_blank" rel="noopener noreferrer">Enviar pelo WhatsApp</a>
          <button onClick={async () => setCopiado(await navigator.clipboard.writeText(texto).then(() => 'Texto copiado.', () => 'Não foi possível copiar. Selecione o texto acima.'))}>Copiar texto</button>
          <Link className="botao" to={`/pedidos/${id}/orcamento`}>Gerar PDF</Link>
        </div>
        <span role="status">{copiado}</span>
      </section>}

      <Checklist pedido={p} itens={d.itens} anexos={d.anexos} />
      <ProducaoDoPedido pedido={p} itens={d.itens} />
      <Pagamentos pedido={p} pagamentos={d.pagamentos} r={r} />
      <Anexos key={`a${id}`} dono={id} titulo="Arquivos do pedido" comFoto={false} juntos={d.itens.map(i => [i.id, i.descricao])} aoMudar={dono => { if (dono !== id) void salvar(banco, 'pedidos', id, REFAZER_CHECKLIST) }} />
      <HistoricoDe key={`h${id}`} id={id} />
      {(orcamento || p.etapa === 'cancelado') && (d.pagamentos.length || d.feito.producoes.length || d.feito.prontos.length ? <p className="suave">Tem pagamentos ou impressões registradas, por isso não pode ir para a lixeira.</p>
        : <button className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'pedidos', id); ir('/pedidos') }}>Mover para a lixeira</button>)}

      {cancelar !== null && <Janela titulo="Cancelar este pedido?" fechar={() => setCancelar(null)}><form onSubmit={async e => {
        e.preventDefault()
        const m = await mudarEtapa(banco, id, 'cancelado', cancelar, guardar)
        setErro(m)
        if (!m) setCancelar(null)
      }}>
        <p>Ele deixa de contar no faturamento.{r.recebido > 0 && ` Você já recebeu ${reais(r.recebido)}; registre a devolução em Pagamentos, se houver.`}</p>
        <Campo rotulo="Motivo" required maxLength={300} valor={cancelar} mudar={setCancelar} />
        {impressas > 0 && <label className="caixa"><input type="checkbox" checked={guardar} onChange={e => setGuardar(e.target.checked)} /> Guardar as {impressas} peças já impressas nos produtos prontos. Se não marcar, o custo delas vira prejuízo.</label>}
        <div className="linha-botoes"><button className="perigo">Cancelar pedido</button><button type="button" onClick={() => setCancelar(null)}>Voltar</button></div>
      </form></Janela>}
    </>
  )
}

function Itens({ pedido: p, itens }: { pedido: Pedido; itens: ItemPedido[] }) {
  const { banco } = useDados()
  const c = useCatalogo()
  const vazio = { tipo: '', nome: '', qtd: '1', preco: '', custo: '' }
  const [n, setN] = useState<typeof vazio | null>(null)
  const [erro, setErro] = useState('')
  if (!c) return null
  const opcoes = variacoesVivas(c).filter(v => v.ativa && c.produtos.get(v.produto_id)?.situacao !== 'inativo')
    .map((v): [string, string] => [v.id, nomeVariacao(v, c)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
  async function adicionar(e: FormEvent) {
    e.preventDefault()
    if (!n) return
    const qtd = lerDecimal(n.qtd, 0), preco = lerDecimal(n.preco, 2), custo = lerDecimal(n.custo, 2)
    if (!n.tipo) return setErro('Escolha o produto.')
    if (n.tipo === 'avulso' && !n.nome.trim()) return setErro('Descreva o item.')
    if (!qtd || qtd > 100_000) return setErro('Informe uma quantidade a partir de 1.')
    if (preco == null) return setErro('Informe o preço por unidade, como 49,90.')
    if (custo === undefined) return setErro('Digite o custo como 12,50 ou deixe vazio.')
    if (n.tipo === 'avulso') await criar(banco, 'itens_pedido', { pedido_id: p.id, variacao_id: null, descricao: n.nome.trim(), quantidade: qtd, preco_centavos: preco, custo: custoAvulso(custo), personalizacao: null })
    else await adicionarProduto(banco, p.id, n.tipo, qtd, preco)
    setN(null)
  }
  return (
    <section className="cartao">
      <h2>Itens</h2>
      <ul className="lista">{itens.map(i => <li key={i.id}><Link to={`/itens/${i.id}`}>
        <span className="cresce"><strong>{i.quantidade}x {i.descricao}</strong><small>{reais(i.preco_centavos)} cada{i.personalizacao ? ', personalizado' : ''}</small></span>
        <span className="numero">{reais(i.preco_centavos * i.quantidade)}</span><span aria-hidden="true">›</span>
      </Link></li>)}</ul>
      <button onClick={() => { setErro(''); setN(vazio) }}>Adicionar item</button>
      {n && <Janela titulo="Adicionar item" fechar={() => setN(null)}><form onSubmit={adicionar} noValidate>
        <Selecao rotulo="Produto" vazio="Escolha" valor={n.tipo} mudar={tipo => setN({ ...n, tipo, preco: mostrarDecimal(c.variacoes.get(tipo)?.preco_centavos, 2) })} opcoes={[...opcoes, ['avulso', 'Item avulso, sem cadastro']]} />
        {n.tipo === 'avulso' && <Campo rotulo="Descrição" maxLength={200} valor={n.nome} mudar={nome => setN({ ...n, nome })} />}
        <div className="grade">
          <Campo rotulo="Quantidade" numerico valor={n.qtd} mudar={qtd => setN({ ...n, qtd })} />
          <Campo rotulo="Preço por unidade" antes="R$" numerico valor={n.preco} mudar={preco => setN({ ...n, preco })} />
          {n.tipo === 'avulso' && <Campo rotulo="Custo por unidade" antes="R$" numerico valor={n.custo} mudar={custo => setN({ ...n, custo })} />}
        </div>
        {erro && <p role="alert" className="aviso ruim">{erro}</p>}
        <div className="linha-botoes"><button className="principal">Adicionar</button><button type="button" onClick={() => setN(null)}>Cancelar</button></div>
      </form></Janela>}
    </section>
  )
}

function Condicoes({ pedido: p, clientes, cliente, canais, subtotal }: { pedido: Pedido; clientes: Cliente[]; cliente?: Cliente; canais: Canal[]; subtotal: number }) {
  const { banco } = useDados()
  const [t, setT] = useState({
    cliente: p.cliente_id ?? '', canal: p.canal_id ?? '', descontoEm: p.desconto_bp != null ? '%' : 'R$', desconto: p.desconto_bp != null ? mostrarDecimal(p.desconto_bp, 2, 0) : p.desconto_centavos ? mostrarDecimal(p.desconto_centavos, 2) : '',
    frete: p.frete_centavos ? mostrarDecimal(p.frete_centavos, 2) : '', custoFrete: p.frete_custo_centavos ? mostrarDecimal(p.frete_custo_centavos, 2) : '',
    validade: p.validade ?? '', prazo: p.prazo ?? '', observacoes: p.observacoes ?? '',
  })
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null)
  const campo = (k: keyof typeof t) => ({ valor: t[k], mudar: (v: string) => { setT(a => ({ ...a, [k]: v })); setAviso({ erro: false, texto: 'Há alterações não salvas.' }) } })
  const falha = (texto: string) => setAviso({ erro: true, texto })
  async function guardar(e: FormEvent) {
    e.preventDefault()
    const pct = t.descontoEm === '%', desconto = lerDecimal(t.desconto, 2), frete = lerDecimal(t.frete, 2), custoFrete = lerDecimal(t.custoFrete, 2)
    if (desconto === undefined || (pct ? (desconto ?? 0) > 10_000 : (desconto ?? 0) > subtotal)) return falha(pct ? 'O desconto precisa ser um número até 100, como 10.' : 'O desconto não pode passar do valor dos itens.')
    if (frete === undefined || custoFrete === undefined) return falha('Digite o frete como 15,00.')
    if ([t.prazo, t.validade].some(x => x && !dataValida(x))) return falha('Complete a data do prazo e da validade ou deixe vazio.')
    const canal = canais.find(c => c.id === t.canal)
    await salvar(banco, 'pedidos', p.id, {
      cliente_id: t.cliente || null, ...(t.canal === (p.canal_id ?? '') ? {} : copiarCanal(canal)),
      desconto_bp: pct ? (desconto ?? 0) : null, desconto_centavos: pct ? 0 : (desconto ?? 0), frete_centavos: frete ?? 0, frete_custo_centavos: custoFrete ?? 0,
      validade: t.validade || null, prazo: t.prazo || null, observacoes: t.observacoes.trim() || null,
    })
    setAviso({ erro: false, texto: 'Condições salvas.' })
  }
  const nomes = clientes.map((c): [string, string] => [c.id, c.nome]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
  if (cliente?.excluido_em) nomes.push([cliente.id, cliente.nome])
  const opCanais = canais.filter(c => c.ativo || c.id === p.canal_id).map((c): [string, string] => [c.id, c.nome])
  if (p.canal_id && !opCanais.some(o => o[0] === p.canal_id)) opCanais.push([p.canal_id, p.canal_nome ?? 'Canal na lixeira'])
  return (
    <form className="cartao" onSubmit={guardar} noValidate>
      <h2>Condições</h2>
      <div className="grade">
        <Selecao rotulo="Cliente" vazio="Sem cliente" opcoes={nomes} {...campo('cliente')} />
        <Selecao rotulo="Canal de venda" vazio="Escolha" opcoes={opCanais} {...campo('canal')} />
        <Campo rotulo="Prazo de entrega" tipo="date" {...campo('prazo')} />
        <Campo rotulo="Validade do orçamento" tipo="date" {...campo('validade')} />
        <Selecao rotulo="Desconto em" valor={t.descontoEm} mudar={v => { campo('descontoEm').mudar(v); campo('desconto').mudar('') }} opcoes={[['R$', 'Reais (R$)'], ['%', 'Porcentagem (%)']]} />
        <Campo rotulo="Desconto" numerico {...(t.descontoEm === '%' ? { depois: '%', placeholder: '0' } : { antes: 'R$' })} {...campo('desconto')} />
        <Campo rotulo="Frete cobrado do cliente" antes="R$" numerico placeholder="0,00" {...campo('frete')} />
        <Campo rotulo="Frete que você paga" antes="R$" numerico placeholder="0,00" {...campo('custoFrete')} />
      </div>
      <Texto rotulo="Observações internas" max={2000} linhas={2} ajuda="Não aparecem no orçamento." {...campo('observacoes')} />
      <div className="barra-salvar"><button className="principal">Salvar condições</button><span role="status" className={aviso?.erro ? 'texto-erro' : ''}>{aviso?.texto}</span></div>
    </form>
  )
}

function Valores({ pedido: p, r, atualizar }: { pedido: Pedido; r: Resumo; atualizar: () => Promise<void> }) {
  const [aviso, setAviso] = useState('')
  return (
    <section className="cartao">
      <h2>Valores</h2>
      <dl className="numeros">
        <div><dt>Total do cliente</dt><dd>{reais(r.total)}</dd></div>
        <div><dt>Lucro previsto</dt><dd className={r.lucro < 0 ? 'texto-erro' : ''}>{reais(r.lucro)}</dd></div>
        {p.aceito_em && <div><dt>{p.etapa === 'cancelado' ? 'Resultado do cancelamento' : 'Lucro com o gasto real'}</dt><dd className={r.lucroReal < 0 ? 'texto-erro' : ''}>{reais(r.lucroReal)}</dd></div>}
        {r.perdas > 0 && <div><dt>Perdas e reimpressões</dt><dd className="texto-erro">{reais(r.perdas)}</dd></div>}
        <div><dt>Margem</dt><dd>{r.margem == null ? 'Sem venda' : porcento(r.margem)}</dd></div>
        <div><dt>Sua mão de obra</dt><dd>{reais(r.trabalho)}</dd></div>
      </dl>
      {r.lucro < 0 && <p className="aviso ruim">Este pedido dá prejuízo.</p>}
      {r.subtotal > 0 && r.faltando.length > 0 && <p className="aviso">O lucro real pode ser menor. Falta: {r.faltando.join(', ')}.</p>}
      <details><summary>Ver a conta</summary><dl className="conta">
        <LinhaConta nome="Itens" valor={r.subtotal} />
        {r.desconto > 0 && <LinhaConta nome="Desconto" valor={-r.desconto} />}
        <LinhaConta nome="Custo dos itens" detalhe="já inclui sua mão de obra" valor={-r.custo} />
        <LinhaConta nome={`Taxa de ${p.canal_nome ?? 'canal'}`} detalhe={`${mostrarDecimal(p.taxa_bp ?? 0, 2, 0)}% sem o frete`} valor={-r.taxa} />
        <LinhaConta nome="Taxa fixa" valor={-r.fixa} />
        <LinhaConta nome="Impostos" detalhe={`${mostrarDecimal(p.imposto_bp ?? 0, 2, 0)}% sem o frete`} valor={-r.imposto} />
        <LinhaConta nome="Diferença do frete" detalhe="cobrado menos pago" valor={r.frete} />
        <LinhaConta forte nome="Lucro previsto" valor={r.lucro} />
      </dl></details>
      <p className="suave">Custos e taxas são uma cópia do dia. Mudanças no estoque ou nos canais não alteram este pedido.</p>
      {p.etapa === 'orcamento' && <div className="barra-salvar"><button onClick={async () => { await atualizar(); setAviso('Custos e taxas atualizados. Os preços não mudaram.') }}>Usar custos e taxas de hoje</button><span role="status">{aviso}</span></div>}
    </section>
  )
}

function Checklist({ pedido: p, itens, anexos }: { pedido: Pedido; itens: ItemPedido[]; anexos: Anexo[] }) {
  const { banco } = useDados()
  const [erro, setErro] = useState('')
  const [aprovada, setAprovada] = useState<string | null>(null)
  const entrada = useRef<HTMLInputElement>(null)
  const e = exigencias(itens)
  const previa = anexos.find(a => a.id === p.previa_anexo_id)
  if (!e.previa || p.etapa === 'cancelado') return null
  const falta = pendencias(p, itens, !!previa)
  async function anexar(f?: File) {
    setErro('')
    if (!f) return
    if (f.size > 20 * 1024 * 1024) return setErro('O arquivo passa de 20 MB.')
    const caminho = crypto.randomUUID()
    try {
      await gravar(banco, async () => {
        await banco.arquivos.put({ caminho, blob: f, enviar: 1 })
        const id = await criar(banco, 'anexos', { dono_id: p.id, tipo: 'arquivo', nome: `Prévia - ${f.name}`.slice(0, 160), url: null, caminho, tamanho: f.size, apagado: false })
        // Prévia trocada: precisa de nova aprovação.
        await salvar(banco, 'pedidos', p.id, { previa_anexo_id: id, previa_aprovada_em: null })
      })
    } catch { setErro('Não foi possível guardar o arquivo.') }
  }
  return (
    <section className="cartao">
      <h2>Antes de imprimir</h2>
      <p className={falta.length ? 'aviso' : 'suave'}>{falta.length ? `Falta ${falta.join('; ')}.` : 'Tudo conferido. Se a personalização mudar, será preciso conferir de novo.'}</p>
      {e.qr && <label className="caixa"><input type="checkbox" checked={p.qr_lido} onChange={x => salvar(banco, 'pedidos', p.id, { qr_lido: x.target.checked })} /> Li o QR Code da arte com o celular</label>}
      {e.recebedor && <label className="caixa"><input type="checkbox" checked={p.recebedor_conferido} onChange={x => salvar(banco, 'pedidos', p.id, { recebedor_conferido: x.target.checked })} /> O nome do recebedor no banco está certo</label>}
      <h3>Prévia aprovada pelo cliente</h3>
      {previa?.caminho && (/\.(png|jpe?g|webp|gif)$/i.test(previa.nome) ? <Foto key={previa.caminho} caminho={previa.caminho} alt="Prévia enviada ao cliente" className="foto-grande" /> : <p>{previa.nome}</p>)}
      {erro && <p role="alert" className="aviso ruim">{erro}</p>}
      <div className="linha-botoes"><button onClick={() => entrada.current?.click()}>{previa ? 'Trocar prévia' : 'Anexar prévia'}</button></div>
      <input ref={entrada} hidden type="file" accept="image/*,application/pdf" aria-label="Prévia" onChange={x => { void anexar(x.target.files?.[0]); x.target.value = '' }} />
      {previa && <Campo rotulo="Data da aprovação" tipo="date" valor={aprovada ?? p.previa_aprovada_em ?? ''} mudar={v => {
        // Só grava data completa; o que está pela metade fica na tela.
        setAprovada(v && !dataValida(v) ? v : null)
        if (!v || dataValida(v)) void salvar(banco, 'pedidos', p.id, { previa_aprovada_em: v || null })
      }} />}
    </section>
  )
}

const FORMAS: [Pagamento['forma'], string][] = [['pix', 'Pix'], ['dinheiro', 'Dinheiro'], ['cartao', 'Cartão'], ['plataforma', 'Plataforma de venda'], ['outro', 'Outro']]
function Pagamentos({ pedido: p, pagamentos, r }: { pedido: Pedido; pagamentos: Pagamento[]; r: Resumo }) {
  const { banco } = useDados()
  const [n, setN] = useState<{ tipo: Pagamento['tipo']; valor: string; forma: Pagamento['forma']; data: string; observacao: string } | null>(null)
  const [erro, setErro] = useState('')
  const falta = Math.max(0, r.total - r.recebido)
  const abrir = (tipo: Pagamento['tipo'], valor: number) => { setErro(''); setN({ tipo, valor: valor ? mostrarDecimal(valor, 2) : '', forma: 'pix', data: hoje(), observacao: '' }) }
  return (
    <section className="cartao">
      <h2>Pagamentos</h2>
      <dl className="numeros">
        <div><dt>Recebido</dt><dd>{reais(r.recebido)}</dd></div>
        <div><dt>{p.etapa === 'orcamento' ? 'A receber após aceitar' : 'A receber'}</dt><dd>{reais(p.etapa === 'orcamento' ? falta : r.aReceber)}</dd></div>
      </dl>
      {r.aDevolver > 0 && <p className="aviso">{p.etapa === 'cancelado' ? 'Recebido de um pedido cancelado' : 'Recebido a mais'}: {reais(r.aDevolver)}. Se devolver ao cliente, registre aqui.</p>}
      <ul className="lista">{pagamentos.map(x => <li key={x.id} className="linha">
        <span className="cresce"><strong>{x.tipo === 'devolvido' ? 'Devolução de ' : ''}{reais(x.valor_centavos)}</strong><small>{[dataBR(x.data), FORMAS.find(f => f[0] === x.forma)![1], x.observacao].filter(Boolean).join(', ')}</small></span>
        <button className="texto perigo" onClick={() => mandarParaLixeira(banco, 'pagamentos', x.id)}>Remover</button>
      </li>)}</ul>
      <div className="linha-botoes">
        {p.etapa !== 'cancelado' && <button onClick={() => abrir('recebido', falta)}>Registrar pagamento</button>}
        {r.recebido > 0 && <button onClick={() => abrir('devolvido', r.aDevolver)}>Registrar devolução</button>}
      </div>
      {n && <Janela titulo={n.tipo === 'recebido' ? 'Registrar pagamento' : 'Registrar devolução'} fechar={() => setN(null)}><form noValidate onSubmit={async e => {
        e.preventDefault()
        const valor = lerDecimal(n.valor, 2)
        if (!valor) return setErro('Informe o valor, como 50,00.')
        if (n.tipo === 'devolvido' && valor > r.recebido) return setErro(`A devolução não pode passar de ${reais(r.recebido)}.`)
        if (!dataValida(n.data)) return setErro('Informe a data.')
        await criar(banco, 'pagamentos', { pedido_id: p.id, tipo: n.tipo, valor_centavos: valor, forma: n.forma, data: n.data, observacao: n.observacao.trim() || null })
        setN(null)
      }}>
        <div className="grade">
          <Campo rotulo="Valor" antes="R$" numerico valor={n.valor} mudar={valor => setN({ ...n, valor })} ajuda={n.tipo === 'recebido' ? 'O que o cliente pagou, sem descontar a taxa do canal.' : undefined} />
          <Campo rotulo="Data" tipo="date" valor={n.data} mudar={data => setN({ ...n, data })} />
          <Selecao rotulo="Forma" valor={n.forma} mudar={f => setN({ ...n, forma: f as Pagamento['forma'] })} opcoes={FORMAS} />
          <Campo rotulo="Observação (opcional)" maxLength={200} valor={n.observacao} mudar={observacao => setN({ ...n, observacao })} />
        </div>
        {erro && <p role="alert" className="aviso ruim">{erro}</p>}
        <div className="linha-botoes"><button className="principal">Salvar</button><button type="button" onClick={() => setN(null)}>Cancelar</button></div>
      </form></Janela>}
    </section>
  )
}
