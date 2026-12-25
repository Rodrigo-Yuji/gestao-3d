import { useEffect, useId, useRef, type ReactNode } from 'react'

export function Campo({ rotulo, valor, mudar, antes, depois, ajuda, erro, tipo = 'text', numerico, ...resto }: {
  rotulo: string; valor: string; mudar: (v: string) => void; antes?: string; depois?: string
  ajuda?: string; erro?: string; tipo?: string; numerico?: boolean
  autoComplete?: string; required?: boolean; minLength?: number; maxLength?: number; placeholder?: string
}) {
  const id = useId()
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <div className={`entrada${erro ? ' com-erro' : ''}`}>
        {antes && <span aria-hidden="true">{antes}</span>}
        <input id={id} type={tipo} value={valor} onChange={e => mudar(e.target.value)}
          inputMode={numerico ? 'decimal' : undefined} aria-invalid={!!erro}
          aria-describedby={erro || ajuda ? `${id}-d` : undefined} {...resto} />
        {depois && <span aria-hidden="true">{depois}</span>}
      </div>
      {(erro || ajuda) && <small id={`${id}-d`} className={erro ? 'erro' : ''}>{erro || ajuda}</small>}
    </div>
  )
}

export function Janela({ titulo, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current
    d?.showModal()
    return () => d?.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={e => { e.preventDefault(); fechar() }}>
      <h2 id={id}>{titulo}</h2>
      {children}
    </dialog>
  )
}

const DESENHOS = {
  inicio: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  custos: 'M5 3h14v18H5zM8 7h8M8 12h2M14 12h2M8 16h2M14 16h2',
  canais: 'M4 9h16l-1.5-5h-13zM5 9v11h14V9M9 20v-6h6v6',
  mais: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 5v4M7 15v4',
}
export type NomeIcone = keyof typeof DESENHOS
export const Icone = ({ nome }: { nome: NomeIcone }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={DESENHOS[nome]} /></svg>
)
