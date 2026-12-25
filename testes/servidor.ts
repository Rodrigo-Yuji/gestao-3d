import { TAMANHO_PAGINA, type LinhaRemota, type Remoto } from '../src/dados/sincronizar'

/** Servidor em memória com as mesmas regras do SQL. */
export class Servidor implements Remoto {
  dados = new Map<string, LinhaRemota>()
  relogio = Date.now()
  aoEnviar?: () => Promise<void>
  ordem: string[] = []
  arquivos = new Map<string, Blob>()
  async enviarArquivo(caminho: string, b: Blob) { this.arquivos.set(caminho, b) }
  async apagarArquivo(caminho: string) { this.arquivos.delete(caminho) }
  lista = (t: string) => [...this.dados].filter(([k]) => k.startsWith(t + ':')).map(([, l]) => l)
  async baixar(t: string, desde: string | null, depois: LinhaRemota | null) {
    const chave = (l: LinhaRemota) => l.sincronizado_em + l.id
    return this.lista(t).sort((a, b) => (chave(a) < chave(b) ? -1 : 1))
      .filter(l => (depois ? chave(l) > chave(depois) : !desde || l.sincronizado_em >= desde)).slice(0, TAMANHO_PAGINA)
  }
  async buscar(t: string, ids: string[]) { return this.lista(t).filter(l => ids.includes(l.id)) }
  async enviar(t: string, linhas: Record<string, unknown>[]) {
    const aceitas: LinhaRemota[] = []
    if (linhas.length) this.ordem.push(t)
    for (const l of linhas as unknown as LinhaRemota[]) {
      const k = `${t}:${l.id}`, velha = this.dados.get(k)
      if (velha && (t === 'historico' || l.alterado_em < velha.alterado_em)) continue
      const nova = { ...l, sincronizado_em: new Date(this.relogio++).toISOString() }
      this.dados.set(k, nova)
      aceitas.push(nova)
    }
    await this.aoEnviar?.()
    return aceitas
  }
}
