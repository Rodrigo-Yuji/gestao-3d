import { strToU8, zipSync } from 'fflate'

export type Celula = string | number | null | { centavos: number }
export interface Aba { nome: string; titulos: string[]; linhas: Celula[][] }

/** Texto que começa com estes sinais seria executado como fórmula ao abrir o CSV. */
const seguro = (t: string) => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t)
const arredondar = (c: number) => Math.round(c) / 100

export function csv({ titulos, linhas }: Aba): string {
  const campo = (c: Celula) => {
    const t = c == null ? '' : typeof c === 'object' ? arredondar(c.centavos).toFixed(2).replace('.', ',') : typeof c === 'number' ? String(c).replace('.', ',') : seguro(c)
    return /[";\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  // O BOM faz o Excel ler os acentos; ponto e vírgula é o separador do Excel em português.
  return '\ufeff' + [titulos, ...linhas].map(l => l.map(campo).join(';')).join('\r\n') + '\r\n'
}

const xml = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const coluna = (n: number): string => (n < 26 ? '' : coluna(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26))

export function xlsx(abas: Aba[]): Uint8Array<ArrayBuffer> {
  const cab = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', ns = 'http://schemas.openxmlformats.org/'
  const texto = (ref: string, t: string, s = 0) => `<c r="${ref}" t="inlineStr" s="${s}"><is><t xml:space="preserve">${xml(t)}</t></is></c>`
  const folha = (a: Aba) => {
    const linhas = [a.titulos.map((t, c) => texto(`${coluna(c)}1`, t, 2)), ...a.linhas.map((l, n) => l.map((v, c) => {
      const ref = `${coluna(c)}${n + 2}`
      return v == null ? '' : typeof v === 'object' ? `<c r="${ref}" s="1"><v>${arredondar(v.centavos)}</v></c>` : typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : texto(ref, v)
    }))]
    const largura = (c: number) => Math.min(45, a.linhas.reduce((m, l) => Math.max(m, typeof l[c] === 'string' ? l[c].length : 12), a.titulos[c].length)) + 2
    const cols = a.titulos.map((_, c) => `<col min="${c + 1}" max="${c + 1}" width="${largura(c)}" customWidth="1"/>`).join('')
    return `${cab}<worksheet xmlns="${ns}spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${linhas.map((l, n) => `<row r="${n + 1}">${l.join('')}</row>`).join('')}</sheetData></worksheet>`
  }
  const tipo = 'application/vnd.openxmlformats-', rel = `${ns}officeDocument/2006/relationships`
  const arquivos: Record<string, string> = {
    '[Content_Types].xml': `${cab}<Types xmlns="${ns}package/2006/content-types"><Default Extension="rels" ContentType="${tipo}package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${tipo}officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${tipo}officedocument.spreadsheetml.styles+xml"/>${abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${tipo}officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`,
    '_rels/.rels': `${cab}<Relationships xmlns="${ns}package/2006/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `${cab}<workbook xmlns="${ns}spreadsheetml/2006/main" xmlns:r="${rel}"><sheets>${abas.map((a, i) => `<sheet name="${xml(a.nome)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `${cab}<Relationships xmlns="${ns}package/2006/relationships">${abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${rel}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${abas.length + 1}" Type="${rel}/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': `${cab}<styleSheet xmlns="${ns}spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="&quot;R$&quot;\\ #,##0.00;[Red]\\-&quot;R$&quot;\\ #,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`,
  }
  abas.forEach((a, i) => { arquivos[`xl/worksheets/sheet${i + 1}.xml`] = folha(a) })
  return new Uint8Array(zipSync(Object.fromEntries(Object.entries(arquivos).map(([n, t]) => [n, strToU8(t)]))))
}
