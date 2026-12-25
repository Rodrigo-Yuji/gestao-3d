import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate'
import type { Banco } from './banco'
import { registrarBackup } from './historico'
import { COLUNAS, PADROES, TABELAS, type Anexo, type Linha, type NomeTabela } from './tipos'

const VERSAO = 6
type Registro = Record<string, unknown>
export interface Backup { app: 'gestao-3d'; versao: number; criado_em: string; tabelas: Record<NomeTabela, Registro[]> }
/** Dados e, quando veio de um .zip, o conteúdo dos arquivos por caminho. */
export interface BackupCompleto { dados: Backup; arquivos: Map<string, Uint8Array<ArrayBuffer>> }

export async function criarBackup(banco: Banco): Promise<Backup> {
  const tabelas = {} as Backup['tabelas']
  await banco.transaction('r', TABELAS.map(n => banco.tabela(n)), async () => {
    for (const nome of TABELAS)
      tabelas[nome] = (await banco.tabela(nome).toArray()).map(({ pendente: _, ...l }) => l)
  })
  return { app: 'gestao-3d', versao: VERSAO, criado_em: new Date().toISOString(), tabelas }
}

const comArquivo = (l: Registro[] | undefined) => ((l ?? []) as unknown as Anexo[]).filter(a => a.caminho && !a.apagado)

/** Dados e arquivos em um .zip. `abrir` busca no servidor o que não está neste aparelho. */
export async function criarBackupCompleto(banco: Banco, abrir: (caminho: string) => Promise<Blob | null>) {
  const dados = await criarBackup(banco)
  const zip: Zippable = { 'dados.json': strToU8(JSON.stringify(dados)) }
  const faltaram: string[] = []
  let arquivos = 0
  for (const [caminho, nome] of new Map(comArquivo(dados.tabelas.anexos).map(a => [a.caminho!, a.nome]))) {
    const blob = await abrir(caminho).catch(() => null)
    if (!blob) { faltaram.push(nome); continue }
    // Fotos já são compactadas: guardar sem compactar de novo é mais rápido.
    zip[`arquivos/${caminho}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }]
    arquivos++
  }
  return { zip: new Uint8Array(zipSync(zip)), arquivos, faltaram }
}

/** Aceita o .zip completo e o .json das versões antigas. */
export function lerBackupCompleto(bytes: Uint8Array): BackupCompleto {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return { dados: lerBackup(new TextDecoder().decode(bytes)), arquivos: new Map() }
  let conteudo: Record<string, Uint8Array>
  try { conteudo = unzipSync(bytes) } catch { throw new Error('Este arquivo está incompleto ou danificado.') }
  if (!conteudo['dados.json']) throw new Error('Este arquivo não é um backup do Gestão 3D.')
  const dados = lerBackup(strFromU8(conteudo['dados.json']))
  const arquivos: BackupCompleto['arquivos'] = new Map()
  for (const { caminho } of comArquivo(dados.tabelas.anexos)) {
    const c = conteudo[`arquivos/${caminho}`]
    if (c) arquivos.set(caminho!, new Uint8Array(c))
  }
  return { dados, arquivos }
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

/** LGPD: o que foi apagado de vez depois do backup não pode voltar com ele. */
async function protegidos(banco: Banco, b: Backup) {
  const removidos = new Set((await banco.clientes.toArray()).filter(c => c.anonimizado).map(c => c.id))
  const pedidos = new Set<unknown>(), itens = new Set<unknown>(), producoes = new Set<unknown>()
  for (const p of [...(b.tabelas.pedidos ?? []), ...(await banco.pedidos.toArray())]) if (removidos.has(p.cliente_id as string)) pedidos.add(p.id)
  for (const i of [...(b.tabelas.itens_pedido ?? []), ...(await banco.itens_pedido.toArray())]) if (pedidos.has(i.pedido_id)) itens.add(i.id)
  for (const p of [...(b.tabelas.producoes ?? []), ...(await banco.producoes.toArray())]) if (pedidos.has(p.pedido_id)) producoes.add(p.id)
  const apagados = new Set((await banco.anexos.toArray()).filter(a => a.apagado).map(a => a.id))
  return (nome: NomeTabela, l: Registro) =>
    nome === 'clientes' ? removidos.has(l.id as string) : nome === 'pedidos' ? pedidos.has(l.id)
      : nome === 'anexos' ? apagados.has(l.id as string) || pedidos.has(l.dono_id) || itens.has(l.dono_id)
        : nome === 'movimentos' ? producoes.has(l.producao_id) : pedidos.has(l.pedido_id)
}

/**
 * Volta os registros e os arquivos do backup. Sem `exato`, o que foi criado depois é mantido;
 * com `exato`, vai para a lixeira.
 */
export async function restaurarBackup(banco: Banco, { dados: b, arquivos }: BackupCompleto, exato = false) {
  const r = { registros: 0, arquivos: 0, lixeira: 0 }
  await banco.transaction('rw', banco.tables, async () => {
    const proteger = await protegidos(banco, b)
    for (const nome of TABELAS) {
      const tabela = banco.tabela(nome), noArquivo = new Set<string>()
      for (const l of b.tabelas[nome] ?? []) {
        noArquivo.add(l.id as string)
        const antes = await tabela.get(l.id as string)
        if (proteger(nome, l) || (nome === 'historico' && antes)) continue
        const nova: Registro = {
          id: l.id, excluido_em: l.excluido_em, pendente: 1,
          alterado_em: Math.max(Date.now(), (antes?.alterado_em ?? 0) + 1),
        }
        for (const c of Object.keys(COLUNAS[nome])) nova[c] = l[c]
        await tabela.put(nova as unknown as Linha)
        r.registros++
      }
      if (!exato || nome === 'historico' || nome === 'configuracoes') continue
      const repetem = new Set((b.tabelas.recorrencias ?? []).map(x => x.id))
      for (const l of await tabela.toArray()) {
        // A conta que se repete todo mês continua existindo, mesmo criada depois do backup.
        if (l.excluido_em || noArquivo.has(l.id) || (nome === 'despesas' && repetem.has((l as unknown as Registro).recorrencia_id))) continue
        await tabela.put({ ...l, excluido_em: Date.now(), alterado_em: Math.max(Date.now(), l.alterado_em + 1), pendente: 1 })
        r.lixeira++
      }
    }
    for (const a of await banco.anexos.toArray()) {
      const c = a.caminho && !a.apagado ? arquivos.get(a.caminho) : undefined
      if (!c || (await banco.arquivos.get(a.caminho!))) continue
      await banco.arquivos.put({ caminho: a.caminho!, blob: new Blob([c], { type: a.tipo === 'foto' ? 'image/jpeg' : 'application/octet-stream' }), enviar: 1 })
      r.arquivos++
    }
    await registrarBackup(banco, `Backup de ${new Date(b.criado_em || 0).toLocaleDateString('pt-BR')} restaurado`)
  })
  return r
}
