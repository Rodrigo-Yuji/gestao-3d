import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { contarPendentes, type Banco } from './banco'
import { sincronizar } from './sincronizar'
import { criarRemoto, supabase } from './supabase'

export type Fase = 'local' | 'sincronizando' | 'ok' | 'offline' | 'sessao' | 'erro'
export interface Sincronia { fase: Fase; erro: string; pendentes: number; ultima: string | null | undefined; agora: () => Promise<void> }
export interface Dados { banco: Banco; usuario: string | null; email: string; sinc: Sincronia; sair: () => Promise<void>; entrarDeNovo: () => void }

export const ContextoDados = createContext<Dados | null>(null)
export function useDados() {
  const d = useContext(ContextoDados)
  if (!d) throw new Error('Contexto de dados ausente')
  return d
}

export function useSincronia(banco: Banco, usuario: string | null): Sincronia {
  const [fase, setFase] = useState<Fase>(usuario ? 'sincronizando' : 'local')
  const [erro, setErro] = useState('')
  const rodando = useRef<Promise<void> | null>(null)
  const pendentes = useLiveQuery(() => contarPendentes(banco), [banco]) ?? 0
  const ultima = useLiveQuery(async () => (await banco.controle.get('ultima'))?.valor ?? null, [banco])

  const agora = useCallback(() => {
    if (!supabase || !usuario) return Promise.resolve()
    if (rodando.current) return rodando.current
    const cliente = supabase
    const tarefa = (async () => {
      if (!navigator.onLine) return setFase('offline')
      setFase('sincronizando')
      try {
        const { data, error } = await cliente.auth.getSession()
        if (error) throw error
        if (data.session?.user.id !== usuario) return setFase('sessao')
        const rodar = () => sincronizar(banco, criarRemoto(cliente, usuario))
        // Duas abas abertas: uma por vez.
        if (navigator.locks) await navigator.locks.request(`gestao3d-sinc-${usuario}`, rodar)
        else await rodar()
        setErro('')
        setFase('ok')
      } catch (e) {
        const texto = e instanceof Error ? e.message : String(e)
        const semRede = !navigator.onLine || /failed to fetch|network|load failed/i.test(texto)
        setErro(texto)
        setFase(semRede ? 'offline' : 'erro')
      }
    })().finally(() => { rodando.current = null })
    rodando.current = tarefa
    return tarefa
  }, [banco, usuario])

  useEffect(() => {
    if (!usuario) return
    void agora()
    const chamar = () => void agora()
    const visivel = () => { if (document.visibilityState === 'visible') chamar() }
    const relogio = setInterval(visivel, 60_000)
    addEventListener('online', chamar)
    addEventListener('offline', chamar)
    document.addEventListener('visibilitychange', visivel)
    return () => {
      clearInterval(relogio)
      removeEventListener('online', chamar)
      removeEventListener('offline', chamar)
      document.removeEventListener('visibilitychange', visivel)
    }
  }, [agora, usuario])

  useEffect(() => {
    if (!usuario || !pendentes) return
    const t = setTimeout(() => void agora(), 1200)
    return () => clearTimeout(t)
  }, [pendentes, usuario, agora])

  return { fase, erro, pendentes, ultima, agora }
}
