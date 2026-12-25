import { useState, type FormEvent } from 'react'
import { supabase } from '../dados/supabase'
import { Campo } from '../ui/pecas'

type Modo = 'entrar' | 'criar' | 'esqueci' | 'nova'
const TEXTOS: Record<Modo, [string, string]> = {
  entrar: ['Entrar', 'Entrar'],
  criar: ['Criar conta', 'Criar conta'],
  esqueci: ['Recuperar senha', 'Enviar link por e-mail'],
  nova: ['Nova senha', 'Salvar nova senha'],
}

function traduzir(m: string) {
  if (/invalid login/i.test(m)) return 'E-mail ou senha incorretos.'
  if (/not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link que enviamos antes de entrar.'
  if (/already registered/i.test(m)) return 'Já existe uma conta com este e-mail.'
  if (/signups? not allowed|signup.*disabled/i.test(m)) return 'A criação de contas está desativada neste app.'
  if (/rate limit|security purposes/i.test(m)) return 'Muitas tentativas. Espere alguns minutos.'
  if (/password/i.test(m)) return 'Senha recusada. Use uma mais longa, diferente da anterior.'
  if (/fetch|network/i.test(m)) return 'Sem internet. O primeiro acesso precisa de conexão.'
  return `Não deu certo: ${m}`
}

export function Entrar({ inicial = 'entrar', concluir }: { inicial?: Modo; concluir?: () => void }) {
  const [modo, setModo] = useState<Modo>(inicial)
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [aviso, setAviso] = useState<{ erro: boolean; texto: string } | null>(null)
  const [ocupado, setOcupado] = useState(false)

  function trocar(m: Modo) { setModo(m); setAviso(null); setSenha('') }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setOcupado(true); setAviso(null)
    const base = location.origin + import.meta.env.BASE_URL
    try {
      if (modo === 'entrar') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: senha })
        if (error) throw error
      } else if (modo === 'criar') {
        const { data, error } = await supabase.auth.signUp({ email, password: senha, options: { emailRedirectTo: base } })
        if (error) throw error
        if (!data.session) setAviso({ erro: false, texto: 'Enviamos um link para o seu e-mail. Abra o link para confirmar a conta.' })
      } else if (modo === 'esqueci') {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${base}?recuperar=1` })
        if (error) throw error
        setAviso({ erro: false, texto: 'Se houver conta com este e-mail, o link chega em instantes. Abra neste mesmo navegador.' })
      } else {
        const { error } = await supabase.auth.updateUser({ password: senha })
        if (error) throw error
        concluir?.()
      }
    } catch (x) {
      setAviso({ erro: true, texto: traduzir(x instanceof Error ? x.message : String(x)) })
    } finally { setOcupado(false) }
  }

  return (
    <main className="entrar">
      <img src={`${import.meta.env.BASE_URL}icone.svg`} alt="" width="64" height="64" />
      <p className="marca">Gestão 3D</p>
      <form className="cartao" onSubmit={enviar}>
        <h1>{TEXTOS[modo][0]}</h1>
        {modo !== 'nova' && <Campo rotulo="E-mail" tipo="email" autoComplete="email" required valor={email} mudar={setEmail} />}
        {modo !== 'esqueci' && <Campo rotulo="Senha" tipo="password" required minLength={modo === 'entrar' ? undefined : 8}
          autoComplete={modo === 'entrar' ? 'current-password' : 'new-password'}
          ajuda={modo === 'entrar' ? undefined : 'Pelo menos 8 caracteres.'} valor={senha} mudar={setSenha} />}
        {aviso && <p role="status" className={`aviso${aviso.erro ? ' ruim' : ''}`}>{aviso.texto}</p>}
        <button className="principal" disabled={ocupado}>{ocupado ? 'Aguarde…' : TEXTOS[modo][1]}</button>
        {modo === 'entrar' && <div className="linha-botoes">
          <button type="button" className="texto" onClick={() => trocar('criar')}>Criar conta</button>
          <button type="button" className="texto" onClick={() => trocar('esqueci')}>Esqueci a senha</button>
        </div>}
        {(modo === 'criar' || modo === 'esqueci') && <button type="button" className="texto" onClick={() => trocar('entrar')}>Já tenho conta</button>}
      </form>
    </main>
  )
}
