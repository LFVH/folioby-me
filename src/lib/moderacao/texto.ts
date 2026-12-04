// Junta os textos de um item num só, para uma chamada só à API.
import { LIMITE_TEXTO_CARACTERES } from './config'

export function juntarTextos(partes: unknown[]): string {
  const textos = partes
    .filter((parte): parte is string => typeof parte === 'string')
    .map((parte) => parte.trim())
    .filter(Boolean)
  return [...new Set(textos)].join('\n').slice(0, LIMITE_TEXTO_CARACTERES)
}

// Nós do TipTap cujo conteúdo é texto corrido; nos outros (doc, listas, citação) cada filho é uma linha.
const BLOCOS_DE_TEXTO = new Set(['paragraph', 'heading', 'codeBlock'])

function textoDoNo(no: unknown): string {
  if (!no || typeof no !== 'object') return ''
  const { type, text, content } = no as { type?: unknown; text?: unknown; content?: unknown }
  if (typeof text === 'string') return text
  if (type === 'hardBreak') return '\n'
  if (!Array.isArray(content)) return ''
  const separador = typeof type === 'string' && BLOCOS_DE_TEXTO.has(type) ? '' : '\n'
  return content.map(textoDoNo).filter(Boolean).join(separador)
}

// A bio é gravada como JSON do TipTap (ou texto simples, nos registros antigos). Extrai só o texto visível.
export function textoDoTiptap(doc: unknown): string {
  const bruto = typeof doc === 'string' ? doc : textoDoNo(doc)
  return bruto
    .split('\n')
    .map((linha) => linha.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, LIMITE_TEXTO_CARACTERES)
}
