import { describe, expect, it } from 'vitest'
import { dataBR, dataValida, digitarData } from '../src/numeros'

const mostrar = (v: string) => (/^\d{4}-/.test(v) ? dataBR(v) : v)
/** Digita tecla por tecla, com o cursor onde o app deixa. */
function teclar(inicial: string, cursor: number, teclas: string) {
  let v = inicial, c = cursor
  for (const k of teclas) {
    const t = mostrar(v)
    const r = k === '<' ? digitarData(t.slice(0, Math.max(0, c - 1)) + t.slice(c), t, Math.max(0, c - 1)) : digitarData(t.slice(0, c) + k + t.slice(c), t, c + 1)
    v = r.valor; c = r.cursor
  }
  return v
}

describe('campo de data', () => {
  it('aceita 25122026 direto, com barras ou por cima de outra data', () => {
    expect(teclar('', 0, '25122026')).toBe('2026-12-25')
    expect(teclar('', 0, '25/12/2026')).toBe('2026-12-25')
    expect(teclar('', 0, '5/1/2027')).toBe('2027-01-05')
    expect(teclar('2026-12-28', 0, '25122026')).toBe('2026-12-25')
    expect(teclar('2026-12-28', 0, '05/03/2027')).toBe('2027-03-05')
  })
  it('nunca troca o que foi digitado enquanto está incompleto', () => {
    expect(teclar('', 0, '2512')).toBe('25/12')
    expect(teclar('', 0, '251220')).toBe('25/12/20')
    expect(teclar('2026-12-25', 10, '<')).toBe('25/12/202')
    expect(teclar('2026-12-25', 10, '<7')).toBe('2027-12-25')
    expect(teclar('2026-12-25', 10, '<<<<<<<<<<')).toBe('')
  })
  it('aceita colar e recusa data que não existe', () => {
    expect(digitarData('2026-12-25', '').valor).toBe('2026-12-25')
    expect(digitarData('5/1/2027', '').valor).toBe('2027-01-05')
    expect(digitarData('31022026', '').valor).toBe('31/02/2026')
    expect(['2028-02-29', '2026-02-29', '0002-12-25', '2026-13-01', '25/12', ''].map(dataValida)).toEqual([true, false, false, false, false, false])
  })
})
