/** O que o app Android oferece ao site. No navegador, não existe. */
interface Ponte {
  versao(): number
  barras(escuro: boolean): void
  imprimir(nome: string): void
  abrirArquivo(nome: string, tipo: string): boolean
  parte(base64: string): boolean
  fecharArquivo(): void
}
export const android = (globalThis as unknown as { GestaoApp?: Ponte }).GestaoApp

const PARTE = 3 * 256 * 1024 // múltiplo de 3: cada pedaço vira base64 sem sobra
async function salvarNoAndroid(p: Ponte, blob: Blob, nome: string) {
  if (!p.abrirArquivo(nome, blob.type || 'application/octet-stream')) return
  for (let i = 0; i < blob.size; i += PARTE) {
    const b = new Uint8Array(await blob.slice(i, i + PARTE).arrayBuffer())
    let t = ''
    for (let j = 0; j < b.length; j += 8192) t += String.fromCharCode(...b.subarray(j, j + 8192))
    if (!p.parte(btoa(t))) return
  }
  p.fecharArquivo()
}

export function baixarBlob(blob: Blob, nome: string) {
  if (android) return void salvarNoAndroid(android, blob, nome)
  const url = URL.createObjectURL(blob)
  const el = document.createElement('a')
  el.href = url
  el.download = nome
  el.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/** O nome vira o nome do PDF. */
export function imprimir(nome: string) {
  if (android) return android.imprimir(nome)
  const antes = document.title
  document.title = nome
  addEventListener('afterprint', () => { document.title = antes }, { once: true })
  print()
}

/** Barras do Android na cor do tema, e o botão voltar fechando a janela aberta antes de mudar de tela. */
export function prepararAndroid() {
  if (!android) return
  const escuro = matchMedia('(prefers-color-scheme: dark)')
  const pintar = () => { const t = document.documentElement.dataset.tema; android!.barras(t ? t === 'escuro' : escuro.matches) }
  pintar()
  escuro.addEventListener('change', pintar)
  new MutationObserver(pintar).observe(document.documentElement, { attributeFilter: ['data-tema'] })
  Object.assign(window, { gestaoVoltar: () => {
    const abertas = document.querySelectorAll('dialog[open]')
    return !abertas.length ? false : (abertas[abertas.length - 1].dispatchEvent(new Event('cancel', { cancelable: true })), true)
  } })
}

/** Endereço do APK novo, ou nada se o instalado está em dia. */
export async function apkNovo(): Promise<string | null> {
  if (!android) return null
  const r = await fetch(`${import.meta.env.BASE_URL}android.json`, { cache: 'no-store' }).then(x => x.json()) as { versao: number; url: string }
  return r.versao > android.versao() ? r.url : null
}
