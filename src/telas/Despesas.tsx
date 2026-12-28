import { useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { criar, gravar, mandarParaLixeira, salvar } from '../dados/banco'
import { useDados } from '../dados/contexto'
import { CATEGORIAS, gerarRecorrentes } from '../dados/despesas'
import { hoje } from '../dados/estoque'
import type { Despesa, Recorrencia } from '../dados/tipos'
import { vivos } from '../dados/vendas'
import { dataBR, dataValida, lerDecimal, mostrarDecimal, nomeMes, reais } from '../numeros'
import { Campo, Janela, Selecao, Texto } from '../ui/pecas'

type Edicao = { despesa?: Despesa; recorrencia?: Recorrencia }

export function Despesas() {
  const { banco } = useDados()
  const d = useLiveQuery(async () => ({ despesas: vivos(await banco.despesas.toArray()).sort((a, b) => b.data.localeCompare(a.data)), recorrencias: vivos(await banco.recorrencias.toArray()).sort((a, b) => a.dia - b.dia) }), [banco])
  const [editar, setEditar] = useState<Edicao | null>(null)
  const [mes, setMes] = useState(hoje().slice(0, 7))
  if (!d) return null
  const meses = [...new Set([hoje().slice(0, 7), ...d.despesas.map(x => x.data.slice(0, 7))])].sort().reverse()
  const abertas = d.despesas.filter(x => !x.paga_em).reverse(), doMes = d.despesas.filter(x => x.data.startsWith(mes))
  const linha = (x: Despesa) => <li key={x.id} className="linha linha-pedido">
    <span className="cresce"><strong>{x.descricao}</strong><small>{[x.categoria, x.paga_em ? `paga em ${dataBR(x.paga_em)}` : `vence em ${dataBR(x.data)}`, x.so_caixa && 'só no caixa'].filter(Boolean).join(', ')}</small></span>
    {!x.paga_em && x.data < hoje() && <span className="etiqueta alerta">Vencida</span>}<span className="numero">{reais(x.valor_centavos)}</span>
    {!x.paga_em && <button onClick={() => salvar(banco, 'despesas', x.id, { paga_em: hoje() })}>Paguei hoje</button>}
    <button className="texto" onClick={() => setEditar({ despesa: x })}>Editar</button>
  </li>
  return <>
    <div className="titulo"><p className="suave">Compra de filamento e insumo não entra aqui: registre no Estoque.</p><button className="principal" onClick={() => setEditar({})}>Nova despesa</button></div>
    {abertas.length > 0 && <section className="cartao"><h2>A pagar</h2><ul className="lista">{abertas.map(linha)}</ul></section>}
    <section className="cartao">
      <Selecao rotulo="Mês" valor={mes} mudar={setMes} opcoes={meses.map(m => [m, nomeMes(m)])} />
      {doMes.length ? <><ul className="lista">{doMes.map(linha)}</ul><p><strong>Total: {reais(doMes.reduce((t, x) => t + x.valor_centavos, 0))}</strong></p></> : <p className="suave">Nenhuma despesa neste mês.</p>}
    </section>
    {d.recorrencias.length > 0 && <section className="cartao"><h2>Repetem todo mês</h2><ul className="lista">{d.recorrencias.map(x => <li key={x.id} className="linha linha-pedido">
      <span className="cresce"><strong>{x.descricao}</strong><small>Dia {x.dia}, {x.categoria}</small></span><span className="numero">{reais(x.valor_centavos)}</span>
      <button className="texto" onClick={() => setEditar({ recorrencia: x })}>Editar</button><button className="texto perigo" onClick={() => mandarParaLixeira(banco, 'recorrencias', x.id)}>Parar de repetir</button>
    </li>)}</ul></section>}
    {editar && <EditarDespesa {...editar} fechar={() => setEditar(null)} />}
  </>
}

function EditarDespesa({ despesa: x, recorrencia: rec, fechar }: Edicao & { fechar: () => void }) {
  const { banco } = useDados()
  const o = x ?? rec
  const [t, setT] = useState({ descricao: o?.descricao ?? '', categoria: o?.categoria ?? '', valor: mostrarDecimal(o?.valor_centavos, 2), data: x?.data ?? hoje(), paga: x?.paga_em ?? '', dia: String(rec?.dia ?? ''), observacao: x?.observacao ?? '' })
  const [soCaixa, setSoCaixa] = useState(o?.so_caixa ?? false), [repete, setRepete] = useState(false), [erro, setErro] = useState('')
  const campo = (k: keyof typeof t) => ({ valor: t[k], mudar: (v: string) => { setErro(''); setT(a => ({ ...a, [k]: v })) } })
  async function enviar(e: FormEvent) {
    e.preventDefault()
    const valor_centavos = lerDecimal(t.valor, 2), dia = lerDecimal(t.dia, 0)
    if (!t.descricao.trim()) return setErro('Descreva a despesa.')
    if (!t.categoria) return setErro('Escolha a categoria.')
    if (!valor_centavos) return setErro('Informe o valor, como 99,90.')
    const comum = { descricao: t.descricao.trim(), categoria: t.categoria, valor_centavos, so_caixa: soCaixa }
    if (rec) {
      if (!dia || dia > 31) return setErro('Informe um dia de 1 a 31.')
      await salvar(banco, 'recorrencias', rec.id, { ...comum, dia })
      return fechar()
    }
    if (!dataValida(t.data)) return setErro('Informe o vencimento, como 25/12/2026.')
    if (t.paga && !dataValida(t.paga)) return setErro('Complete a data em que pagou ou deixe vazio.')
    const dados = { ...comum, data: t.data, paga_em: t.paga || null, observacao: t.observacao.trim() || null }
    if (x) await salvar(banco, 'despesas', x.id, dados)
    else if (repete) await gravar(banco, async () => {
      const id = await criar(banco, 'recorrencias', { ...comum, dia: Number(t.data.slice(8)), inicio: t.data })
      // A primeira leva o que você digitou; as outras seguem o modelo.
      await salvar(banco, 'despesas', `${id}:${t.data.slice(0, 7)}`, { ...dados, recorrencia_id: id })
      await gerarRecorrentes(banco, hoje())
    })
    else await criar(banco, 'despesas', { ...dados, recorrencia_id: null })
    fechar()
  }
  return <Janela titulo={x ? 'Editar despesa' : rec ? 'Editar repetição' : 'Nova despesa'} fechar={fechar}><form noValidate onSubmit={enviar}>
    {rec && <p className="suave">Muda só os próximos meses. O que já foi criado continua igual.</p>}
    <div className="grade">
      <Campo rotulo="Descrição" maxLength={120} {...campo('descricao')} />
      <Selecao rotulo="Categoria" vazio="Escolha" valor={t.categoria} mudar={c => { campo('categoria').mudar(c); setSoCaixa(CATEGORIAS.find(k => k[0] === c)?.[1] ?? false) }} opcoes={CATEGORIAS.map(([c]) => [c, c])} />
      <Campo rotulo="Valor" antes="R$" numerico {...campo('valor')} />
      {rec ? <Campo rotulo="Dia do vencimento" numerico {...campo('dia')} /> : <><Campo rotulo="Vencimento" tipo="date" {...campo('data')} /><Campo rotulo="Paga em" tipo="date" ajuda="Deixe vazio se ainda não pagou." {...campo('paga')} /></>}
    </div>
    <label className="caixa"><input type="checkbox" checked={soCaixa} onChange={e => setSoCaixa(e.target.checked)} /> Já está no custo das peças (não desconta do lucro outra vez)</label>
    {!o && <label className="caixa"><input type="checkbox" checked={repete} onChange={e => setRepete(e.target.checked)} /> Repete todo mês</label>}
    {!rec && <Texto rotulo="Observação" max={300} linhas={2} {...campo('observacao')} />}
    {erro && <p role="alert" className="aviso ruim">{erro}</p>}
    <div className="linha-botoes"><button className="principal">Salvar</button><button type="button" onClick={fechar}>Cancelar</button>
      {x && <button type="button" className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'despesas', x.id); fechar() }}>Mover para a lixeira</button>}</div>
  </form></Janela>
}
