import Dexie from 'dexie'
import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { Banco } from '../dados/banco'
import { criarBackup, restaurarBackup } from '../dados/backup'
import { useDados } from '../dados/contexto'

export function Inicio() {
  const { banco, usuario } = useDados()
  const dados = useLiveQuery(async () => ({
    config: await banco.configuracoes.get('padrao'),
    canais: (await banco.canais.toArray()).filter(c => !c.excluido_em && c.ativo),
  }), [banco])
  if (!dados) return null
  const c = dados.config
  const custos = [c?.kwh_centesimos_centavo, c?.consumo_watts, c?.desgaste_hora_centavos, c?.hora_trabalho_centavos, c?.falhas_bp, c?.imposto_bp, c?.margem_bp]
  const faltam = custos.filter(v => v == null).length
  const semTaxa = dados.canais.filter(x => x.taxa_bp == null || x.taxa_fixa_centavos == null).length
  const passos = [
    { para: '/custos', titulo: 'Preencher os custos', pronto: faltam === 0, detalhe: faltam ? `Faltam ${faltam} de ${custos.length} campos` : 'Tudo preenchido' },
    { para: '/canais', titulo: 'Definir os canais de venda', pronto: dados.canais.length > 0 && !semTaxa,
      detalhe: !dados.canais.length ? 'Nenhum canal ativo' : semTaxa ? `${semTaxa} ${semTaxa > 1 ? 'canais sem' : 'canal sem'} taxa` : `${dados.canais.length} com taxa preenchida` },
  ]
  return (
    <>
      <h1>Início</h1>
      <TrazerLocal banco={banco} usuario={usuario} />
      <section className="cartao">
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
      </section>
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
      setHa((await local.configuracoes.count()) + (await local.canais.count()) > 0)
      local.close()
    })()
  }, [usuario])
  if (!ha) return null
  async function trazer() {
    const local = new Banco('local')
    await restaurarBackup(banco, await criarBackup(local))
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
