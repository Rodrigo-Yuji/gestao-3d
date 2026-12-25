export type Tema = 'sistema' | 'claro' | 'escuro'
const CHAVE = 'gestao3d.tema'

export function temaAtual(): Tema {
  const t = localStorage.getItem(CHAVE)
  return t === 'claro' || t === 'escuro' ? t : 'sistema'
}
export function aplicarTema(t: Tema) {
  if (t === 'sistema') {
    localStorage.removeItem(CHAVE)
    delete document.documentElement.dataset.tema
  } else {
    localStorage.setItem(CHAVE, t)
    document.documentElement.dataset.tema = t
  }
}
