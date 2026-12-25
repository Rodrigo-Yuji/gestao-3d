import type { Banco } from './banco'
import { COLUNAS, PADROES, TABELAS, type Linha, type NomeTabela } from './tipos'

const VERSAO = 5
type Registro = Record<string, unknown>
export interface Backup { app: 'gestao-3d'; versao: number; criado_em: string; tabelas: Record<NomeTabela, Registro[]> }

export async function criarBackup(banco: Banco): Promise<Backup> {
  const tabelas = {} as Backup['tabelas']
  await banco.transaction('r', TABELAS.map(n => banco.tabela(n)), async () => {
    for (const nome of TABELAS)
      tabelas[nome] = (await banco.tabela(nome).toArray()).map(({ pendente: _, ...l }) => l)
  })
  return { app: 'gestao-3d', versao: VERSAO, criado_em: new Date().toISOString(), tabelas }
}

/** Confere o arquivo inteiro antes de tocar nos dados. */
export function lerBackup(texto: string): Backup {
  let b: Backup
  try { b = JSON.parse(texto) } catch { throw new Error('Este arquivo não é um backup válido.') }
  if (b?.app !== 'gestao-3d' || !b.tabelas) throw new Error('Este arquivo não é um backup do Gestão 3D.')
  if (!Number.isInteger(b.versao) || b.versao > VERSAO) throw new Error('Este backup foi feito em uma versão mais nova do app. Atualize e tente de novo.')
  for (const nome of TABELAS) {
    const linhas = b.tabelas[nome] ?? []
    if (!Array.isArray(linhas)) throw new Error(`Backup com problema em "${nome}".`)
    for (const l of linhas) {
      if (l && typeof l === 'object') for (const [c, v] of Object.entries(PADROES[nome] ?? {})) l[c] ??= v
      const idOk = typeof l?.id === 'string' && l.id.length > 0 && l.id.length <= 64 && (nome !== 'configuracoes' || l.id === 'padrao')
      const lixoOk = l?.excluido_em === null || Number.isSafeInteger(l?.excluido_em)
      if (!idOk || !lixoOk || Object.entries(COLUNAS[nome]).some(([c, ok]) => !ok(l[c])))
        throw new Error(`Backup com registro inválido em "${nome}". Nada foi alterado.`)
    }
  }
  return b
}

/** Volta os registros do arquivo. O que foi criado depois do backup é mantido. */
export async function restaurarBackup(banco: Banco, b: Backup) {
  let total = 0
  await banco.transaction('rw', TABELAS.map(n => banco.tabela(n)), async () => {
    for (const nome of TABELAS)
      for (const l of b.tabelas[nome] ?? []) {
        const tabela = banco.tabela(nome)
        const antes = await tabela.get(l.id as string)
        const nova: Registro = {
          id: l.id, excluido_em: l.excluido_em, pendente: 1,
          alterado_em: Math.max(Date.now(), (antes?.alterado_em ?? 0) + 1),
        }
        for (const c of Object.keys(COLUNAS[nome])) nova[c] = l[c]
        await tabela.put(nova as unknown as Linha)
        total++
      }
  })
  return total
}
