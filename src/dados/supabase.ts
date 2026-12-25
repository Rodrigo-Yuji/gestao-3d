import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { SUPABASE_CHAVE_PUBLICAVEL, SUPABASE_URL } from '../config'
import type { Banco } from './banco'
import { TAMANHO_PAGINA, type LinhaRemota, type Remoto } from './sincronizar'

export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_CHAVE_PUBLICAVEL
    ? createClient(SUPABASE_URL, SUPABASE_CHAVE_PUBLICAVEL, {
        // Endereço dividido com outros apps em github.io: chave própria evita conflito.
        auth: { flowType: 'pkce', storageKey: 'gestao3d.sessao' },
      })
    : null

function conferir<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** Conteúdo de um anexo: primeiro do aparelho, depois do servidor (e fica guardado). */
export async function abrirArquivo(banco: Banco, usuario: string | null, caminho: string): Promise<Blob | null> {
  const local = await banco.arquivos.get(caminho)
  if (local) return local.blob
  if (!supabase || !usuario) return null
  const { data } = await supabase.storage.from('anexos').download(`${usuario}/${caminho}`)
  if (data) await banco.arquivos.put({ caminho, blob: data, enviar: 0 })
  return data
}

export function criarRemoto(cliente: SupabaseClient, usuario: string): Remoto {
  return {
    async baixar(tabela, desde, depois) {
      let q = cliente.from(tabela).select('*').eq('user_id', usuario)
      if (depois) {
        const t = depois.sincronizado_em
        q = q.or(`sincronizado_em.gt."${t}",and(sincronizado_em.eq."${t}",id.gt."${depois.id}")`)
      } else if (desde) q = q.gte('sincronizado_em', desde)
      return conferir(await q.order('sincronizado_em').order('id').limit(TAMANHO_PAGINA)) as LinhaRemota[]
    },
    async buscar(tabela, ids) {
      return conferir(await cliente.from(tabela).select('*').eq('user_id', usuario).in('id', ids)) as LinhaRemota[]
    },
    async enviar(tabela, linhas) {
      const comDono = linhas.map(l => ({ ...l, user_id: usuario }))
      return conferir(await cliente.from(tabela).upsert(comDono, { onConflict: 'user_id,id' }).select()) as LinhaRemota[]
    },
    async enviarArquivo(caminho, conteudo) {
      const { error } = await cliente.storage.from('anexos').upload(`${usuario}/${caminho}`, conteudo, { upsert: true, contentType: conteudo.type || 'application/octet-stream' })
      if (error) throw new Error(`Arquivo não enviado: ${error.message}`)
    },
    async apagarArquivo(caminho) {
      const { error } = await cliente.storage.from('anexos').remove([`${usuario}/${caminho}`])
      if (error) throw new Error(`Arquivo não apagado: ${error.message}`)
    },
  }
}
