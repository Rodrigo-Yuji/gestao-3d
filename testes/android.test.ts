import { expect, it } from 'vitest'

it('o arquivo chega inteiro ao app Android, em pedaços', async () => {
  const partes: string[] = [], pedidos: string[] = []
  let acabou: () => void = () => {}
  const fim = new Promise<void>(r => { acabou = r })
  Object.assign(globalThis, { GestaoApp: { abrirArquivo: (n: string, t: string) => (pedidos.push(n, t), true), parte: (b: string) => (partes.push(b), true), fecharArquivo: () => acabou() } })
  const { baixarBlob } = await import('../src/ui/android')
  const dados = Uint8Array.from({ length: 2_000_003 }, (_, i) => (i * 7) % 256)
  baixarBlob(new Blob([dados], { type: 'application/zip' }), 'b.zip')
  await fim
  expect(pedidos).toEqual(['b.zip', 'application/zip'])
  expect(partes.length).toBe(3)
  expect(Buffer.concat(partes.map(p => Buffer.from(p, 'base64'))).equals(Buffer.from(dados))).toBe(true)
})
