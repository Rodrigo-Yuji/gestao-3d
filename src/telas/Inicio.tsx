import Dexie from 'dexie'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { Banco } from '../dados/banco'
import { criarBackup, restaurarBackup } from '../dados/backup'
import { useDados } from '../dados/contexto'
import { TABELAS } from '../dados/tipos'
import { estoqueBaixo, nomeMaterial, somarSaldos } from '../dados/estoque'
import { ListaPedidos, useVendas } from './Pedidos'
import { atrasado, emAberto } from '../pedidos'
import { hoje } from '../dados/estoque'
import { quantia, reais } from '../numeros'

export function Inicio() {
  const { banco, usuario } = useDados()
  const dados = useLiveQuery(async () => ({
    materiais: await banco.materiais.toArray(),
    saldos: somarSaldos(await banco.movimentos.toArray()),
    produtos: (await banco.produtos.toArray()).filter(p => !p.excluido_em).length,
    config: await banco.configuracoes.get('padrao'),
    canais: (await banco.canais.toArray()).filter(c => !c.excluido_em && c.ativo),
  }), [banco])
  const vendas = useVendas()
  if (!dados || !vendas) return null
  const andamento = vendas.filter(v => emAberto(v.pedido) && v.pedido.etapa !== 'orcamento')
  const aReceber = vendas.reduce((t, v) => t + v.resumo.aReceber, 0)
  const atrasados = andamento.filter(v => atrasado(v.pedido, hoje())).length
  const c = dados.config
  const custos = [c?.kwh_centesimos_centavo, c?.consumo_watts, c?.desgaste_hora_centavos, c?.hora_trabalho_centavos, c?.falhas_bp, c?.imposto_bp, c?.margem_bp]
  const faltam = custos.filter(v => v == null).length
  const semTaxa = dados.canais.filter(x => x.taxa_bp == null || x.taxa_fixa_centavos == null).length
  const baixos = dados.materiais.filter(m => estoqueBaixo(m, dados.saldos.get(m.id) ?? 0))
  const cadastrados = dados.materiais.filter(m => !m.excluido_em).length
  const passos = [
    { para: '/custos', titulo: 'Preencher os custos', pronto: faltam === 0, detalhe: faltam ? `Faltam ${faltam} de ${custos.length} campos` : 'Tudo preenchido' },
    { para: '/canais', titulo: 'Definir os canais de venda', pronto: dados.canais.length > 0 && !semTaxa,
      detalhe: !dados.canais.length ? 'Nenhum canal ativo' : semTaxa ? `${semTaxa} ${semTaxa > 1 ? 'canais sem' : 'canal sem'} taxa` : `${dados.canais.length} com taxa preenchida` },
    { para: '/estoque', titulo: 'Cadastrar filamentos e insumos', pronto: cadastrados > 0, detalhe: cadastrados ? `${cadastrados} no estoque` : 'Nenhum material ainda' },
    { para: '/produtos', titulo: 'Cadastrar produtos', pronto: dados.produtos > 0, detalhe: dados.produtos ? `${dados.produtos} ${dados.produtos > 1 ? 'cadastrados' : 'cadastrado'}` : 'Nenhum produto ainda' },
  ]
  return (
    <>
      <h1>Início</h1>
      <TrazerLocal banco={banco} usuario={usuario} />
      {(andamento.length > 0 || aReceber > 0) && <section className="cartao">
        <h2>Pedidos</h2>
        <dl className="numeros">
          <div><dt>Em andamento</dt><dd>{andamento.length}</dd></div>
          <div><dt>Atrasados</dt><dd className={atrasados ? 'texto-erro' : ''}>{atrasados}</dd></div>
          <div><dt>A receber</dt><dd>{reais(aReceber)}</dd></div>
        </dl>
        <ListaPedidos vendas={andamento.slice(0, 5)} />
        <Link to="/pedidos">Ver todos os pedidos</Link>
      </section>}
      {baixos.length > 0 && <section className="cartao">
        <h2>Estoque baixo</h2>
        <ul className="lista">{baixos.map(m => (
          <li key={m.id}><Link to={`/estoque/${m.id}`}>
            <span className="cresce"><strong>{nomeMaterial(m)}</strong><small>Restam {quantia(dados.saldos.get(m.id) ?? 0, m.unidade)}, mínimo {quantia(m.minimo_mil!, m.unidade)}</small></span>
            <span aria-hidden="true">›</span></Link></li>
        ))}</ul>
      </section>}
      {passos.some(p => !p.pronto) && <section className="cartao">
        <h2>Prepare a calculadora</h2>
        <p className="suave">Estes valores vão formar o preço dos seus produtos.</p>
        <ul className="lista">
          {passos.map(p => (
            <li key={p.para}><Link to={p.para}>
              <span className={`marcador${p.pronto ? ' feito' : ''}`} aria-hidden="true">{p.pronto ? '✓' : ''}</span>
              <span className="cresce"><strong>{p.titulo}</strong><small>{p.detalhe}</small></span>
              <span aria-hidden="true">›</span>
            </Link></li>
          ))}
        </ul>
      </section>}
      {passos.every(p => p.pronto) && <section className="cartao"><h2>Tudo pronto para calcular</h2><p className="suave">Custos, canais, materiais e produtos estão cadastrados.</p><Link className="botao principal" to="/calculadora">Abrir calculadora</Link></section>}
    </>
  )
}

/** Quem usou o app antes de ter login pode levar os dados para a conta. */
function TrazerLocal({ banco, usuario }: { banco: Banco; usuario: string | null }) {
  const [ha, setHa] = useState(false)
  useEffect(() => {
    if (!usuario) return
    void (async () => {
      if (!(await Dexie.exists('gestao3d-local'))) return
      const local = new Banco('local')
      setHa((await Promise.all(TABELAS.map(t => local.tabela(t).count()))).some(Boolean))
      local.close()
    })()
  }, [usuario])
  if (!ha) return null
  async function trazer() {
    const local = new Banco('local')
    await restaurarBackup(banco, { dados: await criarBackup(local), arquivos: new Map() })
    await banco.arquivos.bulkPut((await local.arquivos.toArray()).map(a => ({ ...a, enviar: 1 as const })))
    await local.delete()
    setHa(false)
  }
  return (
    <section className="aviso">
      <p>Há dados criados neste aparelho antes do login. Ao trazer, eles substituem os valores iguais da conta.</p>
      <button onClick={trazer}>Trazer para minha conta</button>
    </section>
  )
}
