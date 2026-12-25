import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { dataBR, reais } from '../numeros'
import { resumir } from '../pedidos'
import { Voltar } from '../ui/pecas'
import { usePedido } from './Pedido'

/** Folha para imprimir ou salvar em PDF pelo próprio navegador. */
export function Orcamento() {
  const { id = '' } = useParams()
  const d = usePedido(id)
  const p = d?.pedido
  const titulo = p && `${p.etapa === 'orcamento' ? 'Orçamento' : 'Pedido'} ${p.numero}`
  useEffect(() => {
    if (!titulo) return
    const antes = document.title
    document.title = titulo // vira o nome do PDF
    return () => { document.title = antes }
  }, [titulo])
  if (!d) return null
  if (!p || p.excluido_em) return <><Voltar para="/pedidos">Pedidos</Voltar><p>Este pedido não existe ou está na lixeira.</p></>
  const r = resumir(p, d.itens, [])
  return (
    <>
      <div className="nao-imprimir">
        <Voltar para={`/pedidos/${id}`}>{titulo}</Voltar>
        <p className="suave">Na janela que abrir, escolha “Salvar como PDF” como destino.</p>
        <p><button className="principal" onClick={() => print()}>Imprimir ou salvar PDF</button></p>
      </div>
      <article className="cartao folha">
        <div className="titulo"><div><strong>{d.negocio?.negocio_nome}</strong><br /><small>{d.negocio?.negocio_contato}</small></div><div><h1>{titulo}</h1><small>{dataBR(p.data)}</small></div></div>
        {d.cliente && !d.cliente.anonimizado && <p>Cliente: <strong>{d.cliente.nome}</strong></p>}
        <div className="rolagem"><table>
          <thead><tr><th>Item</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead>
          <tbody>{d.itens.map(i => <tr key={i.id}><th scope="row">{i.descricao}</th><td>{i.quantidade}</td><td>{reais(i.preco_centavos)}</td><td>{reais(i.preco_centavos * i.quantidade)}</td></tr>)}</tbody>
        </table></div>
        <dl className="conta">
          {r.desconto > 0 && <div><dt>Desconto</dt><dd>{reais(-r.desconto)}</dd></div>}
          {p.frete_centavos > 0 && <div><dt>Frete</dt><dd>{reais(p.frete_centavos)}</dd></div>}
          <div className="conta-total"><dt>Total</dt><dd>{reais(r.total)}</dd></div>
        </dl>
        {p.prazo && <p>Prazo de entrega: {dataBR(p.prazo)}</p>}
        {p.validade && p.etapa === 'orcamento' && <p>Válido até {dataBR(p.validade)}</p>}
      </article>
    </>
  )
}
