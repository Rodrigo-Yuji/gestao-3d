import { gravar, type Banco } from './banco'
import type { Despesa } from './tipos'

/** Categoria e se ela já está embutida no custo das peças (então só mexe no caixa). */
export const CATEGORIAS: [string, boolean][] = [
  ['Conta de luz da impressora', true], ['Impressora e equipamentos', true], ['Manutenção e peças', true], ['Impostos sobre vendas', true],
  ['Aluguel', false], ['Internet e telefone', false], ['Programas e assinaturas', false], ['Divulgação', false], ['Transporte', false], ['Outros', false],
]

const fimDoMes = (ano: number, mes: number) => new Date(ano, mes, 0).getDate()

/** Uma despesa por mês, do início até hoje. O id é fixo, então dois aparelhos não criam em dobro. */
export async function gerarRecorrentes(b: Banco, hoje: string) {
  await gravar(b, async () => {
    for (const r of await b.recorrencias.toArray()) {
      if (r.excluido_em) continue
      let [ano, mes] = r.inicio.split('-').map(Number)
      for (let n = 0; n < 240; n++) {
        const ym = `${ano}-${String(mes).padStart(2, '0')}`
        if (ym > hoje.slice(0, 7)) break
        const id = `${r.id}:${ym}`, data = `${ym}-${String(Math.min(r.dia, fimDoMes(ano, mes))).padStart(2, '0')}`
        // alterado_em = 1: qualquer edição feita em outro aparelho vale mais que esta criação automática.
        if (!(await b.despesas.get(id)))
          await b.despesas.put({ id, alterado_em: 1, excluido_em: null, pendente: 1, descricao: r.descricao, categoria: r.categoria, valor_centavos: r.valor_centavos, so_caixa: r.so_caixa, data, paga_em: null, recorrencia_id: r.id, observacao: null } satisfies Despesa)
        if (++mes > 12) { mes = 1; ano++ }
      }
    }
  })
}
