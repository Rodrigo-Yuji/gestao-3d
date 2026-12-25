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

export const quantia = (mil: number, unidade: string) => `${mostrarDecimal(mil, 3, 0)} ${unidade}`
export const porcento = (fracao: number) => fracao.toLocaleString('pt-BR', { style: 'percent', maximumFractionDigits: 1 })
export const duracao = (min: number) => {
  const h = Math.floor(min / 60), m = min % 60
  return [h && `${h} h`, (m || !h) && `${m} min`].filter(Boolean).join(' ')
}

export const dataBR = (iso: string) => iso.split('-').reverse().join('/')

export const reais = (centavos: number) =>
  ((Math.round(centavos) || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

/** "2026-12" vira "dezembro de 2026". */
export const nomeMes = (ym: string) => new Date(`${ym}-15T12:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })

/**
 * Campo de dinheiro: os números entram pelos centavos (1, 12, 123 viram 0,01, 0,12, 1,23).
 * Apagar além do 0,00 deixa vazio, porque vazio e zero são respostas diferentes.
 */
export function digitarDinheiro(texto: string, antes: string): string {
  // Um valor já salvo com mais casas (kWh a 0,9512) mantém as casas enquanto é editado.
  const casas = Math.max(2, antes.split(',')[1]?.length ?? 0)
  const digitos = texto.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
  if (!digitos) return ''
  if (digitos.length > 9) return antes
  if (digitos === '0' && texto.length < antes.length && !/[1-9]/.test(antes)) return ''
  return mostrarDecimal(Number(digitos), casas, casas)
}
