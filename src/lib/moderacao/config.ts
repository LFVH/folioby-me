// Configuração da moderação, lida das variáveis de ambiente.

export type ModoModeracao = 'desligado' | 'sombra' | 'ativo'

export interface Limiares {
  revisao: number
  bloqueio: number
}

export const PROVEDOR = 'openai'
export const MODELO = 'omni-moderation-latest'
export const URL_API = 'https://api.openai.com/v1/moderations'

// 5 s por chamada e 1 nova tentativa: a moderação roda no meio de uma rota e não pode segurar o usuário.
export const TEMPO_LIMITE_MS = 5000
export const TENTATIVAS = 2

// A API aceita 1 imagem por chamada e recusa AVIF (sessão 1). Toda imagem vira JPEG de até 768 px.
export const LADO_MAXIMO_PX = 768
// Acima disso a imagem nem é baixada: vai para revisão manual.
export const LIMITE_IMAGEM_BYTES = 20 * 1024 * 1024
// Imagem bomba: um PNG de 758 KB com 16000 x 16000 px custou 213 MB de memória para reduzir (medido em 04/12/2026).
// Acima de 100 milhões de pixels (uma foto de 108 MP passa por pouco) não decodifica: vai para revisão manual.
export const LIMITE_PIXELS = 100_000_000
// GIF ou WebP animado: no máximo 4 quadros (início, 25%, 50%, 75%).
export const QUADROS_ANIMACAO = 4
export const CHAMADAS_EM_PARALELO = 5
export const LIMITE_TEXTO_CARACTERES = 10_000

// Ponto de partida para o modo sombra, tirado da sessão 1 (limpo mais alto 0,19; impróprio mais baixo 0,38).
// Não são os números finais: a sessão 8 calibra com o conjunto de teste.
export const LIMIARES_PADRAO: Limiares = { revisao: 0.3, bloqueio: 0.8 }

const MODOS: ModoModeracao[] = ['desligado', 'sombra', 'ativo']

export function lerModo(env: Record<string, string | undefined> = process.env): ModoModeracao {
  const valor = env.MODERACAO_MODO?.trim().toLowerCase()
  if (!valor) return 'desligado'
  if (MODOS.includes(valor as ModoModeracao)) return valor as ModoModeracao
  console.error('MODERACAO_MODO inválido, usando "desligado":', valor)
  return 'desligado'
}

function lerNota(valor: string | undefined): number | null {
  if (valor === undefined || valor.trim() === '') return null
  const numero = Number(valor)
  return Number.isFinite(numero) && numero > 0 && numero <= 1 ? numero : NaN
}

export function lerLimiares(env: Record<string, string | undefined> = process.env): Limiares {
  const revisao = lerNota(env.MODERACAO_LIMIAR_REVISAO) ?? LIMIARES_PADRAO.revisao
  const bloqueio = lerNota(env.MODERACAO_LIMIAR_BLOQUEIO) ?? LIMIARES_PADRAO.bloqueio

  if (Number.isNaN(revisao) || Number.isNaN(bloqueio) || revisao >= bloqueio) {
    console.error('Limiares de moderação inválidos (precisam estar entre 0 e 1, revisão menor que bloqueio). Usando o padrão.')
    return { ...LIMIARES_PADRAO }
  }
  return { revisao, bloqueio }
}
