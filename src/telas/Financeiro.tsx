import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { salvar } from '../dados/banco'
import { useCatalogo } from '../dados/catalogo'
import { useDados } from '../dados/contexto'
import { hoje, nomeMaterial } from '../dados/estoque'
import type { Meta } from '../dados/tipos'
import { vivos } from '../dados/vendas'
import { csv, xlsx, type Aba, type Celula } from '../exportar'
import { anterior, AVULSO, calcular, mesDe, ranking, situacao, type Base, type Filtro, type Posicao, type Resultado } from '../financeiro'
import { dataBR, dataValida, lerDecimal, mostrarDecimal, nomeMes, porcento, reais } from '../numeros'
import { nomeEtapa } from '../pedidos'
import { baixarBlob, imprimir } from '../ui/android'
import { LinhaConta } from '../ui/ficha'
import { Campo, Janela, Segmentos, Selecao } from '../ui/pecas'
import { Despesas } from './Despesas'
import { useVendas } from './Pedidos'

export function Financeiro() {
  const [aba, setAba] = useState<'resumo' | 'despesas'>('resumo')
  return <>
    <h1>Financeiro</h1>
    <div className="nao-imprimir"><Segmentos rotulo="Parte" valor={aba} mudar={setAba} opcoes={[['resumo', 'Resumo'], ['despesas', 'Despesas']]} /></div>
    {aba === 'resumo' ? <ResumoFinanceiro /> : <Despesas />}
  </>
}

type Periodo = 'mes' | 'passado' | 'tres' | 'ano' | 'livre'
const emOrdem = (l: [string, string][]) => l.sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))

function ResumoFinanceiro() {
  const { banco } = useDados()
  const vendas = useVendas(), c = useCatalogo()
  const d = useLiveQuery(async () => ({
    despesas: vivos(await banco.despesas.toArray()), movimentos: vivos(await banco.movimentos.toArray()), producoes: vivos(await banco.producoes.toArray()), prontos: vivos(await banco.prontos.toArray()),
    metas: vivos(await banco.metas.toArray()), canais: await banco.canais.toArray(), clientes: vivos(await banco.clientes.toArray()), negocio: (await banco.configuracoes.get('padrao'))?.negocio_nome,
  }), [banco])
  const [periodo, setPeriodo] = useState<Periodo>('mes')
  const [f, setF] = useState<Filtro>({ ...mesDe(hoje()), cliente: '', canal: '', produto: '' })
  // O que está sendo digitado. O filtro só muda com data completa.
  const [livre, setLivre] = useState({ de: f.de, ate: f.ate })
  const [meta, setMeta] = useState(false)
  const base = useMemo<Base | null>(() => vendas && c && d ? { ...d, vendas, produtoDe: new Map([...c.variacoes.values()].map(v => [v.id, v.produto_id])) } : null, [vendas, c, d])
  if (!base || !c || !d || !vendas) return null

  function escolher(p: Periodo) {
    setPeriodo(p)
    const h = hoje()
    const datas = p === 'mes' ? mesDe(h) : p === 'passado' ? mesDe(h, -1) : p === 'tres' ? { de: mesDe(h, -2).de, ate: mesDe(h).ate } : p === 'ano' ? { de: `${h.slice(0, 4)}-01-01`, ate: `${h.slice(0, 4)}-12-31` } : null
    if (datas) setF(a => ({ ...a, ...datas }))
    else setLivre({ de: f.de, ate: f.ate })
  }
  const digitar = (k: 'de' | 'ate') => (v: string) => { setLivre(a => ({ ...a, [k]: v })); if (dataValida(v)) setF(a => ({ ...a, [k]: v })) }
  const invalido = !f.de || !f.ate || f.de > f.ate, passado = invalido ? f : anterior(f)
  const r = calcular(base, f), antes = calcular(base, { ...f, ...passado }), agora = situacao(vendas, hoje())
  const unicoMes = !invalido && f.de === mesDe(f.de).de && f.ate === mesDe(f.de).ate, ym = f.de.slice(0, 7)
  // Sem meta neste mês, vale a última que você definiu.
  const metaDoMes = d.metas.filter(m => m.id <= ym).sort((a, b) => b.id.localeCompare(a.id))[0]
  const nomeProduto = (id: string) => (id === AVULSO ? 'Itens avulsos' : (c.produtos.get(id)?.nome ?? 'Produto'))
  const posicoes = ranking(r.linhas)
  const canais = emOrdem([...new Map(vendas.filter(v => v.pedido.canal_id).map(v => [v.pedido.canal_id!, d.canais.find(x => x.id === v.pedido.canal_id)?.nome ?? v.pedido.canal_nome ?? 'Canal']))])
  const vencidas = d.despesas.filter(x => !x.paga_em && x.data <= hoje()).reduce((t, x) => t + x.valor_centavos, 0)
  const liquido = (x: Resultado) => x.geral?.lucroLiquido ?? x.lucroPedidos, lucro = liquido(r)
  const meses = Array.from({ length: 6 }, (_, i) => mesDe(hoje(), i - 5)).map(m => ({ ...m, r: calcular(base, { ...f, ...m }) }))
  const titulo = `Período de ${dataBR(f.de)} a ${dataBR(f.ate)}`, arquivo = `financeiro-${f.de}-a-${f.ate}`
  const abas = () => planilhas(r, base, f, titulo, nomeProduto, id => { const m = c.materiais.get(id); return m ? nomeMaterial(m) : 'Material' })
  return <>
    <section className="cartao nao-imprimir">
      <div className="grade">
        <Selecao rotulo="Período" valor={periodo} mudar={p => escolher(p as Periodo)} opcoes={[['mes', 'Este mês'], ['passado', 'Mês passado'], ['tres', 'Últimos 3 meses'], ['ano', 'Este ano'], ['livre', 'Escolher datas']]} />
        {periodo === 'livre' && <><Campo rotulo="De" tipo="date" valor={livre.de} mudar={digitar('de')} /><Campo rotulo="Até" tipo="date" valor={livre.ate} mudar={digitar('ate')} erro={invalido ? 'O fim precisa vir depois do início.' : undefined} /></>}
        <Selecao rotulo="Produto" vazio="Todos" valor={f.produto} mudar={produto => setF({ ...f, produto })} opcoes={[...emOrdem(vivos([...c.produtos.values()]).map(p => [p.id, p.nome])), [AVULSO, 'Itens avulsos']]} />
        <Selecao rotulo="Cliente" vazio="Todos" valor={f.cliente} mudar={cliente => setF({ ...f, cliente })} opcoes={emOrdem(d.clientes.map(x => [x.id, x.nome]))} />
        <Selecao rotulo="Canal" vazio="Todos" valor={f.canal} mudar={canal => setF({ ...f, canal })} opcoes={canais} />
      </div>
    </section>
    <p className="so-impresso">{d.negocio && <><strong>{d.negocio}</strong><br /></>}{[titulo, f.produto && nomeProduto(f.produto), f.cliente && d.clientes.find(x => x.id === f.cliente)?.nome, f.canal && canais.find(x => x[0] === f.canal)?.[1]].filter(Boolean).join(', ')}</p>

    {!invalido && <>
      <section className="cartao">
        <h2>Vendas</h2>
        <dl className="numeros">
          <Numero nome="Faturamento" valor={r.faturamento} antes={antes.faturamento} />
          <Numero nome={r.geral ? 'Lucro líquido' : 'Lucro dos pedidos'} valor={lucro} antes={liquido(antes)} />
          <div><dt>Margem</dt><dd>{r.faturamento ? porcento(lucro / r.faturamento) : 'Sem venda'}</dd></div>
          <div><dt>Ticket médio</dt><dd>{r.ticket == null ? 'Sem venda' : reais(r.ticket)}</dd></div>
          <div><dt>Pedidos</dt><dd>{r.pedidos.length}</dd></div>
          <div><dt>Sua mão de obra</dt><dd>{reais(r.maoDeObra)}</dd></div>
        </dl>
        <p className="suave">A venda conta no dia em que o cliente aceitou. Sua mão de obra já foi descontada do lucro. A comparação é com {dataBR(passado.de)} a {dataBR(passado.ate)}.</p>
        <dl className="numeros">
          <div><dt>A receber hoje</dt><dd>{reais(agora.aReceber)}</dd></div>
          <div><dt>Pedidos atrasados</dt><dd className={agora.atrasados ? 'texto-erro' : ''}>{agora.atrasados}</dd></div>
          <div><dt>Contas vencidas ou de hoje</dt><dd className={vencidas ? 'texto-erro' : ''}>{reais(vencidas)}</dd></div>
        </dl>
      </section>

      {unicoMes && r.geral && <section className="cartao">
        <div className="titulo"><h2>Meta de {nomeMes(ym)}</h2><button className="nao-imprimir" onClick={() => setMeta(true)}>{metaDoMes ? 'Mudar meta' : 'Definir meta'}</button></div>
        {metaDoMes?.faturamento_centavos || metaDoMes?.lucro_centavos ? <>
          <Progresso nome="Faturamento" valor={r.faturamento} meta={metaDoMes.faturamento_centavos} />
          <Progresso nome="Lucro líquido" valor={lucro} meta={metaDoMes.lucro_centavos} />
        </> : <p className="suave">Defina quanto quer vender ou lucrar no mês.</p>}
      </section>}

      {r.geral && <section className="cartao">
        <h2>Do faturamento ao lucro</h2>
        <dl className="conta">
          <LinhaConta nome="Lucro bruto dos pedidos" detalhe="já sem material, energia, desgaste, mão de obra, taxas, impostos e perdas de cada pedido" valor={r.lucroPedidos} />
          <LinhaConta nome="Despesas do negócio" detalhe="as que não estão no custo das peças" valor={-r.geral.despesas} />
          <LinhaConta nome="Perdas fora de pedidos" valor={-r.geral.perdas} />
          <LinhaConta nome="Pedidos cancelados" detalhe="peças impressas que não foram guardadas" valor={-r.geral.cancelados} />
          <LinhaConta forte nome="Lucro líquido" valor={r.geral.lucroLiquido} />
        </dl>
      </section>}

      {r.caixa && <section className="cartao">
        <h2>Caixa</h2>
        <dl className="conta">
          <LinhaConta nome="Recebido dos clientes" detalhe="já sem devoluções" valor={r.caixa.recebido} />
          <LinhaConta nome="Taxas dos canais" detalhe="calculadas sobre o que entrou" valor={-r.caixa.taxas} />
          <LinhaConta nome="Fretes pagos" detalhe="de pedidos entregues" valor={-r.caixa.fretes} />
          {r.caixa.compras != null && <LinhaConta nome="Compras de material" valor={-r.caixa.compras} />}
          {r.caixa.despesas != null && <LinhaConta nome="Despesas pagas" valor={-r.caixa.despesas} />}
          {r.caixa.saldo != null && <LinhaConta forte nome="Saldo do período" valor={r.caixa.saldo} />}
        </dl>
        <p className="suave">É normal o caixa ser diferente do lucro: um rolo comprado hoje sai do caixa agora, mas só pesa no lucro quando vira peça.</p>
      </section>}

      {posicoes.length > 0 && !f.produto && <>
        <Ranking titulo="Mais vendidos" lista={[...posicoes].sort((a, b) => b.pecas - a.pecas)} nome={nomeProduto} />
        <Ranking titulo="Mais lucrativos" lista={[...posicoes].sort((a, b) => b.lucro - a.lucro)} nome={nomeProduto} />
      </>}

      <section className="cartao">
        <h2>Últimos 6 meses</h2>
        <div className="rolagem" tabIndex={0} role="region" aria-label="Últimos 6 meses"><table>
          <thead><tr><th>Mês</th><th>Faturamento</th><th>Lucro</th><th>Pedidos</th></tr></thead>
          <tbody>{meses.map(m => <tr key={m.de}><th scope="row">{nomeMes(m.de.slice(0, 7))}</th><td>{reais(m.r.faturamento)}</td><td className={liquido(m.r) < 0 ? 'texto-erro' : ''}>{reais(liquido(m.r))}</td><td>{m.r.pedidos.length}</td></tr>)}</tbody>
        </table></div>
      </section>

      {r.pedidos.length > 0 && <section className="cartao">
        <h2>Pedidos do período</h2>
        <div className="rolagem" tabIndex={0} role="region" aria-label="Pedidos do período"><table>
          <thead><tr><th>Pedido</th><th>Aceito em</th><th>Faturamento</th><th>Lucro</th></tr></thead>
          <tbody>{r.pedidos.map(v => { const ls = r.linhas.filter(l => l.venda === v), l = ls.reduce((t, x) => t + x.lucro, 0); return <tr key={v.pedido.id}><th scope="row"><Link to={`/pedidos/${v.pedido.id}`}>{v.pedido.numero}. {v.cliente?.nome ?? 'Sem cliente'}</Link></th><td>{dataBR(v.pedido.aceito_em!)}</td><td>{reais(ls.reduce((t, x) => t + x.faturamento, 0))}</td><td className={l < 0 ? 'texto-erro' : ''}>{reais(l)}</td></tr> })}</tbody>
        </table></div>
      </section>}

      <section className="cartao nao-imprimir">
        <h2>Levar para fora do app</h2>
        <div className="linha-botoes">
          <button onClick={() => baixarBlob(new Blob([xlsx(abas())], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${arquivo}.xlsx`)}>Baixar Excel</button>
          <button onClick={() => baixarBlob(new Blob([csv(abas()[1])], { type: 'text/csv;charset=utf-8' }), `${arquivo}.csv`)}>Baixar CSV dos itens</button>
          <button onClick={() => imprimir(arquivo)}>Imprimir ou salvar PDF</button>
        </div>
      </section>
    </>}
    {meta && <DefinirMeta mes={ym} atual={metaDoMes} fechar={() => setMeta(false)} />}
  </>
}

function Numero({ nome, valor, antes }: { nome: string; valor: number; antes: number }) {
  const d = valor - antes
  return <div><dt>{nome}</dt><dd className={valor < 0 ? 'texto-erro' : ''}>{reais(valor)}</dd><dd className="comparacao">{Math.round(d) === 0 ? 'Igual ao anterior' : `${reais(Math.abs(d))} a ${d > 0 ? 'mais' : 'menos'} que antes`}</dd></div>
}

function Progresso({ nome, valor, meta }: { nome: string; valor: number; meta: number | null }) {
  if (!meta) return null
  const falta = meta - valor
  return <div className="progresso"><div><span>{nome}</span><span>{reais(valor)} de {reais(meta)}</span></div><progress aria-label={nome} max={meta} value={Math.max(0, Math.min(valor, meta))} /><small>{falta > 0 ? `Faltam ${reais(falta)}` : 'Meta batida'} ({porcento(Math.max(0, valor) / meta)})</small></div>
}

function Ranking({ titulo, lista, nome }: { titulo: string; lista: Posicao[]; nome: (id: string) => string }) {
  return <section className="cartao"><h2>{titulo}</h2><div className="rolagem" tabIndex={0} role="region" aria-label={titulo}><table>
    <thead><tr><th>Produto</th><th>Peças</th><th>Faturamento</th><th>Lucro</th></tr></thead>
    <tbody>{lista.slice(0, 5).map(p => <tr key={p.produto}><th scope="row">{nome(p.produto)}</th><td>{p.pecas}</td><td>{reais(p.faturamento)}</td><td className={p.lucro < 0 ? 'texto-erro' : ''}>{reais(p.lucro)}</td></tr>)}</tbody>
  </table></div></section>
}

function DefinirMeta({ mes, atual, fechar }: { mes: string; atual?: Meta; fechar: () => void }) {
  const { banco } = useDados()
  const [fat, setFat] = useState(mostrarDecimal(atual?.faturamento_centavos, 2)), [luc, setLuc] = useState(mostrarDecimal(atual?.lucro_centavos, 2)), [erro, setErro] = useState('')
  return <Janela titulo={`Meta de ${nomeMes(mes)}`} fechar={fechar}><form noValidate onSubmit={async e => {
    e.preventDefault()
    const faturamento_centavos = lerDecimal(fat, 2), lucro_centavos = lerDecimal(luc, 2)
    if (faturamento_centavos === undefined || lucro_centavos === undefined) return setErro('Digite valores como 3.000,00.')
    await salvar(banco, 'metas', mes, { faturamento_centavos, lucro_centavos })
    fechar()
  }}>
    <Campo rotulo="Faturamento" antes="R$" numerico valor={fat} mudar={setFat} />
    <Campo rotulo="Lucro líquido" antes="R$" numerico valor={luc} mudar={setLuc} ajuda="Vale também para os próximos meses, até você mudar." />
    {erro && <p role="alert" className="aviso ruim">{erro}</p>}
    <div className="linha-botoes"><button className="principal">Salvar meta</button><button type="button" onClick={fechar}>Cancelar</button></div>
  </form></Janela>
}

export function planilhas(r: Resultado, b: Base, f: Filtro, titulo: string, nomeProduto: (id: string) => string, material: (id: string) => string): Aba[] {
  const v = (centavos: number): Celula => ({ centavos }), dentro = (d: string | null) => !!d && d >= f.de && d <= f.ate
  const linha = (nome: string, x: number | null | undefined): Celula[][] => (x == null ? [] : [[nome, v(x)]])
  const abas: Aba[] = [
    { nome: 'Resumo', titulos: [titulo, 'Valor'], linhas: [
      ...linha('Faturamento', r.faturamento), ...linha('Lucro bruto dos pedidos', r.lucroPedidos), ...linha('Despesas do negócio', r.geral?.despesas), ...linha('Perdas fora de pedidos', r.geral?.perdas),
      ...linha('Pedidos cancelados', r.geral?.cancelados), ...linha('Lucro líquido', r.geral?.lucroLiquido), ...linha('Sua mão de obra (já descontada)', r.maoDeObra), ...linha('Ticket médio', r.ticket), ['Pedidos', r.pedidos.length],
      ...linha('Recebido dos clientes', r.caixa?.recebido), ...linha('Taxas dos canais', r.caixa?.taxas), ...linha('Fretes pagos', r.caixa?.fretes), ...linha('Compras de material', r.caixa?.compras), ...linha('Despesas pagas', r.caixa?.despesas), ...linha('Saldo do caixa', r.caixa?.saldo),
    ] },
    { nome: 'Itens vendidos', titulos: ['Pedido', 'Aceito em', 'Cliente', 'Canal', 'Etapa', 'Produto', 'Item', 'Quantidade', 'Preço unitário', 'Faturamento', 'Lucro'],
      linhas: r.linhas.map(l => [l.venda.pedido.numero, dataBR(l.venda.pedido.aceito_em!), l.venda.cliente?.nome ?? '', l.venda.pedido.canal_nome ?? '', nomeEtapa(l.venda.pedido.etapa), nomeProduto(l.produto), l.item.descricao, l.item.quantidade, v(l.item.preco_centavos), v(l.faturamento), v(l.lucro)]) },
  ]
  if (r.caixa) abas.push({ nome: 'Pagamentos', titulos: ['Data', 'Pedido', 'Cliente', 'Forma', 'Valor', 'Observação'],
    linhas: b.vendas.filter(x => (!f.cliente || x.pedido.cliente_id === f.cliente) && (!f.canal || x.pedido.canal_id === f.canal)).flatMap(x => x.pagamentos.filter(p => dentro(p.data)).map(p => [dataBR(p.data), x.pedido.numero, x.cliente?.nome ?? '', p.forma, v(p.tipo === 'recebido' ? p.valor_centavos : -p.valor_centavos), p.observacao])) })
  if (r.geral) abas.push(
    { nome: 'Despesas', titulos: ['Vencimento', 'Paga em', 'Descrição', 'Categoria', 'Valor', 'Desconta do lucro'], linhas: b.despesas.filter(d => dentro(d.data) || dentro(d.paga_em)).map(d => [dataBR(d.data), d.paga_em && dataBR(d.paga_em), d.descricao, d.categoria, v(d.valor_centavos), d.so_caixa ? 'Não' : 'Sim']) },
    { nome: 'Compras de material', titulos: ['Data', 'Material', 'Quantidade', 'Valor'], linhas: b.movimentos.filter(m => m.tipo === 'compra' && dentro(m.data)).map(m => [dataBR(m.data), material(m.material_id), m.quantidade_mil / 1000, v(m.valor_centavos ?? 0)]) })
  return abas
}
