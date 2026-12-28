import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { mandarParaLixeira } from '../dados/banco'
import { calcularCusto } from '../calculo'
import { nomeVariacao, useCatalogo, variacoesVivas, type CatalogoCompleto } from '../dados/catalogo'
import { useDados } from '../dados/contexto'
import { hoje, nomeMaterial, somarSaldos } from '../dados/estoque'
import { ajustarProntos, desfazerProducao, juntarMateriais, necessidades, registrarProducao, somarProntos, usarProntos, type Alvo } from '../dados/producao'
import type { CustoCopiado, ItemPedido, Pedido, Producao } from '../dados/tipos'
import { vivos } from '../dados/vendas'
import { dataBR, dataValida, duracao, lerDecimal, mostrarDecimal, quantia, reais } from '../numeros'
import { atrasado, comPartes, copiarCusto, nomeEtapa, pecasFaltando, pecasFeitas, pendencias, type Feito } from '../pedidos'
import { Campo, Janela, Segmentos, Selecao } from '../ui/pecas'
import { useVendas } from './Pedidos'

const TIPOS: [Producao['tipo'], string][] = [['producao', 'Deu certo'], ['perda', 'Perdida'], ['reimpressao', 'Refez uma peça']]
const NOME_TIPO: Record<Producao['tipo'], string> = { producao: 'Impressão', perda: 'Impressão perdida', reimpressao: 'Reimpressão' }

function useEstoques() {
  const { banco } = useDados()
  return useLiveQuery(async () => ({
    saldos: somarSaldos(await banco.movimentos.toArray()), prontos: somarProntos(await banco.prontos.toArray()),
    feito: { producoes: vivos(await banco.producoes.toArray()), prontos: vivos(await banco.prontos.toArray()) } as Feito,
    anexos: new Set(vivos(await banco.anexos.toArray()).map(a => a.id)),
  }), [banco])
}

interface Abrir { alvo: Alvo; custo: CustoCopiado; quantidade: number }
function doItem(i: ItemPedido, falta: number, c: CatalogoCompleto): Abrir {
  const v = i.variacao_id ? c.variacoes.get(i.variacao_id) : undefined
  return { alvo: { pedido_id: i.pedido_id, item_id: i.id, variacao_id: i.variacao_id, descricao: i.descricao }, custo: v ? comPartes(i.custo, copiarCusto(calcularCusto(v, c))) : i.custo, quantidade: Math.max(1, falta) }
}

export function Producao() {
  const { banco } = useDados()
  const c = useCatalogo(), vendas = useVendas(), e = useEstoques()
  const [abrir, setAbrir] = useState<Abrir | null>(null)
  const [escolher, setEscolher] = useState(false)
  const [ajuste, setAjuste] = useState<string | null>(null)
  if (!c || !vendas || !e) return null
  const aceitos = vendas.filter(v => ['dados', 'aprovacao', 'fila', 'imprimindo'].includes(v.pedido.etapa))
    .map(v => ({ ...v, faltas: v.itens.map(item => ({ item, falta: pecasFaltando(item, e.feito) })).filter(x => x.falta > 0) })).filter(v => v.faltas.length)
  const fila = aceitos.filter(v => v.pedido.etapa === 'fila' || v.pedido.etapa === 'imprimindo'), espera = aceitos.filter(v => !fila.includes(v))
  const todas = aceitos.flatMap(v => v.faltas)
  const precisa = necessidades(todas, e.saldos).map(n => ({ ...n, m: c.materiais.get(n.material_id) })).filter(n => n.m)
  const tempo = fila.flatMap(v => v.faltas).reduce((t, x) => t + x.item.custo.impressao_min * x.falta, 0)
  const prontos = variacoesVivas(c).map(v => ({ v, n: e.prontos.get(v.id) ?? 0 })).filter(x => x.n !== 0).sort((a, b) => nomeVariacao(a.v, c).localeCompare(nomeVariacao(b.v, c), 'pt-BR'))
  const ultimas = [...e.feito.producoes].sort((a, b) => b.data.localeCompare(a.data) || b.alterado_em - a.alterado_em).slice(0, 20)
  const numero = new Map(vendas.map(v => [v.pedido.id, v.pedido.numero]))
  return (
    <>
      <div className="titulo"><h1>Produção</h1><button className="principal" onClick={() => setEscolher(true)}>Imprimir para o estoque</button></div>
      <section className="cartao">
        <h2>Fila de impressão</h2>
        {fila.length === 0 ? <p className="suave">Nada na fila. Os pedidos aparecem aqui quando chegam à etapa Na fila.</p> : <>
          <p className="suave">{duracao(tempo)} de impressão pela frente. Primeiro os de prazo mais próximo.</p>
          <ul className="lista">{fila.flatMap(v => v.faltas.map(({ item, falta }) => {
            const p = v.pedido, trava = pendencias(p, v.itens, e.anexos.has(p.previa_anexo_id ?? '')), temPronto = item.variacao_id && !item.personalizacao ? Math.min(falta, e.prontos.get(item.variacao_id) ?? 0) : 0
            return <li key={item.id} className="linha linha-pedido">
              <span className="cresce"><strong>{falta}x {item.descricao}</strong><small><Link to={`/pedidos/${p.id}`}>Pedido {p.numero}</Link>{v.cliente && `, ${v.cliente.nome}`}{p.prazo && `, prazo ${dataBR(p.prazo)}`}, {duracao(item.custo.impressao_min * falta)}</small>
                {trava.length > 0 && <small className="erro">Falta {trava.join('; ')}.</small>}</span>
              {atrasado(p, hoje()) && <span className="etiqueta alerta">Atrasado</span>}
              {temPronto > 0 && <button onClick={() => usarProntos(banco, item, temPronto)}>Usar {temPronto} dos prontos</button>}
              <button className="principal" disabled={trava.length > 0} onClick={() => setAbrir(doItem(item, falta, c))}>Registrar impressão</button>
            </li>
          }))}</ul>
        </>}
        {espera.length > 0 && <p className="suave">Ainda não liberados: {espera.map((v, n) => <span key={v.pedido.id}>{n > 0 && ', '}<Link to={`/pedidos/${v.pedido.id}`}>Pedido {v.pedido.numero}</Link> ({nomeEtapa(v.pedido.etapa).toLowerCase()})</span>)}.</p>}
      </section>

      {precisa.length > 0 && <section className="cartao">
        <h2>Material para os pedidos aceitos</h2>
        <ul className="lista">{precisa.sort((a, b) => (a.tem - a.precisa) - (b.tem - b.precisa)).map(({ m, precisa: q, tem }) => <li key={m!.id}><Link to={`/estoque/${m!.id}`}>
          <span className="cresce"><strong>{nomeMaterial(m!)}</strong><small>Precisa de {quantia(q, m!.unidade)}, tem {quantia(tem, m!.unidade)}</small></span>
          {tem < q ? <span className="etiqueta alerta">Falta {quantia(q - tem, m!.unidade)}</span> : <span className="etiqueta">Suficiente</span>}
        </Link></li>)}</ul>
      </section>}

      <section className="cartao">
        <h2>Produtos prontos</h2>
        {prontos.length === 0 ? <p className="suave">Nenhuma peça pronta guardada.</p> : <ul className="lista">{prontos.map(({ v, n }) => <li key={v.id} className="linha">
          <span className="cresce"><strong>{nomeVariacao(v, c)}</strong>{v.preco_centavos != null && <small>{reais(v.preco_centavos)} cada</small>}</span>
          <span className="numero">{n}</span><button onClick={() => setAjuste(v.id)}>Ajustar</button>
        </li>)}</ul>}
      </section>

      {ultimas.length > 0 && <section className="cartao"><h2>Últimas impressões</h2><Registros lista={ultimas} numero={numero} /></section>}

      {escolher && <EscolherProduto catalogo={c} fechar={a => { setEscolher(false); if (a) setAbrir(a) }} />}
      {abrir && <Registrar abrir={abrir} catalogo={c} saldos={e.saldos} fechar={() => setAbrir(null)} />}
      {ajuste && <AjustarProntos id={ajuste} catalogo={c} saldo={e.prontos.get(ajuste) ?? 0} fechar={() => setAjuste(null)} />}
    </>
  )
}

function Registros({ lista, numero }: { lista: Producao[]; numero?: Map<string, number> }) {
  const { banco } = useDados()
  return <ul className="lista">{lista.map(x => <li key={x.id} className="linha">
    <span className="cresce"><strong>{x.quantidade}x {x.descricao}</strong><small>{[NOME_TIPO[x.tipo], dataBR(x.data), numero && (x.pedido_id ? `pedido ${numero.get(x.pedido_id) ?? 'na lixeira'}` : 'para o estoque'), duracao(x.impressao_min), `custo ${reais(x.custo_mc / 1000)}`, x.motivo].filter(Boolean).join(', ')}</small></span>
    {x.tipo !== 'producao' && <span className="etiqueta alerta">{x.tipo === 'perda' ? 'Perda' : 'Refeita'}</span>}
    <button className="texto" onClick={() => desfazerProducao(banco, x.id)}>Desfazer</button>
  </li>)}</ul>
}

/** Dentro do pedido: quanto já foi feito e o que foi gasto. */
export function ProducaoDoPedido({ pedido: p, itens }: { pedido: Pedido; itens: ItemPedido[] }) {
  const { banco } = useDados()
  const c = useCatalogo(), e = useEstoques()
  const [abrir, setAbrir] = useState<Abrir | null>(null)
  const [erro, setErro] = useState('')
  if (!c || !e || p.etapa === 'orcamento' || !itens.length) return null
  const lista = e.feito.producoes.filter(x => x.pedido_id === p.id).sort((a, b) => b.data.localeCompare(a.data))
  const falta = itens.reduce((t, i) => t + pecasFaltando(i, e.feito), 0)
  if (p.etapa === 'cancelado' && !lista.length) return null
  return (
    <section className="cartao">
      <h2>Produção</h2>
      {falta > 0 && ['acabamento', 'pronto', 'entregue'].includes(p.etapa) && <p className="aviso">{falta} {falta === 1 ? 'peça está' : 'peças estão'} sem impressão registrada, então o estoque ainda não baixou.</p>}
      {erro && <p role="alert" className="aviso ruim">{erro}</p>}
      {p.etapa !== 'cancelado' && <ul className="lista">{itens.map(i => {
        const f = pecasFaltando(i, e.feito), pronto = i.variacao_id && !i.personalizacao ? Math.min(f, e.prontos.get(i.variacao_id) ?? 0) : 0
        return <li key={i.id} className="linha linha-pedido">
          <span className="cresce"><strong>{i.descricao}</strong><small>{pecasFeitas(i.id, e.feito)} de {i.quantidade} prontas</small></span>
          {pronto > 0 && <button onClick={async () => setErro(await usarProntos(banco, i, pronto))}>Usar {pronto} dos prontos</button>}
          <button onClick={() => setAbrir(doItem(i, f, c))}>Registrar impressão</button>
        </li>
      })}</ul>}
      {e.feito.prontos.filter(x => x.pedido_id === p.id && x.tipo === 'venda').length > 0 && p.etapa !== 'cancelado' && <button className="texto" onClick={async () => {
        for (const x of e.feito.prontos.filter(y => y.pedido_id === p.id && y.tipo === 'venda')) await mandarParaLixeira(banco, 'prontos', x.id)
      }}>Devolver as peças que vieram dos prontos</button>}
      {lista.length > 0 && <><h3>Registros</h3><Registros lista={lista} /></>}
      {abrir && <Registrar abrir={abrir} catalogo={c} saldos={e.saldos} fechar={() => setAbrir(null)} />}
    </section>
  )
}

function EscolherProduto({ catalogo: c, fechar }: { catalogo: CatalogoCompleto; fechar: (a?: Abrir) => void }) {
  const [id, setId] = useState(''), [qtd, setQtd] = useState('1'), [erro, setErro] = useState('')
  const opcoes = variacoesVivas(c).filter(v => v.ativa).map((v): [string, string] => [v.id, nomeVariacao(v, c)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
  return <Janela titulo="Imprimir para o estoque" fechar={() => fechar()}><form noValidate onSubmit={e => {
    e.preventDefault()
    const v = c.variacoes.get(id), quantidade = lerDecimal(qtd, 0)
    if (!v) return setErro('Escolha o produto.')
    if (!quantidade || quantidade > 100_000) return setErro('Informe uma quantidade a partir de 1.')
    fechar({ alvo: { pedido_id: null, item_id: null, variacao_id: id, descricao: nomeVariacao(v, c) }, custo: copiarCusto(calcularCusto(v, c)), quantidade })
  }}>
    <Selecao rotulo="Produto" vazio="Escolha" valor={id} mudar={setId} opcoes={opcoes} />
    <Campo rotulo="Quantidade" numerico valor={qtd} mudar={setQtd} />
    {erro && <p role="alert" className="aviso ruim">{erro}</p>}
    <div className="linha-botoes"><button className="principal">Continuar</button><button type="button" onClick={() => fechar()}>Cancelar</button></div>
  </form></Janela>
}

function Registrar({ abrir: { alvo, custo, quantidade }, catalogo: c, saldos, fechar }: { abrir: Abrir; catalogo: CatalogoCompleto; saldos: Map<string, number>; fechar: () => void }) {
  const { banco } = useDados()
  // Linhas da mesma parte ficam juntas, na ordem da ficha.
  const partes = [...new Set(custo.materiais.map(x => x.uso?.toLocaleLowerCase('pt-BR')))]
  const porParte = partes.flatMap(u => custo.materiais.filter(x => x.uso?.toLocaleLowerCase('pt-BR') === u))
  const previsto = (n: number, tipo: Producao['tipo']) => ({
    h: String(Math.floor((custo.impressao_min * n) / 60)), m: String((custo.impressao_min * n) % 60),
    // Impressão perdida normalmente não gasta caixa, cartão e outros insumos.
    itens: porParte.map(x => ({ id: x.material_id, uso: x.uso, qtd: mostrarDecimal(tipo === 'perda' && c.materiais.get(x.material_id)?.tipo === 'insumo' ? 0 : x.quantidade_mil * n, 3, 0) })),
  })
  const [tipo, setTipo] = useState<Producao['tipo']>('producao')
  const [qtd, setQtd] = useState(String(quantidade))
  const [t, setT] = useState(() => previsto(quantidade, 'producao'))
  const [motivo, setMotivo] = useState(''), [data, setData] = useState(hoje()), [erro, setErro] = useState('')
  const refazer = (n: number | null | undefined, novo: Producao['tipo']) => { if (n) setT(previsto(n, novo)) }
  const tipos = alvo.pedido_id ? TIPOS : TIPOS.slice(0, 2)
  const trocar = (k: number, d: Partial<{ id: string; qtd: string }>) => setT(a => ({ ...a, itens: a.itens.map((x, n) => (n === k ? { ...x, ...d } : x)) }))
  const opcoes = (atual: string) => { const kind = c.materiais.get(atual)?.tipo; return [...c.materiais.values()].filter(m => m.id === atual || (m.tipo === kind && m.ativo && !m.excluido_em)).map((m): [string, string] => [m.id, nomeMaterial(m)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR')) }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const n = lerDecimal(qtd, 0), h = lerDecimal(t.h, 0), m = lerDecimal(t.m, 0), itens = t.itens.map(x => ({ material_id: x.id, quantidade_mil: lerDecimal(x.qtd, 3) }))
    if (!n || n > 100_000) return setErro('Informe uma quantidade a partir de 1.')
    if (h === undefined || m === undefined || (h ?? 0) > 100_000) return setErro('O tempo precisa ser um número inteiro.')
    if (itens.some(x => x.quantidade_mil === undefined)) return setErro('Informe as quantidades de material como 12,5.')
    if (!dataValida(data)) return setErro('Informe a data.')
    const falha = await registrarProducao(banco, alvo, { tipo, quantidade: n, impressao_min: (h ?? 0) * 60 + (m ?? 0), motivo: motivo.trim() || null, data, materiais: juntarMateriais(itens.map(x => ({ ...x, quantidade_mil: x.quantidade_mil ?? 0 }))) })
    if (falha) setErro(falha); else fechar()
  }
  return <Janela titulo={alvo.descricao} fechar={fechar}><form noValidate onSubmit={enviar}>
    <Segmentos rotulo="Resultado" valor={tipo} mudar={x => { setTipo(x); refazer(lerDecimal(qtd, 0), x) }} opcoes={tipos} />
    <div className="grade">
      <Campo rotulo={tipo === 'perda' ? 'Peças perdidas' : 'Quantidade'} numerico valor={qtd} mudar={v => { setQtd(v); refazer(lerDecimal(v, 0), tipo) }} />
      <Campo rotulo="Data" tipo="date" valor={data} mudar={setData} />
    </div>
    {tipo !== 'producao' && <Campo rotulo="Motivo" maxLength={200} valor={motivo} mudar={setMotivo} placeholder={tipo === 'perda' ? 'Descolou da mesa' : 'Cliente pediu correção'} />}
    <h3>Gasto total de verdade</h3>
    <p className="suave">Já vem com o previsto. Corrija se foi diferente. O estoque baixa ao salvar.</p>
    <div className="dupla"><Campo rotulo="Impressão" depois="h" numerico valor={t.h} mudar={h => setT({ ...t, h })} /><Campo rotulo="Minutos" depois="min" numerico valor={t.m} mudar={m => setT({ ...t, m })} /></div>
    {t.itens.map((x, k) => { const m = c.materiais.get(x.id); return <div className="dupla" key={k}>
      <Selecao rotulo={(m?.tipo === 'insumo' ? 'Insumo' : 'Filamento') + (x.uso ? ` para ${x.uso}` : '')} valor={x.id} mudar={id => trocar(k, { id })} opcoes={opcoes(x.id)} />
      <Campo rotulo={`Gasto (tem ${quantia(saldos.get(x.id) ?? 0, m?.unidade ?? '')})`} depois={m?.unidade} numerico valor={x.qtd} mudar={v => trocar(k, { qtd: v })} />
    </div> })}
    {erro && <p role="alert" className="aviso ruim">{erro}</p>}
    <div className="linha-botoes"><button className="principal">Registrar</button><button type="button" onClick={fechar}>Cancelar</button></div>
  </form></Janela>
}

function AjustarProntos({ id, catalogo: c, saldo, fechar }: { id: string; catalogo: CatalogoCompleto; saldo: number; fechar: () => void }) {
  const { banco } = useDados()
  const [tipo, setTipo] = useState<'ajuste' | 'perda'>('ajuste'), [qtd, setQtd] = useState(''), [motivo, setMotivo] = useState(''), [erro, setErro] = useState('')
  const v = c.variacoes.get(id)!
  return <Janela titulo={nomeVariacao(v, c)} fechar={fechar}><form noValidate onSubmit={async e => {
    e.preventDefault()
    const n = lerDecimal(qtd, 0)
    if (n == null || n > 100_000 || (tipo === 'perda' && !n)) return setErro('Informe a quantidade em número inteiro.')
    if (tipo === 'perda' && !motivo.trim()) return setErro('Informe o motivo da perda.')
    const custo = calcularCusto(v, c)
    await ajustarProntos(banco, id, tipo, n, motivo.trim() || null, custo.total - custo.falhas - custo.trabalho)
    fechar()
  }}>
    <Segmentos rotulo="O que houve" valor={tipo} mudar={setTipo} opcoes={[['ajuste', 'Contei de novo'], ['perda', 'Perda']]} />
    <Campo rotulo={tipo === 'ajuste' ? 'Quantas há de verdade' : 'Quantas se perderam'} numerico valor={qtd} mudar={setQtd} ajuda={`No app: ${saldo}`} />
    <Campo rotulo={tipo === 'perda' ? 'Motivo' : 'Motivo (opcional)'} maxLength={200} valor={motivo} mudar={setMotivo} />
    {erro && <p role="alert" className="aviso ruim">{erro}</p>}
    <div className="linha-botoes"><button className="principal">Salvar</button><button type="button" onClick={fechar}>Cancelar</button></div>
  </form></Janela>
}
