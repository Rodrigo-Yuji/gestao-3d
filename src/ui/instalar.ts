import { useSyncExternalStore } from 'react'

interface EventoInstalar extends Event { prompt(): Promise<unknown> }
let evento: EventoInstalar | null = null
const ouvintes = new Set<() => void>()
const mudar = (e: EventoInstalar | null) => { evento = e; ouvintes.forEach(f => f()) }

addEventListener('beforeinstallprompt', e => { e.preventDefault(); mudar(e as EventoInstalar) })
addEventListener('appinstalled', () => mudar(null))

/** Função que abre a instalação, ou null se o navegador não oferecer. */
export function useInstalar() {
  const e = useSyncExternalStore(f => { ouvintes.add(f); return () => ouvintes.delete(f) }, () => evento)
  return e && (async () => { await e.prompt(); mudar(null) })
}
