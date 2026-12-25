import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDados } from '../dados/contexto'
import { descrever } from '../dados/historico'
import type { Historico as Registro } from '../dados/tipos'
import { Selecao, Voltar } from '../ui/pecas'

const ACOES = { criou: 'Criado', alterou: 'Alterado', excluiu: 'Movido para a lixeira', restaurou: 'Restaurado' }

function Lista({ registros }: { registros: Registro[] }) {
  const [quantos, setQuantos] = useState(10)
  if (!registros.length) return <p className="suave">Nenhuma alteração registrada ainda.</p>
  return <>
    <ul className="lista">{registros.slice(0, quantos).map(h => <li key={h.id} className="linha historico"><span className="cresce">
      <strong>{h.rotulo}</strong>
      <small>{ACOES[h.acao]} em {new Date(h.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small>
      {h.mudancas.map(m => <span key={m.campo}>{descrever(h, m)}</span>)}
    </span></li>)}</ul>
    {registros.length > quantos && <button type="button" onClick={() => setQuantos(quantos + 30)}>Mostrar mais</button>}
  </>
}

const recentes = (l: Registro[]) => l.sort((a, b) => b.em - a.em || (a.id < b.id ? 1 : -1))

/** Alterações de um pedido (com itens e pagamentos), de um preço ou dos custos. */
export function HistoricoDe({ id }: { id: string }) {
  const { banco } = useDados()
  const l = useLiveQuery(async () => recentes(await banco.historico.where('grupo_id').equals(id).toArray()), [banco, id])
  if (!l?.length) return null
  return <section className="cartao"><details><summary>Histórico de alterações ({l.length})</summary><Lista registros={l} /></details></section>
}

const TIPOS: [string, string][] = [['pedidos', 'Pedidos'], ['precos', 'Preços, custos e taxas']]
export function Historico() {
  const { banco } = useDados()
  const [tipo, setTipo] = useState('')
  const l = useLiveQuery(async () => recentes(await banco.historico.toArray()), [banco])
  if (!l) return null
  const dePedido = (h: Registro) => ['pedidos', 'itens_pedido', 'pagamentos'].includes(h.tabela)
  return <>
    <Voltar para="/mais">Mais</Voltar>
    <h1>Histórico de alterações</h1>
    <p className="suave">Mudanças em pedidos, preços, custos e taxas. Dados pessoais aparecem só como “alterado”.</p>
    <section className="cartao">
      <Selecao rotulo="Mostrar" vazio="Tudo" valor={tipo} mudar={setTipo} opcoes={TIPOS} />
      <Lista key={tipo} registros={l.filter(h => !tipo || dePedido(h) === (tipo === 'pedidos'))} />
    </section>
  </>
}
