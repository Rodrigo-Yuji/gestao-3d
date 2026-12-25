import { useEffect, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { salvar } from '../dados/banco'
import { useDados } from '../dados/contexto'
import type { Configuracoes } from '../dados/tipos'
import { lerDecimal, mostrarDecimal, reais } from '../numeros'
import { Campo } from '../ui/pecas'

type Chave = 'kwh_centesimos_centavo' | 'consumo_watts' | 'desgaste_hora_centavos' | 'hora_trabalho_centavos' | 'falhas_bp' | 'imposto_bp' | 'margem_bp'
interface Def { rotulo: string; casas: number; antes?: string; depois?: string; ajuda: string; max?: number }
const CAMPOS: Record<Chave, Def> = {
  kwh_centesimos_centavo: { rotulo: 'Preço do kWh', casas: 4, antes: 'R$', ajuda: 'Valor total da conta de luz dividido pelos kWh usados.' },
  consumo_watts: { rotulo: 'Consumo médio da impressora', casas: 0, depois: 'W', ajuda: 'Média durante a impressão, não a potência máxima.' },
  desgaste_hora_centavos: { rotulo: 'Desgaste por hora', casas: 2, antes: 'R$', ajuda: 'Preço da impressora e das peças dividido pelas horas de vida útil.' },
  falhas_bp: { rotulo: 'Falhas', casas: 2, depois: '%', ajuda: 'Acréscimo para cobrir impressões perdidas.', max: 10000 },
  hora_trabalho_centavos: { rotulo: 'Valor da sua hora', casas: 2, antes: 'R$', ajuda: 'Usado no tempo de preparo, acabamento e montagem.' },
  imposto_bp: { rotulo: 'Impostos', casas: 2, depois: '%', ajuda: 'Se não paga imposto sobre a venda, digite 0.', max: 9999 },
  margem_bp: { rotulo: 'Margem desejada', casas: 2, depois: '%', ajuda: 'Parte do preço de venda que sobra como lucro.', max: 9999 },
}
const GRUPOS: [string, Chave[]][] = [
  ['Impressora', ['kwh_centesimos_centavo', 'consumo_watts', 'desgaste_hora_centavos', 'falhas_bp']],
  ['Trabalho e venda', ['hora_trabalho_centavos', 'imposto_bp', 'margem_bp']],
]
const CHAVES = Object.keys(CAMPOS) as Chave[]
const paraTextos = (c?: Configuracoes) =>
  Object.fromEntries(CHAVES.map(k => [k, mostrarDecimal(c?.[k], CAMPOS[k].casas)])) as Record<Chave, string>

export function Custos() {
  const { banco } = useDados()
  const carregado = useLiveQuery(async () => ({ linha: await banco.configuracoes.get('padrao') }), [banco])
  const [textos, setTextos] = useState(paraTextos())
  const [mexido, setMexido] = useState(false)
  const [erros, setErros] = useState<Partial<Record<Chave, string>>>({})
  const [aviso, setAviso] = useState('')

  useEffect(() => { if (carregado && !mexido) setTextos(paraTextos(carregado.linha)) }, [carregado, mexido])
  if (!carregado) return null

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const valores = {} as Record<Chave, number | null>
    const novos: typeof erros = {}
    for (const k of CHAVES) {
      const v = lerDecimal(textos[k], CAMPOS[k].casas)
      const max = CAMPOS[k].max
      if (v === undefined) novos[k] = CAMPOS[k].casas ? `Digite um número com até ${CAMPOS[k].casas} casas, como 12,50.` : 'Digite um número inteiro.'
      else if (v !== null && max !== undefined && v > max) novos[k] = max === 9999 ? 'Precisa ser menor que 100%.' : 'O máximo é 100%.'
      else valores[k] = v
    }
    setErros(novos)
    if (Object.keys(novos).length) return setAviso('')
    await salvar(banco, 'configuracoes', 'padrao', valores)
    setMexido(false)
    setAviso('Custos salvos.')
  }

  const kwh = lerDecimal(textos.kwh_centesimos_centavo, 4), watts = lerDecimal(textos.consumo_watts, 0)
  return (
    <form onSubmit={enviar} noValidate>
      <h1>Custos</h1>
      <p className="suave">Use só valores seus. Deixe vazio o que ainda não souber.</p>
      {GRUPOS.map(([titulo, chaves]) => (
        <section className="cartao" key={titulo}>
          <h2>{titulo}</h2>
          <div className="grade">
            {chaves.map(k => <Campo key={k} rotulo={CAMPOS[k].rotulo} antes={CAMPOS[k].antes} depois={CAMPOS[k].depois}
              ajuda={CAMPOS[k].ajuda} erro={erros[k]} numerico valor={textos[k]}
              mudar={v => { setTextos(t => ({ ...t, [k]: v })); setMexido(true); setAviso('') }} />)}
          </div>
          {titulo === 'Impressora' && kwh != null && watts != null &&
            <p className="resultado">Energia por hora de impressão: <strong>{reais(kwh * watts / 100_000)}</strong></p>}
        </section>
      ))}
      <div className="barra-salvar">
        <button className="principal" disabled={!mexido}>Salvar custos</button>
        <span role="status">{aviso || (mexido ? 'Há alterações não salvas.' : '')}</span>
      </div>
    </form>
  )
}
