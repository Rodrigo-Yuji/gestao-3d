import { contem, type Custo } from '../calculo'
import { nomeVariacao, variacoesVivas, type CatalogoCompleto } from '../dados/catalogo'
import { nomeMaterial } from '../dados/estoque'
import type { Ficha } from '../dados/tipos'
import { duracao, lerDecimal, mostrarDecimal, quantia, reais } from '../numeros'
import { Campo, Selecao } from './pecas'

/** Ficha técnica enquanto é digitada. */
export interface Rascunho {
  ih: string; im: string; th: string; tm: string
  itens: { material_id: string; quantidade: string; descarte: string; uso: string }[]
  componentes: { variacao_id: string; quantidade: string }[]
}
export const RASCUNHO_VAZIO: Rascunho = { ih: '', im: '', th: '', tm: '', itens: [], componentes: [] }

export function abrirFicha(f: Ficha): Rascunho {
  const partes = (min: number) => (min ? [String(Math.floor(min / 60)), String(min % 60)] : ['', ''])
  const [ih, im] = partes(f.impressao_min), [th, tm] = partes(f.trabalho_min)
  return {
    ih, im, th, tm,
    itens: f.itens.map(i => ({ material_id: i.material_id, quantidade: mostrarDecimal(i.quantidade_mil, 3, 0), descarte: i.descarte_mil ? mostrarDecimal(i.descarte_mil, 3, 0) : '', uso: i.uso ?? '' })),
    componentes: f.componentes.map(c => ({ variacao_id: c.variacao_id, quantidade: String(c.quantidade) })),
  }
}

export function lerFicha(r: Rascunho): { ficha: Ficha } | { erro: string } {
  const tempo = (h: string, m: string) => {
    const a = lerDecimal(h, 0), b = lerDecimal(m, 0)
    return a === undefined || b === undefined || (a ?? 0) > 10_000 ? null : (a ?? 0) * 60 + (b ?? 0)
  }
  const impressao_min = tempo(r.ih, r.im), trabalho_min = tempo(r.th, r.tm)
  if (impressao_min == null || trabalho_min == null) return { erro: 'Os tempos precisam ser números inteiros.' }
  const ficha: Ficha = { impressao_min, trabalho_min, itens: [], componentes: [] }
  for (const i of r.itens) {
    const quantidade_mil = lerDecimal(i.quantidade, 3), descarte_mil = lerDecimal(i.descarte, 3)
    if (!i.material_id) return { erro: 'Escolha o material de cada linha ou remova a linha.' }
    if (quantidade_mil == null || descarte_mil === undefined) return { erro: 'Informe a quantidade de cada material, como 12,5.' }
    ficha.itens.push({ material_id: i.material_id, quantidade_mil, descarte_mil: descarte_mil ?? 0, ...(i.uso.trim() && { uso: i.uso.trim() }) })
  }
  for (const c of r.componentes) {
    const quantidade = lerDecimal(c.quantidade, 0)
    if (!c.variacao_id) return { erro: 'Escolha o produto de cada linha do kit ou remova a linha.' }
    if (!quantidade) return { erro: 'Informe a quantidade de cada produto do kit.' }
    ficha.componentes.push({ variacao_id: c.variacao_id, quantidade })
  }
  return { ficha }
}

/** Gramas de filamento de cada parte da peça, com o descarte. Vazio se nenhuma linha diz para que serve. */
export function filamentoPorParte(itens: Rascunho['itens']): { nome: string; mil: number }[] {
  const partes = new Map<string, { nome: string; mil: number }>()
  for (const i of itens) {
    const nome = i.uso.trim(), chave = nome.toLocaleLowerCase('pt-BR')
    const p = partes.get(chave) ?? { nome: nome || 'Sem indicação', mil: 0 }
    p.mil += (lerDecimal(i.quantidade, 3) ?? 0) + (lerDecimal(i.descarte, 3) ?? 0)
    partes.set(chave, p)
  }
  return [...partes.keys()].some(Boolean) ? [...partes.values()] : []
}

export function EditorFicha({ valor: r, mudar, catalogo, propria }: { valor: Rascunho; mudar: (r: Rascunho) => void; catalogo: CatalogoCompleto; propria?: string }) {
  const materiais = [...catalogo.materiais.values()].sort((a, b) => nomeMaterial(a).localeCompare(nomeMaterial(b), 'pt-BR'))
  const opcoes = (tipo: string, atual: string) => materiais
    .filter(m => m.tipo === tipo && (m.id === atual || (m.ativo && !m.excluido_em)))
    .map((m): [string, string] => [m.id, nomeMaterial(m)])
  const tipoDe = (i: Rascunho['itens'][number]) => catalogo.materiais.get(i.material_id)?.tipo
  const kits = variacoesVivas(catalogo).filter(v => !propria || !contem(v.id, propria, catalogo.variacoes))
    .map((v): [string, string] => [v.id, nomeVariacao(v, catalogo)]).sort((a, b) => a[1].localeCompare(b[1], 'pt-BR'))
  const trocar = (n: number, d: Partial<Rascunho['itens'][number]>) => mudar({ ...r, itens: r.itens.map((i, k) => (k === n ? { ...i, ...d } : i)) })
  const trocarKit = (n: number, d: Partial<Rascunho['componentes'][number]>) => mudar({ ...r, componentes: r.componentes.map((i, k) => (k === n ? { ...i, ...d } : i)) })
  const tirar = (n: number) => mudar({ ...r, itens: r.itens.filter((_, k) => k !== n) })

  const grupo = (tipo: 'filamento' | 'insumo') => {
    const primeiros = opcoes(tipo, '')
    const partes = tipo === 'filamento' ? filamentoPorParte(r.itens.filter(i => tipoDe(i) === tipo)) : []
    return (
      <section className="cartao">
        <h2>{tipo === 'filamento' ? 'Filamento' : 'Insumos'}</h2>
        {r.itens.map((i, n) => tipoDe(i) !== tipo ? null : (
          <div className={`linha-ficha${tipo === 'filamento' ? ' com-uso' : ''}`} key={n}>
            <Selecao rotulo="Material" valor={i.material_id} mudar={v => trocar(n, { material_id: v })} opcoes={opcoes(tipo, i.material_id)} />
            {tipo === 'filamento' && <Campo rotulo="Para quê" placeholder="Ex.: base" maxLength={40} valor={i.uso} mudar={v => trocar(n, { uso: v })} />}
            <Campo rotulo={tipo === 'filamento' ? 'Na peça' : 'Quantidade'} depois={catalogo.materiais.get(i.material_id)?.unidade} numerico valor={i.quantidade} mudar={v => trocar(n, { quantidade: v })} />
            {tipo === 'filamento' && <Campo rotulo="Descarte" depois="g" numerico valor={i.descarte} mudar={v => trocar(n, { descarte: v })} />}
            <button type="button" className="texto perigo" onClick={() => tirar(n)}>Remover</button>
          </div>
        ))}
        {tipo === 'filamento' && r.itens.some(i => tipoDe(i) === tipo) && <p className="suave">Descarte é o que se perde nas trocas de cor, na torre e na purga. O fatiador mostra esse número.</p>}
        {partes.length > 0 && <>
          <h3>Filamento por parte, com descarte</h3>
          <dl className="conta">{partes.map(p => <div key={p.nome}><dt>{p.nome}</dt><dd>{quantia(p.mil, 'g')}</dd></div>)}</dl>
        </>}
        {primeiros.length
          ? <button type="button" onClick={() => mudar({ ...r, itens: [...r.itens, { material_id: (primeiros.find(([id]) => !r.itens.some(i => i.material_id === id)) ?? primeiros[0])[0], quantidade: '', descarte: '', uso: '' }] })}>Adicionar {tipo}</button>
          : <p className="suave">Cadastre {tipo === 'filamento' ? 'um filamento' : 'um insumo'} no Estoque para usar aqui.</p>}
      </section>
    )
  }

  return (
    <>
      <section className="cartao">
        <h2>Tempo</h2>
        <div className="grade">
          <div className="dupla"><Campo rotulo="Impressão" depois="h" numerico valor={r.ih} mudar={ih => mudar({ ...r, ih })} /><Campo rotulo="Minutos de impressão" depois="min" numerico valor={r.im} mudar={im => mudar({ ...r, im })} /></div>
          <div className="dupla"><Campo rotulo="Seu trabalho" depois="h" numerico valor={r.th} mudar={th => mudar({ ...r, th })} /><Campo rotulo="Minutos de trabalho" depois="min" numerico valor={r.tm} mudar={tm => mudar({ ...r, tm })} /></div>
        </div>
      </section>
      {grupo('filamento')}
      {grupo('insumo')}
      {(kits.length > 0 || r.componentes.length > 0) && <section className="cartao">
        <h2>Kit</h2>
        <p className="suave">Se for um kit, escolha os produtos que vão dentro. O custo deles é somado.</p>
        {r.componentes.map((c, n) => (
          <div className="linha-ficha" key={n}>
            <Selecao rotulo="Produto" vazio="Escolha" valor={c.variacao_id} mudar={v => trocarKit(n, { variacao_id: v })}
              opcoes={kits.some(([id]) => id === c.variacao_id) || !c.variacao_id ? kits : [[c.variacao_id, 'Produto na lixeira'], ...kits]} />
            <Campo rotulo="Quantidade" numerico valor={c.quantidade} mudar={v => trocarKit(n, { quantidade: v })} />
            <button type="button" className="texto perigo" onClick={() => mudar({ ...r, componentes: r.componentes.filter((_, k) => k !== n) })}>Remover</button>
          </div>
        ))}
        <button type="button" onClick={() => mudar({ ...r, componentes: [...r.componentes, { variacao_id: '', quantidade: '1' }] })}>Adicionar produto ao kit</button>
      </section>}
    </>
  )
}

export function LinhaConta({ nome, detalhe, valor, forte }: { nome: string; detalhe?: string; valor: number; forte?: boolean }) {
  return <div className={forte ? 'conta-total' : undefined}><dt>{nome}{detalhe && <small>{detalhe}</small>}</dt><dd>{reais(valor)}</dd></div>
}

/** A conta aberta do custo de uma unidade. */
export function ContaCusto({ custo: c, catalogo: { config } }: { custo: Custo; catalogo: CatalogoCompleto }) {
  return (
    <>
      <dl className="conta">
        {c.filamentos.map(p => <LinhaConta key={p.material.id} nome={nomeMaterial(p.material)} valor={p.centavos}
          detalhe={quantia(p.quantidade_mil, 'g') + (p.descarte_mil ? ` + ${quantia(p.descarte_mil, 'g')} de descarte` : '')} />)}
        {c.impressao_min > 0 && <>
          <LinhaConta nome="Energia" detalhe={`${duracao(c.impressao_min)} a ${config?.consumo_watts ?? 0} W`} valor={c.energia} />
          <LinhaConta nome="Desgaste da impressora" detalhe={`${duracao(c.impressao_min)} a ${reais(config?.desgaste_hora_centavos ?? 0)}/h`} valor={c.desgaste} />
        </>}
        <LinhaConta nome="Falhas" detalhe={`${mostrarDecimal(config?.falhas_bp ?? 0, 2, 0)}% sobre filamento, energia e desgaste`} valor={c.falhas} />
        <LinhaConta forte nome="Produção" valor={c.producao} />
        <LinhaConta nome="Mão de obra" detalhe={`${duracao(c.trabalho_min)} a ${reais(config?.hora_trabalho_centavos ?? 0)}/h`} valor={c.trabalho} />
        {c.insumos.map(p => <LinhaConta key={p.material.id} nome={nomeMaterial(p.material)} detalhe={quantia(p.quantidade_mil, p.material.unidade)} valor={p.centavos} />)}
        <LinhaConta forte nome="Custo total" valor={c.total} />
      </dl>
      {c.faltando.length > 0 && <p className="aviso">O custo real é maior. Falta: {c.faltando.join(', ')}.</p>}
    </>
  )
}
