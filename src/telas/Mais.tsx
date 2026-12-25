import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Link } from 'react-router-dom'
import { restaurarDaLixeira, salvar, type Banco } from '../dados/banco'
import { hoje, nomeMaterial } from '../dados/estoque'
import { desfazerProducao } from '../dados/producao'
import type { NomeTabela } from '../dados/tipos'
import { criarBackupCompleto, lerBackupCompleto, restaurarBackup, type BackupCompleto } from '../dados/backup'
import { abrirArquivo } from '../dados/supabase'
import { apagarAnexo, apagarDadosPessoais } from '../dados/vendas'
import { android, baixarBlob } from '../ui/android'
import { useDados } from '../dados/contexto'
import type { Configuracoes } from '../dados/tipos'
import { reais } from '../numeros'
import { useInstalar } from '../ui/instalar'
import { Campo, Janela, Segmentos } from '../ui/pecas'
import { aplicarTema, temaAtual, type Tema } from '../ui/tema'

const TEMAS: [Tema, string][] = [['sistema', 'Automático'], ['claro', 'Claro'], ['escuro', 'Escuro']]

async function lerLixeira(banco: Banco) {
  const [despesas, recorrencias, producoes, prontos, clientes, pedidos, itensPedido, pagamentos, canais, materiais, movimentos, produtos, variacoes, anexos] = await Promise.all([
    banco.despesas.toArray(), banco.recorrencias.toArray(), banco.producoes.toArray(), banco.prontos.toArray(), banco.clientes.toArray(), banco.pedidos.toArray(), banco.itens_pedido.toArray(), banco.pagamentos.toArray(),
    banco.canais.toArray(), banco.materiais.toArray(), banco.movimentos.toArray(), banco.produtos.toArray(), banco.variacoes.toArray(), banco.anexos.toArray()])
  const material = new Map(materiais.map(m => [m.id, nomeMaterial(m)]))
  const produto = new Map(produtos.map(p => [p.id, p.nome]))
  const itens: { tabela: NomeTabela; id: string; nome: string; tipo: string; quando: number }[] = []
  const juntar = <T extends { id: string; excluido_em: number | null }>(tabela: NomeTabela, tipo: string, linhas: T[], nome: (l: T) => string) => {
    for (const l of linhas) if (l.excluido_em) itens.push({ tabela, id: l.id, tipo, nome: nome(l), quando: l.excluido_em })
  }
  const numero = new Map(pedidos.map(p => [p.id, `Pedido ${p.numero}`]))
  juntar('clientes', 'Cliente', clientes.filter(c => !c.anonimizado), c => c.nome)
  juntar('pedidos', 'Pedido', pedidos, p => `Pedido ${p.numero}`)
  juntar('itens_pedido', 'Item de pedido', itensPedido, i => `${numero.get(i.pedido_id)}: ${i.descricao}`)
  juntar('pagamentos', 'Pagamento', pagamentos, p => `${numero.get(p.pedido_id)}: ${reais(p.valor_centavos)}`)
  juntar('canais', 'Canal', canais, c => c.nome)
  juntar('materiais', 'Material', materiais, nomeMaterial)
  juntar('despesas', 'Despesa', despesas, d => `${d.descricao}: ${reais(d.valor_centavos)}`)
  juntar('recorrencias', 'Despesa que repete', recorrencias, d => d.descricao)
  juntar('producoes', 'Impressão', producoes, p => `${p.quantidade}x ${p.descricao}`)
  // O que veio de uma impressão volta junto com ela; o que veio de um cancelamento, ao reabrir o pedido.
  juntar('prontos', 'Produtos prontos', prontos.filter(x => !x.producao_id && x.tipo !== 'cancelamento'), () => 'Movimento de prontos')
  juntar('movimentos', 'Movimento de estoque', movimentos.filter(m => !m.producao_id), m => material.get(m.material_id) ?? 'Material')
  juntar('produtos', 'Produto', produtos, p => p.nome)
  juntar('variacoes', 'Variação', variacoes, v => `${produto.get(v.produto_id) ?? 'Produto'} (${v.nome})`)
  juntar('anexos', 'Anexo', anexos.filter(a => !a.apagado), a => a.nome)
  return itens.sort((a, b) => b.quando - a.quando)
}

function Negocio({ config }: { config?: Configuracoes }) {
  const { banco } = useDados()
  const [nome, setNome] = useState(config?.negocio_nome ?? '')
  const [contato, setContato] = useState(config?.negocio_contato ?? '')
  const [aviso, setAviso] = useState('')
  return (
    <form className="cartao" onSubmit={async e => {
      e.preventDefault()
      await salvar(banco, 'configuracoes', 'padrao', { negocio_nome: nome.trim() || null, negocio_contato: contato.trim() || null })
      setAviso('Dados salvos.')
    }}>
      <h2>Seu negócio</h2>
      <p className="suave">Aparece no topo dos orçamentos.</p>
      <div className="grade">
        <Campo rotulo="Nome" maxLength={80} valor={nome} mudar={v => { setNome(v); setAviso('') }} />
        <Campo rotulo="Contato" maxLength={200} valor={contato} mudar={v => { setContato(v); setAviso('') }} placeholder="WhatsApp, Instagram ou e-mail" />
      </div>
      <div className="barra-salvar"><button>Salvar</button><span role="status">{aviso}</span></div>
    </form>
  )
}

export function Mais() {
  const { banco, usuario, email, sinc, sair } = useDados()
  const [tema, setTema] = useState(temaAtual())
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null)
  const [restaurar, setRestaurar] = useState<BackupCompleto | null>(null)
  const [exato, setExato] = useState(false)
  const [ocupado, setOcupado] = useState('')
  const [apagar, setApagar] = useState<{ tabela: NomeTabela; id: string; nome: string } | null>(null)
  const [erroApagar, setErroApagar] = useState('')
  const [saindo, setSaindo] = useState(false)
  const arquivo = useRef<HTMLInputElement>(null)
  const instalar = useInstalar()
  const config = useLiveQuery(async () => ({ atual: await banco.configuracoes.get('padrao'), backup: (await banco.controle.get('backup'))?.valor }), [banco])
  const lixo = useLiveQuery(() => lerLixeira(banco), [banco]) ?? []

  async function baixar() {
    setOcupado('Preparando o backup…')
    setAviso(null)
    try {
      const b = await criarBackupCompleto(banco, c => abrirArquivo(banco, usuario, c))
      baixarBlob(new Blob([b.zip], { type: 'application/zip' }), `backup-gestao-3d-${hoje()}.zip`)
      await banco.controle.put({ chave: 'backup', valor: new Date().toISOString() })
      const n = b.faltaram.length
      setAviso(n ? { erro: true, texto: `Backup gerado, mas ${n === 1 ? 'faltou 1 arquivo' : `faltaram ${n} arquivos`}: ${b.faltaram.slice(0, 5).join(', ')}${n > 5 ? '…' : ''}. Conecte à internet e baixe de novo.` }
        : { erro: false, texto: `Backup gerado com ${b.arquivos === 1 ? '1 arquivo' : `${b.arquivos} arquivos`}. ${android ? 'Escolha onde guardar.' : 'Confira na pasta de downloads.'}` })
    } catch { setAviso({ erro: true, texto: 'Não foi possível gerar o backup.' }) }
    setOcupado('')
  }

  async function escolher(f?: File) {
    if (!f) return
    setAviso(null)
    try { setExato(false); setRestaurar(lerBackupCompleto(new Uint8Array(await f.arrayBuffer()))) }
    catch (e) { setAviso({ erro: true, texto: (e as Error).message }) }
    if (arquivo.current) arquivo.current.value = ''
  }

  async function apagarDeVez() {
    if (!apagar) return
    const a = apagar.tabela === 'anexos' ? await banco.anexos.get(apagar.id) : undefined
    const erro = a ? void (await apagarAnexo(banco, a)) : await apagarDadosPessoais(banco, apagar.id)
    if (erro) setErroApagar(erro)
    else setApagar(null)
  }

  return (
    <>
      <h1>Mais</h1>
      <ul className="lista cartao so-celular">
        <li><Link to="/produtos"><strong className="cresce">Produtos</strong><span aria-hidden="true">›</span></Link></li>
        <li><Link to="/calculadora"><strong className="cresce">Calculadora de preço</strong><span aria-hidden="true">›</span></Link></li>
        <li><Link to="/clientes"><strong className="cresce">Clientes</strong><span aria-hidden="true">›</span></Link></li>
        <li><Link to="/estoque"><strong className="cresce">Estoque</strong><span aria-hidden="true">›</span></Link></li>
        <li><Link to="/custos"><strong className="cresce">Custos</strong><span aria-hidden="true">›</span></Link></li>
        <li><Link to="/canais"><strong className="cresce">Canais de venda</strong><span aria-hidden="true">›</span></Link></li>
      </ul>
      {config && <Negocio config={config.atual} />}
      <section className="cartao">
        <h2>Aparência</h2>
        <Segmentos rotulo="Tema" valor={tema} mudar={t => { aplicarTema(t); setTema(t) }} opcoes={TEMAS} />
      </section>

      <section className="cartao">
        <h2>Backup</h2>
        <p className="suave">Guarde o arquivo fora deste aparelho. Ele contém os dados do seu negócio e dos clientes, com fotos e arquivos.</p>
        <p>{config?.backup ? `Último backup feito aqui: ${new Date(config.backup).toLocaleDateString('pt-BR')}.` : 'Você ainda não fez backup neste aparelho.'}</p>
        <div className="linha-botoes">
          <button onClick={baixar} disabled={!!ocupado}>{ocupado || 'Baixar backup'}</button>
          <button onClick={() => arquivo.current?.click()}>Restaurar backup</button>
          <input ref={arquivo} type="file" accept=".zip,.json,application/zip,application/json" hidden aria-label="Arquivo de backup" onChange={e => escolher(e.target.files?.[0])} />
        </div>
        {aviso && <p role="status" className={`aviso${aviso.erro ? ' ruim' : ''}`}>{aviso.texto}</p>}
      </section>

      <section className="cartao">
        <h2>Lixeira</h2>
        {lixo.length === 0 ? <p className="suave">A lixeira está vazia.</p> : (
          <ul className="lista">{lixo.map(i => (
            <li key={i.tabela + i.id} className="linha"><span className="cresce"><strong>{i.nome}</strong><small>{i.tipo}, excluído em {new Date(i.quando).toLocaleDateString('pt-BR')}</small></span>
              {(i.tabela === 'clientes' || i.tabela === 'anexos') && <button className="texto perigo" onClick={() => { setErroApagar(''); setApagar(i) }}>Apagar de vez</button>}
              <button onClick={() => (i.tabela === 'producoes' ? desfazerProducao(banco, i.id, true) : restaurarDaLixeira(banco, i.tabela, i.id))}>Restaurar</button></li>
          ))}</ul>
        )}
      </section>

      <section className="cartao">
        <h2>Histórico</h2>
        <p className="suave">Veja o que mudou em pedidos, preços, custos e taxas.</p>
        <Link className="botao" to="/historico">Ver histórico</Link>
      </section>

      {instalar && !android && <section className="cartao">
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
        <p>Feito em {new Date(restaurar.dados.criado_em).toLocaleString('pt-BR')}, com {restaurar.arquivos.size === 1 ? '1 arquivo' : `${restaurar.arquivos.size} arquivos`}. Os registros do backup substituem os atuais.</p>
        <label className="caixa"><input type="checkbox" checked={exato} onChange={e => setExato(e.target.checked)} /> Mover para a lixeira o que foi criado depois do backup</label>
        <p className="suave">Clientes e arquivos apagados de vez não voltam.</p>
        <div className="linha-botoes">
          <button className="principal" onClick={async () => {
            const r = await restaurarBackup(banco, restaurar, exato)
            setRestaurar(null)
            setAviso({ erro: false, texto: `Backup restaurado: ${r.registros} registros${r.arquivos ? ` e ${r.arquivos} ${r.arquivos === 1 ? 'arquivo' : 'arquivos'}` : ''}.${r.lixeira ? ` ${r.lixeira} foram para a lixeira.` : ''}` })
          }}>Restaurar</button>
          <button onClick={() => setRestaurar(null)}>Cancelar</button>
        </div>
      </Janela>}

      {apagar && <Janela titulo="Apagar de vez?" fechar={() => setApagar(null)}>
        <p><strong>{apagar.nome}</strong></p>
        <p>{apagar.tabela === 'clientes' ? 'Os dados pessoais, as personalizações e os arquivos dos pedidos deste cliente serão apagados. Os valores continuam nas suas contas.' : 'O arquivo será apagado deste aparelho e da sua conta.'} Isso não pode ser desfeito.</p>
        {erroApagar && <p role="alert" className="aviso ruim">{erroApagar}</p>}
        <div className="linha-botoes"><button className="perigo" onClick={() => void apagarDeVez()}>Apagar de vez</button><button onClick={() => setApagar(null)}>Cancelar</button></div>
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
