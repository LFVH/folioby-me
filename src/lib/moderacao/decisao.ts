// Decisão a partir das notas. Função pura: é o que mais merece teste.
import type { Limiares } from './config'

export type StatusModeracao = 'PENDENTE' | 'APROVADO' | 'EM_REVISAO' | 'REPROVADO'

// Nota de 0 a 1 por categoria (sexual, violence, harassment, ...), como a API devolve.
export type Notas = Record<string, number>

export interface Decisao {
  status: StatusModeracao
  categoria: string | null
  nota: number
}

// Várias chamadas (texto, cada imagem, cada quadro de um GIF) viram uma só: fica a pior nota de cada categoria.
export function juntarNotas(lista: Notas[]): Notas {
  const resultado: Notas = {}
  for (const notas of lista) {
    for (const [categoria, nota] of Object.entries(notas)) {
      if (typeof nota !== 'number' || !Number.isFinite(nota)) continue
      resultado[categoria] = Math.max(resultado[categoria] ?? 0, nota)
    }
  }
  return resultado
}

export function maiorNota(notas: Notas): { categoria: string | null; nota: number } {
  let categoria: string | null = null
  let nota = 0
  for (const [nome, valor] of Object.entries(notas)) {
    if (valor > nota) {
      categoria = nome
      nota = valor
    }
  }
  return { categoria, nota }
}

// Abaixo do limiar de revisão aprova; a partir do de bloqueio reprova; entre os dois vai para revisão humana.
export function decidir(notas: Notas, limiares: Limiares): Decisao {
  const { categoria, nota } = maiorNota(notas)
  if (nota >= limiares.bloqueio) return { status: 'REPROVADO', categoria, nota }
  if (nota >= limiares.revisao) return { status: 'EM_REVISAO', categoria, nota }
  return { status: 'APROVADO', categoria, nota }
}
