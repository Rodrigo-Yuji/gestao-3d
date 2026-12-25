import type { Banco } from './banco'
import { COLUNAS, PADROES, TABELAS, type Linha, type NomeTabela } from './tipos'

export type LinhaRemota = Omit<Linha, 'pendente'> & { sincronizado_em: string }

/** O que a sincronização precisa do servidor. Separado para poder ser testado sem rede. */
export interface Remoto {
  /** Em ordem de (sincronizado_em, id), a partir de `desde` ou logo depois de `depois`. */
  baixar(tabela: NomeTabela, desde: string | null, depois: LinhaRemota | null): Promise<LinhaRemota[]>
  buscar(tabela: NomeTabela, ids: string[]): Promise<LinhaRemota[]>
  /** Devolve só as linhas aceitas; as recusadas por serem antigas não voltam. */
  enviar(tabela: NomeTabela, linhas: Record<string, unknown>[]): Promise<LinhaRemota[]>
  enviarArquivo(caminho: string, conteudo: Blob): Promise<void>
  apagarArquivo(caminho: string): Promise<void>
}

export const TAMANHO_PAGINA = 500
const FOLGA_MS = 60_000 // relê o último minuto para não perder gravações simultâneas

function paraLocal(nome: NomeTabela, r: LinhaRemota): Linha {
  const origem = r as unknown as Record<string, unknown>
  const linha: Record<string, unknown> = { id: r.id, alterado_em: Number(r.alterado_em), excluido_em: r.excluido_em == null ? null : Number(r.excluido_em), pendente: 0 }
  for (const c of Object.keys(COLUNAS[nome])) linha[c] = origem[c]
  return linha as unknown as Linha
}

function paraRemoto(nome: NomeTabela, l: Linha) {
  const origem = l as unknown as Record<string, unknown>
  const linha: Record<string, unknown> = { id: l.id, alterado_em: l.alterado_em, excluido_em: l.excluido_em }
  for (const c of Object.keys(COLUNAS[nome])) linha[c] = origem[c] ?? PADROES[nome]?.[c] ?? null
  return linha
}

async function aplicar(banco: Banco, nome: NomeTabela, linhas: LinhaRemota[]) {
  const tabela = banco.tabela(nome)
  await banco.transaction('rw', tabela, async () => {
    for (const r of linhas) {
      const local = await tabela.get(r.id)
      if (local?.pendente && local.alterado_em > Number(r.alterado_em)) continue
      await tabela.put(paraLocal(nome, r))
    }
  })
}

async function receber(banco: Banco, remoto: Remoto, nome: NomeTabela) {
  const chave = `cursor:${nome}`
  const desde = (await banco.controle.get(chave))?.valor ?? null
  let maior = desde ? Date.parse(desde) + FOLGA_MS : 0
  for (let depois: LinhaRemota | null = null; ; ) {
    const linhas: LinhaRemota[] = await remoto.baixar(nome, desde, depois)
    await aplicar(banco, nome, linhas)
    for (const l of linhas) maior = Math.max(maior, Date.parse(l.sincronizado_em))
    if (linhas.length < TAMANHO_PAGINA) break
    depois = linhas[linhas.length - 1]
  }
  if (maior) await banco.controle.put({ chave, valor: new Date(maior - FOLGA_MS).toISOString() })
}

async function mandar(banco: Banco, remoto: Remoto, nome: NomeTabela, pendentes: Linha[]) {
  const tabela = banco.tabela(nome)
  for (let i = 0; i < pendentes.length; i += TAMANHO_PAGINA) {
    const lote = pendentes.slice(i, i + TAMANHO_PAGINA)
    const aceitas = await remoto.enviar(nome, lote.map(l => paraRemoto(nome, l)))
    const voltou = new Set(aceitas.map(l => l.id))
    const recusadas = lote.filter(l => !voltou.has(l.id)).map(l => l.id)
    const atuais = recusadas.length ? await remoto.buscar(nome, recusadas) : []
    const enviado = new Map(lote.map(l => [l.id, l.alterado_em]))
    await banco.transaction('rw', tabela, async () => {
      for (const r of [...aceitas, ...atuais]) {
        const local = await tabela.get(r.id)
        // Editado de novo durante o envio: continua pendente.
        if (local && local.alterado_em !== enviado.get(r.id)) continue
        await tabela.put(paraLocal(nome, r))
      }
    })
  }
}

export async function sincronizar(banco: Banco, remoto: Remoto) {
  for (const nome of TABELAS) await receber(banco, remoto, nome)
  // Foto única de tudo que falta enviar: um movimento nunca sobe antes do seu material.
  const pendentes = await banco.transaction('r', TABELAS.map(n => banco.tabela(n)), () =>
    Promise.all(TABELAS.map(n => banco.tabela(n).where('pendente').equals(1).toArray())))
  for (const [i, nome] of TABELAS.entries()) await mandar(banco, remoto, nome, pendentes[i])
  // Conteúdo apagado por LGPD some também dos outros aparelhos, antes de qualquer envio.
  // Produto duplicado divide o arquivo com o original: só sai quando ninguém mais usa.
  const anexos = await banco.anexos.toArray(), emUso = new Set(anexos.filter(a => !a.apagado).map(a => a.caminho))
  await banco.arquivos.bulkDelete(anexos.flatMap(a => (a.apagado && a.caminho && !emUso.has(a.caminho) ? [a.caminho] : [])))
  for (const { caminho } of await banco.apagar.toArray()) {
    await remoto.apagarArquivo(caminho)
    await banco.apagar.delete(caminho)
  }
  for (const { caminho, blob } of await banco.arquivos.where('enviar').equals(1).toArray()) {
    await remoto.enviarArquivo(caminho, blob)
    await banco.arquivos.update(caminho, { enviar: 0 })
  }
  await banco.controle.put({ chave: 'ultima', valor: new Date().toISOString() })
}
