import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link, useSearchParams } from 'react-router-dom'
import { calcularCusto, precoMinimo, precoSugerido, simularVenda, type Custo, type Taxas } from '../calculo'
import { salvar } from '../dados/banco'
import { nomeVariacao, useCatalogo, variacoesVivas, type CatalogoCompleto } from '../dados/catalogo'
import { useDados } from '../dados/contexto'
import type { Canal } from '../dados/tipos'
import { lerDecimal, mostrarDecimal, porcento, reais } from '../numeros'
import { ContaCusto, EditorFicha, lerFicha, LinhaConta, RASCUNHO_VAZIO } from '../ui/ficha'
import { Campo, Segmentos, Selecao } from '../ui/pecas'

export function Calculadora() {
  const { banco } = useDados()
  const c = useCatalogo()
  const canais = useLiveQuery(async () => (await banco.canais.toArray()).filter(x => !x.excluido_em && x.ativo).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')), [banco])
  const [busca, setBusca] = useSearchParams()
  const [avulso, setAvulso] = useState(RASCUNHO_VAZIO)
  if (!c || !canais) return null
  const vivas = variacoesVivas(c)
  const v = vivas.find(x => x.id === busca.get('v'))
  const lida = v ? { ficha: v } : lerFicha(avulso)
  const custo = 'erro' in lida ? null : calcularCusto(lida.ficha, c)
  return (
    <>
      <h1>Calculadora de preço</h1>
      <section className="cartao">
        <Selecao rotulo="Produto" valor={v?.id ?? ''} vazio="Cálculo avulso, sem cadastrar" mudar={id => setBusca(id ? { v: id } : {}, { replace: true })}
          opcoes={vivas.map((x): [string, string] => [x.id, nomeVariacao(x, c)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))} />
        {v && <Link to={`/variacoes/${v.id}`}>Editar ficha técnica</Link>}
      </section>
      {!v && <EditorFicha valor={avulso} mudar={setAvulso} catalogo={c} />}
      {'erro' in lida && <p className="aviso">{lida.erro}</p>}
      {custo && (canais.length
        ? <Precos key={v?.id ?? 'avulso'} custo={custo} catalogo={c} canais={canais} variacao={v} />
        : <section className="cartao"><h2>Falta o canal de venda</h2><p>Cadastre pelo menos um canal para calcular o preço.</p><Link className="botao principal" to="/canais">Abrir canais</Link></section>)}
    </>
  )
}

const ERRO_100 = 'Taxa, imposto e margem somam 100% ou mais. Assim nenhum preço cobre o custo. Reduza a margem ou confira as taxas.'

function taxasDe(canal: Canal | undefined, imposto_bp: number): Taxas | null {
  if (!canal || canal.taxa_bp == null || canal.taxa_fixa_centavos == null) return null
  return { taxa_bp: canal.taxa_bp, taxa_fixa_centavos: canal.taxa_fixa_centavos, taxa_fixa_por_unidade: canal.taxa_fixa_por_unidade ?? false, imposto_bp }
}

function Precos({ custo, catalogo: c, canais, variacao }: { custo: Custo; catalogo: CatalogoCompleto; canais: Canal[]; variacao?: { id: string; preco_centavos: number | null } }) {
  const { banco } = useDados()
  const [canalId, setCanalId] = useState(() => (canais.find(x => taxasDe(x, 0)) ?? canais[0]).id)
  const [modo, setModo] = useState<'margem' | 'preco'>('margem')
  const [tMargem, setMargem] = useState(mostrarDecimal(c.config?.margem_bp, 2))
  const [tPreco, setPreco] = useState(mostrarDecimal(variacao?.preco_centavos, 2))
  const [tQtd, setQtd] = useState('1')
  const [tDesc, setDesc] = useState('')
  const [salvo, setSalvo] = useState<number | null>(null)

  const canal = canais.find(x => x.id === canalId) ?? canais[0]
  const imposto_bp = c.config?.imposto_bp ?? 0
  const taxas = taxasDe(canal, imposto_bp)
  const margem = lerDecimal(tMargem, 2), digitado = lerDecimal(tPreco, 2), qtd = lerDecimal(tQtd, 0), desc = lerDecimal(tDesc, 2) ?? (tDesc.trim() ? undefined : 0)
  const erros = {
    margem: modo === 'margem' && margem == null ? 'Informe a margem, como 30.' : undefined,
    preco: modo === 'preco' && !digitado ? 'Informe o preço, como 49,90.' : undefined,
    qtd: !qtd || qtd > 100_000 ? 'Informe um número inteiro a partir de 1.' : undefined,
    desc: desc === undefined || desc > 10_000 ? 'Informe de 0 a 100.' : undefined,
  }
  const valido = !Object.values(erros).some(Boolean)
  const quantidade = qtd || 1, desconto = desc ?? 0

  const precoEm = (t: Taxas, q: number) => (modo === 'preco' ? (digitado ?? null) : precoSugerido(custo.total, t, margem ?? 0, q))
  const preco = valido && taxas ? precoEm(taxas, quantidade) : null
  const venda = preco != null && taxas ? simularVenda(custo.total, taxas, preco, quantidade, desconto) : null
  const minimo = taxas ? precoMinimo(custo.total, taxas, quantidade) : null
  const porHora = (min: number) => (venda && min ? reais(venda.lucro / ((min * quantidade) / 60)) : null)

  return (
    <>
      <section className="cartao">
        <Segmentos rotulo="Como calcular" valor={modo} mudar={setModo} opcoes={[['margem', 'Descobrir o preço'], ['preco', 'Já tenho o preço']]} />
        <div className="grade">
          <Selecao rotulo="Canal" valor={canal.id} mudar={setCanalId} opcoes={canais.map(x => [x.id, x.nome])} />
          {modo === 'margem' ? <Campo rotulo="Margem desejada" depois="%" numerico valor={tMargem} mudar={setMargem} erro={erros.margem} />
            : <Campo rotulo="Preço de venda" antes="R$" numerico valor={tPreco} mudar={setPreco} erro={erros.preco} />}
          <Campo rotulo="Quantidade" numerico valor={tQtd} mudar={setQtd} erro={erros.qtd} />
          <Campo rotulo="Desconto" depois="%" numerico valor={tDesc} mudar={setDesc} erro={erros.desc} placeholder="0" />
        </div>
      </section>

      {!taxas && <p className="aviso">Preencha a taxa de {canal.nome} em <Link to="/canais">Canais</Link>. Se não houver taxa, digite 0.</p>}
      {c.config?.imposto_bp == null && <p className="aviso">O imposto não foi preenchido em <Link to="/custos">Custos</Link> e está contando como zero.</p>}
      {custo.faltando.length > 0 && <p className="aviso">O custo real é maior que o calculado. Falta: {custo.faltando.join(', ')}.</p>}
      {valido && taxas && preco == null && <p role="alert" className="aviso ruim">{ERRO_100}</p>}

      {venda && preco != null && taxas && <>
        <section className="cartao" aria-live="polite">
          <h2>{modo === 'margem' ? 'Preço sugerido' : 'Resultado'}{quantidade > 1 && ', por unidade'}</h2>
          <p className="destaque">{reais(preco)}{desconto > 0 && <small> com desconto: {reais(venda.unitario)}</small>}</p>
          {venda.lucro < 0 && <p className="aviso ruim">Este preço dá prejuízo.</p>}
          <dl className="numeros">
            <div><dt>Lucro{quantidade > 1 && ' do pedido'}</dt><dd>{reais(venda.lucro)}</dd></div>
            <div><dt>Margem</dt><dd>{venda.margem == null ? 'Sem venda' : porcento(venda.margem)}</dd></div>
            <div><dt>Preço mínimo sem prejuízo</dt><dd>{minimo == null ? 'Impossível' : reais(minimo)}</dd></div>
            {porHora(custo.impressao_min) && <div><dt>Lucro por hora de impressão</dt><dd>{porHora(custo.impressao_min)}</dd></div>}
            {porHora(custo.trabalho_min) && <div><dt>Lucro por hora de trabalho</dt><dd>{porHora(custo.trabalho_min)}</dd></div>}
          </dl>
          <p className="suave">Sua mão de obra já está paga dentro do custo. O lucro é o que sobra além dela.</p>
          {variacao && <div className="barra-salvar">
            <button className="principal" disabled={variacao.preco_centavos === preco} onClick={async () => { await salvar(banco, 'variacoes', variacao.id, { preco_centavos: preco }); setSalvo(preco) }}>Usar {reais(preco)} no produto</button>
            <span role="status">{salvo === preco && 'Preço salvo.'}</span>
          </div>}
        </section>

        <section className="cartao">
          <h2>Conta aberta</h2>
          <ContaCusto custo={{ ...custo, faltando: [] }} catalogo={c} />
          <h3>{quantidade > 1 ? `Venda de ${quantidade} unidades` : 'Venda'}</h3>
          <dl className="conta">
            <LinhaConta nome="Cliente paga" detalhe={quantidade > 1 ? `${quantidade} x ${reais(venda.unitario)}` : undefined} valor={venda.receita} />
            <LinhaConta nome="Custo total" detalhe={quantidade > 1 ? `${quantidade} x ${reais(custo.total)}` : undefined} valor={-venda.custo} />
            <LinhaConta nome={`Taxa de ${canal.nome}`} detalhe={`${mostrarDecimal(taxas.taxa_bp, 2, 0)}%`} valor={-venda.taxa} />
            <LinhaConta nome="Taxa fixa" detalhe={taxas.taxa_fixa_por_unidade ? 'por unidade' : 'por venda'} valor={-venda.fixa} />
            <LinhaConta nome="Impostos" detalhe={`${mostrarDecimal(imposto_bp, 2, 0)}%`} valor={-venda.imposto} />
            <LinhaConta forte nome="Lucro" valor={venda.lucro} />
          </dl>
          <p className="suave">Os centavos são arredondados só no fim, então a soma das linhas pode diferir em R$ 0,01.</p>
        </section>
      </>}

      {valido && <Tabela titulo="Comparar canais" primeira="Canal" linhas={canais.map(x => {
        const t = taxasDe(x, imposto_bp)
        if (!t) return { id: x.id, nome: x.nome, aviso: 'Taxa não preenchida' }
        const p = precoEm(t, quantidade)
        return p == null ? { id: x.id, nome: x.nome, aviso: 'Porcentagens somam 100% ou mais' }
          : { id: x.id, nome: x.nome, preco: p, venda: simularVenda(custo.total, t, p, quantidade, desconto), minimo: precoMinimo(custo.total, t, quantidade) }
      })} />}
      {venda && preco != null && taxas && <Tabela titulo="Simular quantidade" primeira="Quantidade" nota={`Mantendo ${reais(preco)} por unidade${desconto ? ', com o desconto' : ''}.`}
        linhas={[...new Set([1, 5, 10, 20, 50, quantidade])].sort((a, b) => a - b).map(q => ({
          id: String(q), nome: String(q), preco, venda: simularVenda(custo.total, taxas, preco, q, desconto), minimo: precoMinimo(custo.total, taxas, q),
        }))} />}
    </>
  )
}

interface LinhaTabela { id: string; nome: string; aviso?: string; preco?: number; venda?: ReturnType<typeof simularVenda>; minimo?: number | null }

function Tabela({ titulo, primeira, nota, linhas }: { titulo: string; primeira: string; nota?: string; linhas: LinhaTabela[] }) {
  return (
    <section className="cartao">
      <h2>{titulo}</h2>
      {nota && <p className="suave">{nota}</p>}
      <div className="rolagem" tabIndex={0} role="region" aria-label={titulo}><table>
        <thead><tr><th>{primeira}</th><th>Preço</th><th>Lucro</th><th>Margem</th><th>Mínimo</th></tr></thead>
        <tbody>{linhas.map(l => <tr key={l.id}><th scope="row">{l.nome}</th>
          {l.venda ? <><td>{reais(l.venda.unitario)}</td><td className={l.venda.lucro < 0 ? 'texto-erro' : ''}>{reais(l.venda.lucro)}</td><td>{l.venda.margem == null ? '' : porcento(l.venda.margem)}</td><td>{l.minimo == null ? '' : reais(l.minimo)}</td></>
            : <td colSpan={4} className="aviso-tabela">{l.aviso}</td>}</tr>)}</tbody>
      </table></div>
    </section>
  )
}
