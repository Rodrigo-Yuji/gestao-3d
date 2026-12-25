import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { criar, mandarParaLixeira } from '../dados/banco'
import { useDados } from '../dados/contexto'
import { abrirArquivo } from '../dados/supabase'
import { urlSegura, type Anexo } from '../dados/tipos'
import { Campo } from './pecas'

const LIMITE = 20 * 1024 * 1024

export function Foto({ caminho, alt, className }: { caminho: string; alt: string; className?: string }) {
  const { banco, usuario } = useDados()
  const [url, setUrl] = useState('')
  useEffect(() => {
    let criada = '', vivo = true
    abrirArquivo(banco, usuario, caminho).then(b => {
      if (!b || !vivo) return
      criada = URL.createObjectURL(b)
      setUrl(criada)
    }).catch(() => {})
    return () => { vivo = false; if (criada) URL.revokeObjectURL(criada) }
  }, [banco, usuario, caminho])
  return url ? <img src={url} alt={alt} className={className} /> : <span className={`${className ?? ''} sem-foto`} aria-hidden="true" />
}

/** Reduz a foto para caber bem no celular e gastar pouco espaço. */
async function reduzir(f: File): Promise<Blob> {
  const img = await createImageBitmap(f)
  const escala = Math.min(1, 1200 / Math.max(img.width, img.height))
  const tela = document.createElement('canvas')
  tela.width = Math.max(1, Math.round(img.width * escala))
  tela.height = Math.max(1, Math.round(img.height * escala))
  const ctx = tela.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, tela.width, tela.height)
  ctx.drawImage(img, 0, 0, tela.width, tela.height)
  return new Promise((ok, falha) => tela.toBlob(b => (b ? ok(b) : falha(new Error('Imagem inválida'))), 'image/jpeg', 0.85))
}

export function baixarBlob(blob: Blob, nome: string) {
  const url = URL.createObjectURL(blob)
  const el = document.createElement('a')
  el.href = url
  el.download = nome
  el.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export function Anexos({ dono, titulo = 'Foto e arquivos', comFoto = true, aoMudar }: { dono: string; titulo?: string; comFoto?: boolean; aoMudar?: () => void }) {
  const { banco, usuario } = useDados()
  const [erro, setErro] = useState('')
  const [link, setLink] = useState<{ nome: string; url: string } | null>(null)
  const foto = useRef<HTMLInputElement>(null), arquivo = useRef<HTMLInputElement>(null)
  const anexos = useLiveQuery(async () => (await banco.anexos.where('dono_id').equals(dono).toArray()).filter(a => !a.excluido_em), [banco, dono]) ?? []
  const atual = anexos.find(a => a.tipo === 'foto')

  async function guardar(tipo: 'foto' | 'arquivo', f?: File) {
    setErro('')
    if (!f) return
    try {
      const blob = tipo === 'foto' ? await reduzir(f) : f
      if (blob.size > LIMITE) return setErro('O arquivo passa de 20 MB. Guarde no Google Drive e adicione o link.')
      const caminho = crypto.randomUUID()
      await banco.transaction('rw', banco.anexos, banco.arquivos, async () => {
        if (tipo === 'foto' && atual) await mandarParaLixeira(banco, 'anexos', atual.id)
        await banco.arquivos.put({ caminho, blob, enviar: 1 })
        await criar(banco, 'anexos', { dono_id: dono, tipo, nome: f.name.slice(-160), url: null, caminho, tamanho: blob.size, apagado: false })
      })
      aoMudar?.()
    } catch { setErro(tipo === 'foto' ? 'Não foi possível abrir esta imagem. Use JPG, PNG ou WebP.' : 'Não foi possível guardar o arquivo.') }
  }

  async function baixar(a: Anexo) {
    setErro('')
    const blob = await abrirArquivo(banco, usuario, a.caminho!).catch(() => null)
    if (!blob) return setErro('Arquivo indisponível. Ele pode ainda não ter subido do outro aparelho, ou você está sem internet.')
    baixarBlob(blob, a.nome)
  }

  async function guardarLink(e: FormEvent) {
    e.preventDefault()
    if (!link) return
    const url = link.url.trim()
    if (!urlSegura(url)) return setErro('O link precisa começar com https://')
    await criar(banco, 'anexos', { dono_id: dono, tipo: 'link', nome: link.nome.trim() || new URL(url).hostname, url, caminho: null, tamanho: null, apagado: false })
    aoMudar?.()
    setLink(null)
    setErro('')
  }

  return (
    <section className="cartao">
      <h2>{titulo}</h2>
      {atual?.caminho && <Foto key={atual.caminho} caminho={atual.caminho} alt="Foto do produto" className="foto-grande" />}
      <ul className="lista">{anexos.filter(a => a.tipo !== 'foto').map(a => (
        <li key={a.id} className="linha">
          <span className="cresce"><strong>{a.nome}</strong><small>{a.tipo === 'link' ? a.url : `${((a.tamanho ?? 0) / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} KB`}</small></span>
          {a.tipo === 'link' ? urlSegura(a.url) && <a className="botao" href={a.url!} target="_blank" rel="noopener noreferrer">Abrir</a> : <button type="button" onClick={() => baixar(a)}>Baixar</button>}
          <button type="button" className="texto perigo" onClick={async () => { await mandarParaLixeira(banco, 'anexos', a.id); aoMudar?.() }}>Remover</button>
        </li>
      ))}</ul>
      {link && <form onSubmit={guardarLink} noValidate>
        <div className="grade"><Campo rotulo="Link" valor={link.url} mudar={url => setLink({ ...link, url })} placeholder="https://" /><Campo rotulo="Nome (opcional)" maxLength={160} valor={link.nome} mudar={nome => setLink({ ...link, nome })} /></div>
        <div className="linha-botoes"><button className="principal">Salvar link</button><button type="button" onClick={() => { setLink(null); setErro('') }}>Cancelar</button></div>
      </form>}
      {erro && <p role="alert" className="aviso ruim">{erro}</p>}
      {!link && <div className="linha-botoes">
        {comFoto && <button type="button" onClick={() => foto.current?.click()}>{atual ? 'Trocar foto' : 'Adicionar foto'}</button>}
        <button type="button" onClick={() => arquivo.current?.click()}>Anexar arquivo</button>
        <button type="button" onClick={() => setLink({ nome: '', url: '' })}>Adicionar link</button>
      </div>}
      <input ref={foto} hidden type="file" accept="image/*" aria-label="Foto" onChange={e => { void guardar('foto', e.target.files?.[0]); e.target.value = '' }} />
      <input ref={arquivo} hidden type="file" aria-label="Arquivo" onChange={e => { void guardar('arquivo', e.target.files?.[0]); e.target.value = '' }} />
    </section>
  )
}
