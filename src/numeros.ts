/** Converte texto brasileiro ("1.234,56") em inteiro com `casas` decimais, sem passar por float. */
export function lerDecimal(texto: string, casas: number): number | null | undefined {
  const t = texto.trim().replace(/^R\$\s*/, '').replace(/\s*%$/, '')
  if (!t) return null
  if (!/^(\d+|\d{1,3}(\.\d{3})+)(,\d*)?$/.test(t)) return undefined
  const [inteira, decimal = ''] = t.replace(/\./g, '').split(',')
  if (decimal.length > casas) return undefined
  const valor = Number(inteira + decimal.padEnd(casas, '0'))
  return valor <= 2_147_483_647 ? valor : undefined
}

/** Mostra inteiro escalado para edição, com no mínimo `minimo` casas. */
export function mostrarDecimal(valor: number | null | undefined, casas: number, minimo = Math.min(casas, 2)): string {
  if (valor == null) return ''
  return (valor / 10 ** casas).toLocaleString('pt-BR', { minimumFractionDigits: minimo, maximumFractionDigits: casas })
}

export const reais = (centavos: number) =>
  (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
