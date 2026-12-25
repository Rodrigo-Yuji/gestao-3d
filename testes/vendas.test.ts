import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { Banco, contarPendentes, criar, salvar } from '../src/dados/banco'
import { criarBackup, lerBackup, restaurarBackup } from '../src/dados/backup'
import { sincronizar } from '../src/dados/sincronizar'
import type { Personalizacao } from '../src/dados/tipos'
import { adicionarProduto, apagarDadosPessoais, atualizarCustos, criarPedido, exportarCliente, itensDe, mudarEtapa, pagamentosDe, salvarItem } from '../src/dados/vendas'
import { crc16, custoAvulso, custoUnitario, lerPix, linkWhatsApp, normalizarChave, PERSONALIZACAO_VAZIA, resumir, textoOrcamento } from '../src/pedidos'
import { CONFIG, PLA } from './exemplos'
import { Servidor } from './servidor'

let n = 0
/** Placa: 100 g de PLA (R$ 10), 1 h de impressão e 6 min de trabalho (R$ 3). Custo: (10 + 0,10 + 0,50) x 1,1 + 3 = R$ 14,66. */
async function loja() {
  const b = new Banco(`vendas-${n++}`)
  await salvar(b, 'configuracoes', 'padrao', CONFIG)
  await criar(b, 'canais', { nome: 'Loja', taxa_bp: 1000, taxa_fixa_centavos: 200, taxa_fixa_por_unidade: false, ativo: true })
  const material_id = await criar(b, 'materiais', PLA)
  const produto_id = await criar(b, 'produtos', { nome: 'Placa', categoria: null, descricao: null, situacao: 'ativo' })
  const variacao = await criar(b, 'variacoes', { produto_id, nome: 'Pix', impressao_min: 60, trabalho_min: 6, itens: [{ material_id, quantidade_mil: 90_000, descarte_mil: 10_000 }], componentes: [], preco_centavos: 5000, ativa: true })
  const pedido = await criarPedido(b, { nome: 'Maria' })
  const item = await adicionarProduto(b, pedido, variacao, 2, 5000)
  const ler = async () => { const p = (await b.pedidos.get(pedido))!; return { p, itens: await itensDe(b, pedido), r: resumir(p, await itensDe(b, pedido), await pagamentosDe(b, pedido)) } }
  const personalizar = async (d: Partial<Personalizacao>) => salvarItem(b, (await b.itens_pedido.get(item))!, { personalizacao: { ...PERSONALIZACAO_VAZIA, ...d } })
  const pagar = (tipo: 'recebido' | 'devolvido', valor_centavos: number) => criar(b, 'pagamentos', { pedido_id: pedido, tipo, valor_centavos, forma: 'pix', data: '2026-12-25', observacao: 'da Maria' })
  return { b, pedido, item, material_id, ler, personalizar, pagar }
}
const pix = (chave = 'maria@loja.com') => {
  const campo = (id: string, v: string) => id + String(v.length).padStart(2, '0') + v
  const t = campo('00', '01') + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)) + '52040000530398654041.005802BR' + campo('59', 'MARIA SILVA') + campo('60', 'SAO PAULO') + '62070503***6304'
  return t + crc16(t)
}

describe('valores do pedido', () => {
  it('bate com a conta feita à mão', async () => {
    const { b, pedido, ler } = await loja()
    await salvar(b, 'pedidos', pedido, { desconto_bp: 1000, frete_centavos: 2000, frete_custo_centavos: 1800 })
    const { itens, r } = await ler()
    expect(custoUnitario(itens[0].custo)).toBe(1466)
    // 100 - 10% = 90; lucro = 90 + 2 - 29,32 - 9 - 2 - 4,50 = 47,18
    expect(r).toMatchObject({ subtotal: 10000, desconto: 1000, produtos: 9000, total: 11000, custo: 2932, trabalho: 600, taxa: 900, fixa: 200, imposto: 450, frete: 200, lucro: 4718, faltando: [] })
  })
  it('guarda o custo e a taxa do dia, e só muda quando você pede', async () => {
    const { b, pedido, material_id, ler } = await loja()
    await salvar(b, 'materiais', material_id, { preco_centavos: 20000 })
    await salvar(b, 'canais', (await b.canais.toArray())[0].id, { taxa_bp: 2000 })
    expect((await ler()).r).toMatchObject({ custo: 2932, taxa: 1000 })
    await atualizarCustos(b, (await b.pedidos.get(pedido))!)
    expect((await ler()).r).toMatchObject({ custo: 5132, taxa: 2000, total: 10000 })
  })
  it('controla parcial, devolução e cancelamento', async () => {
    const { b, pedido, ler, pagar } = await loja()
    expect((await ler()).r.aReceber).toBe(0) // orçamento ainda não é venda
    expect(await mudarEtapa(b, pedido, 'dados')).toBe('')
    expect((await ler()).p.aceito_em).toBeTruthy()
    await pagar('recebido', 4000)
    expect((await ler()).r).toMatchObject({ recebido: 4000, aReceber: 6000, aDevolver: 0 })
    expect(await mudarEtapa(b, pedido, 'cancelado', ' ')).toMatch(/motivo/)
    expect(await mudarEtapa(b, pedido, 'cancelado', 'desistiu')).toBe('')
    expect((await ler()).r).toMatchObject({ aReceber: 0, aDevolver: 4000 })
    await pagar('devolvido', 4000)
    expect((await ler()).r.aDevolver).toBe(0)
  })
  it('avisa quando falta custo ou taxa, e numera em sequência', async () => {
    const { b } = await loja()
    await criar(b, 'canais', { nome: 'Outro', taxa_bp: null, taxa_fixa_centavos: null, taxa_fixa_por_unidade: false, ativo: true })
    const id = await criarPedido(b, null)
    expect(await mudarEtapa(b, id, 'dados')).toMatch(/item/)
    await criar(b, 'itens_pedido', { pedido_id: id, variacao_id: null, descricao: 'Avulso', quantidade: 1, preco_centavos: 1000, custo: custoAvulso(null), personalizacao: null })
    const p = (await b.pedidos.get(id))!
    expect(p.numero).toBe(2)
    expect(resumir(p, await itensDe(b, id), []).faltando).toEqual(['custo do item avulso', 'taxa do canal'])
  })
})

describe('conferência antes de imprimir', () => {
  it('peça sem personalização imprime direto', async () => {
    const { b, pedido } = await loja()
    expect(await mudarEtapa(b, pedido, 'imprimindo')).toBe('')
  })
  it('com Pix, bloqueia até conferir tudo, e recomeça se a personalização mudar', async () => {
    const { b, pedido, ler, personalizar } = await loja()
    await personalizar({ tipo_chave: 'email', chave_pix: 'maria@loja.com' })
    expect(await mudarEtapa(b, pedido, 'fila')).toBe('')
    for (const e of ['imprimindo', 'acabamento', 'pronto', 'entregue'] as const) expect(await mudarEtapa(b, pedido, e)).toMatch(/QR.*recebedor.*prévia/)
    const anexo = await criar(b, 'anexos', { dono_id: pedido, tipo: 'arquivo', nome: 'p.png', url: null, caminho: 'c', tamanho: 1, apagado: false })
    await salvar(b, 'pedidos', pedido, { qr_lido: true, recebedor_conferido: true, previa_aprovada_em: '2026-12-25' })
    expect(await mudarEtapa(b, pedido, 'imprimindo')).toMatch(/prévia/) // data sem anexo não basta
    await salvar(b, 'pedidos', pedido, { previa_anexo_id: anexo })
    expect(await mudarEtapa(b, pedido, 'imprimindo')).toBe('')
    await personalizar({ tipo_chave: 'email', chave_pix: 'outra@loja.com' })
    expect((await ler()).p).toMatchObject({ qr_lido: false, recebedor_conferido: false, previa_aprovada_em: null, previa_anexo_id: null })
    expect(await mudarEtapa(b, pedido, 'acabamento')).toMatch(/Antes de imprimir/)
  })
})

describe('Pix e WhatsApp', () => {
  it('lê o recebedor e recusa código alterado', () => {
    expect(crc16('123456789')).toBe('29B1') // valor de referência do CRC-16/CCITT-FALSE
    expect(lerPix(pix())).toEqual({ recebedor: 'MARIA SILVA', chave: 'maria@loja.com', valor: '1.00' })
    expect(lerPix(pix().replace('MARIA', 'MARIO'))).toBeNull()
    expect(lerPix(pix().slice(0, -3))).toBeNull()
    expect(lerPix('oi')).toBeNull()
  })
  it('valida a chave pelo tipo', () => {
    expect(normalizarChave('cpf', '123.456.789-09')).toBe('12345678909')
    expect(normalizarChave('cnpj', '12.ABC.345/01DE-35')).toBe('12ABC34501DE35')
    expect(normalizarChave('celular', '(11) 91234-5678')).toBe('+5511912345678')
    expect(normalizarChave('celular', '+5511912345678')).toBe('+5511912345678')
    expect(normalizarChave('email', 'x')).toBeNull()
    expect(normalizarChave('aleatoria', '123')).toBeNull()
  })
  it('monta o link e o texto', async () => {
    expect(linkWhatsApp('(11) 91234-5678', 'a b')).toBe('https://wa.me/5511912345678?text=a%20b')
    const { b, ler } = await loja()
    const { p, itens } = await ler()
    const t = textoOrcamento({ ...p, validade: '2027-01-01' }, itens, (await b.clientes.toArray())[0], 'Minha Loja').replace(/\u00a0/g, ' ')
    expect(t).toBe('*Orçamento 1* - Minha Loja\nCliente: Maria\n\n2x Placa (Pix): R$ 100,00\n\n*Total: R$ 100,00*\n\nVálido até 01/01/2027')
  })
})

describe('dados pessoais e envio', () => {
  it('apaga tudo do cliente, inclusive arquivos em outro aparelho, e mantém os valores', async () => {
    const { b, pedido, item, ler, personalizar, pagar } = await loja()
    const s = new Servidor(), outro = new Banco(`vendas-outro-${n++}`)
    await personalizar({ nome: 'Maria', chave_pix: 'maria@loja.com', tipo_chave: 'email' })
    await pagar('recebido', 10000)
    await b.arquivos.put({ caminho: 'logo', blob: new Blob(['x']), enviar: 1 })
    await criar(b, 'anexos', { dono_id: item, tipo: 'arquivo', nome: 'logo-maria.png', url: null, caminho: 'logo', tamanho: 1, apagado: false })
    await sincronizar(b, s); await sincronizar(outro, s)
    expect(s.ordem).toEqual(['configuracoes', 'canais', 'materiais', 'produtos', 'variacoes', 'clientes', 'pedidos', 'itens_pedido', 'pagamentos', 'anexos'])
    await outro.arquivos.put({ caminho: 'logo', blob: new Blob(['x']), enviar: 0 })
    const cliente = (await b.clientes.toArray())[0]
    expect(JSON.stringify(await exportarCliente(b, cliente))).toContain('logo-maria.png')

    expect(await apagarDadosPessoais(b, cliente.id)).toMatch(/Entregue ou cancele/)
    await mudarEtapa(b, pedido, 'cancelado', 'Maria desistiu')
    const antes = (await ler()).r
    expect(await apagarDadosPessoais(b, cliente.id)).toBe('')
    expect((await ler()).r).toEqual(antes)
    await sincronizar(b, s); await sincronizar(outro, s)
    expect(s.arquivos.size).toBe(0)
    expect(await outro.arquivos.count()).toBe(0)
    expect(await contarPendentes(b)).toBe(0)
    expect(JSON.stringify([...s.dados.values()])).not.toMatch(/maria/i)
    expect(JSON.stringify(await criarBackup(outro))).not.toMatch(/maria/i)
  })
  it('o backup leva e traz os pedidos', async () => {
    const { b, personalizar, pagar, ler } = await loja()
    await personalizar({ nome: 'Maria' }); await pagar('recebido', 500)
    const novo = new Banco(`vendas-novo-${n++}`)
    await restaurarBackup(novo, lerBackup(JSON.stringify(await criarBackup(b))))
    expect(resumir((await novo.pedidos.toArray())[0], await novo.itens_pedido.toArray(), await novo.pagamentos.toArray())).toEqual((await ler()).r)
  })
})
