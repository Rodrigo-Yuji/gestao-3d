import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { restaurarDaLixeira } from '../dados/banco'
import { criarBackup, lerBackup, restaurarBackup, type Backup } from '../dados/backup'
import { useDados } from '../dados/contexto'
import { useInstalar } from '../ui/instalar'
import { Janela } from '../ui/pecas'
import { aplicarTema, temaAtual, type Tema } from '../ui/tema'

const TEMAS: [Tema, string][] = [['sistema', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']]

export function Mais() {
  const { banco, usuario, email, sinc, sair } = useDados()
  const [tema, setTema] = useState(temaAtual())
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null)
  const [restaurar, setRestaurar] = useState<Backup | null>(null)
  const [saindo, setSaindo] = useState(false)
  const arquivo = useRef<HTMLInputElement>(null)
  const instalar = useInstalar()
  const lixo = useLiveQuery(async () => (await banco.canais.toArray()).filter(c => c.excluido_em), [banco]) ?? []

  async function baixar() {
    const b = await criarBackup(banco)
    const url = URL.createObjectURL(new Blob([JSON.stringify(b, null, 2)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `backup-gestao-3d-${new Date().toLocaleDateString('sv-SE')}.json`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    setAviso({ erro: false, texto: 'Backup gerado. Confira na pasta de downloads.' })
  }

  async function escolher(f?: File) {
    if (!f) return
    setAviso(null)
    try { setRestaurar(lerBackup(await f.text())) }
    catch (e) { setAviso({ erro: true, texto: (e as Error).message }) }
    if (arquivo.current) arquivo.current.value = ''
  }

  return (
    <>
      <h1>Mais</h1>
      <section className="cartao">
        <h2>Aparência</h2>
        <div className="segmentos" role="radiogroup" aria-label="Tema">
          {TEMAS.map(([t, nome]) => (
            <label key={t}><input type="radio" name="tema" checked={tema === t} onChange={() => { aplicarTema(t); setTema(t) }} /><span>{nome}</span></label>
          ))}
        </div>
      </section>

      <section className="cartao">
        <h2>Backup</h2>
        <p className="suave">Guarde o arquivo fora deste aparelho. Ele contém os dados do seu negócio.</p>
        <div className="linha-botoes">
          <button onClick={baixar}>Baixar backup</button>
          <button onClick={() => arquivo.current?.click()}>Restaurar backup</button>
          <input ref={arquivo} type="file" accept="application/json,.json" hidden aria-label="Arquivo de backup" onChange={e => escolher(e.target.files?.[0])} />
        </div>
        {aviso && <p role="status" className={`aviso${aviso.erro ? ' ruim' : ''}`}>{aviso.texto}</p>}
      </section>

      <section className="cartao">
        <h2>Lixeira</h2>
        {lixo.length === 0 ? <p className="suave">A lixeira está vazia.</p> : (
          <ul className="lista">{lixo.map(c => (
            <li key={c.id} className="linha"><span className="cresce"><strong>{c.nome}</strong><small>Canal, excluído em {new Date(c.excluido_em!).toLocaleDateString('pt-BR')}</small></span>
              <button onClick={() => restaurarDaLixeira(banco, 'canais', c.id)}>Restaurar</button></li>
          ))}</ul>
        )}
      </section>

      {instalar && <section className="cartao">
        <h2>Instalar</h2>
        <p className="suave">Abre em janela própria, com ícone, e funciona sem internet.</p>
        <button onClick={instalar}>Instalar neste aparelho</button>
      </section>}

      <section className="cartao">
        <h2>Conta</h2>
        {usuario ? <>
          <p>{email || 'Conectado'}</p>
          <p className="suave">{sinc.ultima ? `Última sincronização: ${new Date(sinc.ultima).toLocaleString('pt-BR')}` : 'Ainda não sincronizado.'}</p>
          {sinc.fase === 'erro' && <p className="aviso ruim">Erro ao sincronizar: {sinc.erro}</p>}
          <div className="linha-botoes">
            <button onClick={() => sinc.agora()} disabled={sinc.fase === 'sincronizando'}>Sincronizar agora</button>
            <button onClick={() => setSaindo(true)}>Sair</button>
          </div>
        </> : <p className="suave">Sem login por enquanto. Os dados ficam só neste navegador e podem ser perdidos se ele for limpo. Baixe backups.</p>}
      </section>

      {restaurar && <Janela titulo="Restaurar este backup?" fechar={() => setRestaurar(null)}>
        <p>Feito em {new Date(restaurar.criado_em).toLocaleString('pt-BR')}. Os registros do arquivo substituem os atuais. O que foi criado depois dele é mantido.</p>
        <div className="linha-botoes">
          <button className="principal" onClick={async () => {
            const n = await restaurarBackup(banco, restaurar)
            setRestaurar(null)
            setAviso({ erro: false, texto: `Backup restaurado: ${n} ${n === 1 ? 'registro' : 'registros'}.` })
          }}>Restaurar</button>
          <button onClick={() => setRestaurar(null)}>Cancelar</button>
        </div>
      </Janela>}

      {saindo && <Janela titulo="Sair da conta?" fechar={() => setSaindo(false)}>
        <p>{sinc.pendentes
          ? `Atenção: ${sinc.pendentes} ${sinc.pendentes === 1 ? 'alteração ainda não foi enviada e será perdida' : 'alterações ainda não foram enviadas e serão perdidas'}. Conecte à internet e sincronize antes.`
          : 'Os dados saem deste aparelho e continuam na sua conta.'}</p>
        <div className="linha-botoes">
          <button className={sinc.pendentes ? 'perigo' : 'principal'} onClick={sair}>{sinc.pendentes ? 'Sair e perder alterações' : 'Sair'}</button>
          <button onClick={() => setSaindo(false)}>Cancelar</button>
        </div>
      </Janela>}
    </>
  )
}
