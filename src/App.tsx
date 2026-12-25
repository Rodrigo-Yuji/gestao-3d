import { useEffect, useMemo, useState } from 'react'
import { HashRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { registerSW } from 'virtual:pwa-register'
import { Banco } from './dados/banco'
import { ContextoDados, useSincronia, type Sincronia } from './dados/contexto'
import { gerarRecorrentes } from './dados/despesas'
import { hoje } from './dados/estoque'
import { supabase } from './dados/supabase'
import { Calculadora } from './telas/Calculadora'
import { Canais } from './telas/Canais'
import { ClienteAberto, Clientes } from './telas/Clientes'
import { Custos } from './telas/Custos'
import { Entrar } from './telas/Entrar'
import { Estoque, MaterialAberto } from './telas/Estoque'
import { Financeiro } from './telas/Financeiro'
import { Historico } from './telas/Historico'
import { Inicio } from './telas/Inicio'
import { Mais } from './telas/Mais'
import { ItemAberto } from './telas/Item'
import { PedidoAberto } from './telas/Pedido'
import { Orcamento } from './telas/Orcamento'
import { Pedidos } from './telas/Pedidos'
import { Producao } from './telas/Producao'
import { ProdutoAberto, Produtos, VariacaoAberta } from './telas/Produtos'
import { apkNovo } from './ui/android'
import { Icone, type NomeIcone } from './ui/pecas'

const CHAVE_USUARIO = 'gestao3d.usuario'
interface Usuario { id: string; email: string }

function usuarioGuardado(): Usuario | null {
  try { return JSON.parse(localStorage.getItem(CHAVE_USUARIO) ?? 'null') } catch { return null }
}

export function App() {
  // O usuário fica lembrado no aparelho: abrir sem internet não pode cair no login.
  const [usuario, setUsuario] = useState<Usuario | null>(usuarioGuardado)
  const [recuperar, setRecuperar] = useState(() => new URLSearchParams(location.search).has('recuperar'))
  const [verificado, setVerificado] = useState(!supabase)

  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((evento, sessao) => {
      if (evento === 'PASSWORD_RECOVERY') setRecuperar(true)
      if (sessao) {
        const u = { id: sessao.user.id, email: sessao.user.email ?? '' }
        localStorage.setItem(CHAVE_USUARIO, JSON.stringify(u))
        setUsuario(a => (a?.id === u.id && a.email === u.email ? a : u))
      }
      setVerificado(true)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  function esquecer() {
    localStorage.removeItem(CHAVE_USUARIO)
    setUsuario(null)
  }

  if (!supabase) return <Aberto key="local" usuario={null} esquecer={esquecer} />
  if (!usuario) return verificado ? <Entrar /> : <Carregando texto="Abrindo…" />
  if (recuperar && verificado) return <Entrar inicial="nova" concluir={() => {
    history.replaceState(null, '', location.pathname + location.hash)
    setRecuperar(false)
  }} />
  return <Aberto key={usuario.id} usuario={usuario} esquecer={esquecer} />
}

const Carregando = ({ texto }: { texto: string }) => <main className="carregando" role="status">{texto}</main>

// No celular, os itens marcados ficam dentro de Mais.
const MENU: [string, NomeIcone, string, string?][] = [
  ['/', 'inicio', 'Início'], ['/pedidos', 'pedidos', 'Pedidos'], ['/clientes', 'clientes', 'Clientes', 'so-computador'], ['/producao', 'producao', 'Produção'], ['/calculadora', 'calculadora', 'Calcular', 'so-computador'], ['/financeiro', 'financeiro', 'Financeiro'], ['/produtos', 'produtos', 'Produtos', 'so-computador'], ['/estoque', 'estoque', 'Estoque', 'so-computador'],
  ['/custos', 'custos', 'Custos', 'so-computador'], ['/canais', 'canais', 'Canais', 'so-computador'], ['/mais', 'mais', 'Mais'],
]

function Aberto({ usuario, esquecer }: { usuario: Usuario | null; esquecer: () => void }) {
  const banco = useMemo(() => new Banco(usuario?.id ?? 'local'), [usuario?.id])
  const sinc = useSincronia(banco, usuario?.id ?? null)

  // Cria as despesas do mês que se repetem, só depois de conhecer as que já existem na conta.
  useEffect(() => { if (!usuario || sinc.ultima) void gerarRecorrentes(banco, hoje()) }, [banco, usuario, sinc.ultima])

  async function entrarDeNovo() {
    await supabase?.auth.signOut({ scope: 'local' })
    esquecer() // os dados continuam no aparelho e voltam ao entrar
  }
  async function sair() {
    await supabase?.auth.signOut({ scope: 'local' })
    await banco.delete()
    esquecer()
  }

  // Primeiro acesso neste aparelho: espera os dados da conta, para não editar em cima do vazio.
  if (usuario && !sinc.ultima) {
    if (sinc.ultima === undefined || sinc.fase === 'sincronizando') return <Carregando texto="Buscando seus dados…" />
    return (
      <main className="carregando">
        <h1>Não foi possível buscar seus dados</h1>
        <p>{sinc.fase === 'offline' ? 'Conecte à internet para o primeiro acesso neste aparelho.' : sinc.fase === 'sessao' ? 'Sua sessão terminou.' : sinc.erro}</p>
        <div className="linha-botoes">
          <button className="principal" onClick={() => sinc.agora()}>Tentar de novo</button>
          <button onClick={entrarDeNovo}>Entrar de novo</button>
        </div>
      </main>
    )
  }

  return (
    <ContextoDados.Provider value={{ banco, usuario: usuario?.id ?? null, email: usuario?.email ?? '', sinc, sair, entrarDeNovo }}>
      <HashRouter>
        <div className="estrutura">
          <header className="topo">
            <span className="marca"><img src={`${import.meta.env.BASE_URL}icone.svg`} alt="" width="32" height="32" />Gestão 3D</span>
            <Estado sinc={sinc} entrarDeNovo={entrarDeNovo} />
          </header>
          <nav aria-label="Principal">
            {MENU.map(([para, icone, nome, classe]) => <NavLink key={para} to={para} className={classe} end={para === '/'}><Icone nome={icone} />{nome}</NavLink>)}
          </nav>
          <main className="conteudo">
            <Routes>
              <Route path="/" element={<Inicio />} />
              <Route path="/pedidos" element={<Pedidos />} />
              <Route path="/pedidos/:id" element={<PedidoAberto />} />
              <Route path="/pedidos/:id/orcamento" element={<Orcamento />} />
              <Route path="/itens/:id" element={<ItemAberto />} />
              <Route path="/clientes" element={<Clientes />} />
              <Route path="/clientes/:id" element={<ClienteAberto />} />
              <Route path="/producao" element={<Producao />} />
              <Route path="/financeiro" element={<Financeiro />} />
              <Route path="/calculadora" element={<Calculadora />} />
              <Route path="/produtos" element={<Produtos />} />
              <Route path="/produtos/:id" element={<ProdutoAberto />} />
              <Route path="/variacoes/:id" element={<VariacaoAberta />} />
              <Route path="/estoque" element={<Estoque />} />
              <Route path="/estoque/:id" element={<MaterialAberto />} />
              <Route path="/custos" element={<Custos />} />
              <Route path="/canais" element={<Canais />} />
              <Route path="/historico" element={<Historico />} />
              <Route path="/mais" element={<Mais />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
          <Atualizacao />
        </div>
      </HashRouter>
    </ContextoDados.Provider>
  )
}

function Estado({ sinc, entrarDeNovo }: { sinc: Sincronia; entrarDeNovo: () => void }) {
  if (sinc.fase === 'sessao') return <button className="estado ruim" onClick={entrarDeNovo}>Entrar de novo</button>
  const n = sinc.pendentes
  const fila = n ? `, ${n} a enviar` : ''
  const texto = { local: 'Só neste aparelho', sincronizando: 'Sincronizando…', ok: n ? `${n} a enviar` : 'Sincronizado', offline: `Sem internet${fila}`, erro: `Erro ao sincronizar${fila}` }[sinc.fase]
  return <span className={`estado${sinc.fase === 'erro' ? ' ruim' : ''}`} role="status">{texto}</span>
}

function Atualizacao() {
  const [atualizar, setAtualizar] = useState<(() => void) | null>(null)
  const [apk, setApk] = useState<string | null>(null)
  useEffect(() => { apkNovo().then(setApk, () => {}) }, [])
  useEffect(() => {
    const aplicar = registerSW({ onNeedRefresh: () => setAtualizar(() => () => void aplicar(true)) })
  }, [])
  if (!atualizar && apk) return <div className="atualizar" role="status">Há um aplicativo novo para instalar.<a className="botao" href={apk} target="_blank" rel="noopener noreferrer">Baixar</a></div>
  if (!atualizar) return null
  return <div className="atualizar" role="status">Há uma versão nova do app.<button onClick={atualizar}>Atualizar</button></div>
}
