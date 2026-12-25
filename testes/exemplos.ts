import type { DadosDe } from '../src/dados/banco'

export const PLA: DadosDe<'materiais'> = {
  tipo: 'filamento', nome: null, marca: 'X', material: 'PLA', cor: 'Preto', unidade: 'g',
  preco_centavos: 10000, embalagem_mil: 1_000_000, minimo_mil: 200_000, ativo: true,
}
export const CAIXA: DadosDe<'materiais'> = {
  tipo: 'insumo', nome: 'Caixa', marca: null, material: null, cor: null, unidade: 'un',
  preco_centavos: 5000, embalagem_mil: 25_000, minimo_mil: null, ativo: true,
}
export const CONFIG: DadosDe<'configuracoes'> = {
  kwh_centesimos_centavo: 10000, consumo_watts: 100, desgaste_hora_centavos: 50, hora_trabalho_centavos: 3000, falhas_bp: 1000, imposto_bp: 500, margem_bp: 3000, negocio_nome: null, negocio_contato: null,
}
