import { useEffect, useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type ReactNode, type SyntheticEvent } from 'react'
import { Link } from 'react-router-dom'
import { dataBR, dataValida, digitarData, digitarDinheiro, lerDecimal, mostrarDecimal } from '../numeros'

interface PropsCampo {
  rotulo: string; valor: string; mudar: (v: string) => void; antes?: string; depois?: string
  ajuda?: string; erro?: string; tipo?: string; numerico?: boolean
  autoComplete?: string; required?: boolean; minLength?: number; maxLength?: number; placeholder?: string; list?: string
}

export const Campo = (p: PropsCampo) => (p.tipo === 'date' ? <CampoData {...p} /> : <CampoTexto {...p} />)

/**
 * Data digitada como 25122026 ou escolhida no calendário. O campo nativo troca o valor no meio da digitação.
 * Enquanto a data está incompleta, `mudar` recebe o texto: confira com `dataValida` antes de gravar.
 */
function CampoData({ rotulo, valor, mudar, ajuda, erro }: PropsCampo) {
  const id = useId()
  const entrada = useRef<HTMLInputElement>(null), calendario = useRef<HTMLInputElement>(null)
  const posicao = useRef<number | null>(null), chegou = useRef(false)
  const [saiu, setSaiu] = useState(false)
  const valida = dataValida(valor), mostrado = /^\d{4}-\d\d-\d\d$/.test(valor) ? dataBR(valor) : valor
  const problema = erro || (valor && !valida && (saiu || mostrado.length === 10) ? 'Digite uma data que existe, como 25/12/2026.' : '')
  useLayoutEffect(() => {
    if (posicao.current != null) entrada.current?.setSelectionRange(posicao.current, posicao.current)
    posicao.current = null
  })
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <div className={`entrada${problema ? ' com-erro' : ''}`}>
        <input ref={entrada} id={id} type="text" inputMode="numeric" autoComplete="off" placeholder="dd/mm/aaaa" value={mostrado} aria-invalid={!!problema} aria-describedby={problema || ajuda ? `${id}-d` : undefined}
          onFocus={() => { chegou.current = true; setSaiu(false) }} onBlur={() => setSaiu(true)}
          // O primeiro toque seleciona tudo, para digitar por cima.
          onClick={e => { if (chegou.current) e.currentTarget.select(); chegou.current = false }}
          onKeyDown={() => { chegou.current = false }}
          onChange={e => {
            const r = digitarData(e.target.value, mostrado, e.target.selectionStart ?? undefined)
            posicao.current = r.cursor
            setSaiu(false)
            mudar(r.valor)
          }} />
        <button type="button" className="calendario" aria-label={`Abrir calendário: ${rotulo}`} onClick={() => { try { calendario.current?.showPicker() } catch { entrada.current?.focus() } }}><Icone nome="calendario" /></button>
        <input ref={calendario} className="data-nativa" type="date" tabIndex={-1} aria-hidden="true" min="2000-01-01" max="2099-12-31" value={valida ? valor : ''} onChange={e => mudar(e.target.value)} />
      </div>
      {(problema || ajuda) && <small id={`${id}-d`} className={problema ? 'erro' : ''}>{problema || ajuda}</small>}
    </div>
  )
}

function CampoTexto({ rotulo, valor, mudar, antes, depois, ajuda, erro, tipo = 'text', numerico, ...resto }: PropsCampo) {
  const id = useId()
  const dinheiro = numerico && antes === 'R$'
  const soDinheiro = dinheiro && {
    // O cursor fica no fim, para os números sempre entrarem pelos centavos. Selecionar tudo continua funcionando.
    onSelect: (e: SyntheticEvent<HTMLInputElement>) => {
      const { selectionStart: i, selectionEnd: f, value } = e.currentTarget
      if (i === f && f !== value.length) e.currentTarget.setSelectionRange(value.length, value.length)
    },
    // Valor colado já vem escrito: 50 é R$ 50,00, e não R$ 0,50.
    onPaste: (e: ClipboardEvent<HTMLInputElement>) => {
      e.preventDefault()
      const v = lerDecimal(e.clipboardData.getData('text'), 2)
      if (v != null) mudar(mostrarDecimal(v, 2))
    },
  }
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <div className={`entrada${erro ? ' com-erro' : ''}`}>
        {antes && <span aria-hidden="true">{antes}</span>}
        <input id={id} type={tipo} value={valor} onChange={e => mudar(dinheiro ? digitarDinheiro(e.target.value, valor) : e.target.value)}
          inputMode={dinheiro ? 'numeric' : numerico ? 'decimal' : undefined} aria-invalid={!!erro}
          aria-describedby={erro || ajuda ? `${id}-d` : undefined} {...(dinheiro ? { placeholder: '0,00' } : {})} {...soDinheiro} {...resto} />
        {depois && <span aria-hidden="true">{depois}</span>}
      </div>
      {(erro || ajuda) && <small id={`${id}-d`} className={erro ? 'erro' : ''}>{erro || ajuda}</small>}
    </div>
  )
}

export function Texto({ rotulo, valor, mudar, max, linhas = 3, ajuda }: { rotulo: string; valor: string; mudar: (v: string) => void; max: number; linhas?: number; ajuda?: string }) {
  const id = useId()
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <textarea id={id} className="entrada" rows={linhas} maxLength={max} value={valor} onChange={e => mudar(e.target.value)} />
      {ajuda && <small>{ajuda}</small>}
    </div>
  )
}

export function Selecao({ rotulo, valor, mudar, opcoes, vazio, ajuda }: {
  rotulo: string; valor: string; mudar: (v: string) => void; opcoes: [string, string][]; vazio?: string; ajuda?: string
}) {
  const id = useId()
  return (
    <div className="campo">
      <label htmlFor={id}>{rotulo}</label>
      <div className="entrada">
        <select id={id} value={valor} onChange={e => mudar(e.target.value)}>
          {vazio !== undefined && <option value="">{vazio}</option>}
          {opcoes.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
      {ajuda && <small>{ajuda}</small>}
    </div>
  )
}

export function Segmentos<T extends string>({ rotulo, valor, mudar, opcoes }: { rotulo: string; valor: T; mudar: (v: T) => void; opcoes: [T, string][] }) {
  const nome = useId()
  return (
    <div className="segmentos" role="radiogroup" aria-label={rotulo}>
      {opcoes.map(([v, t]) => (
        <label key={v}><input type="radio" name={nome} checked={valor === v} onChange={() => mudar(v)} /><span>{t}</span></label>
      ))}
    </div>
  )
}

export const Voltar = ({ para, children }: { para: string; children: ReactNode }) => <Link className="voltar" to={para}>‹ {children}</Link>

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
  calendario: 'M4 5.5h16V20H4zM4 10h16M8 3v4M16 3v4',
  financeiro: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  producao: 'M4 4h16v16H4zM8 8h8M12 8v4M10 12h4l-2 2.5zM7 17h10',
  pedidos: 'M6 4h12v17H6zM9 2.5h6v3H9zM9 10h6M9 13.5h6M9 17h4',
  clientes: 'M9 5a3.5 3.5 0 100 7 3.5 3.5 0 000-7M2.5 20c0-3.5 3-5.5 6.5-5.5s6.5 2 6.5 5.5M16 5.5a3 3 0 010 6M18 15c2 .7 3.5 2.4 3.5 5',
  inicio: 'M3 11 12 4l9 7M5 10v10h14V10M10 20v-6h4v6',
  custos: 'M5 3h14v18H5zM8 7h8M8 12h2M14 12h2M8 16h2M14 16h2',
  canais: 'M4 9h16l-1.5-5h-13zM5 9v11h14V9M9 20v-6h6v6',
  calculadora: 'M5 3h14v18H5zM8 6.5h8v3H8zM8.5 13.5h.01M12 13.5h.01M15.5 13.5h.01M8.5 17h.01M12 17h.01M15.5 17h.01',
  produtos: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  estoque: 'M12 4a8 8 0 100 16 8 8 0 000-16M12 9.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5M20 12v8h-8',
  mais: 'M4 7h9M17 7h3M4 17h3M11 17h9M13 5v4M7 15v4',
}
export type NomeIcone = keyof typeof DESENHOS
export const Icone = ({ nome }: { nome: NomeIcone }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={DESENHOS[nome]} /></svg>
)
