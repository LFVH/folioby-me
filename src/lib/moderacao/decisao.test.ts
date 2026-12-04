import { describe, it, expect } from 'vitest'
import { decidir, juntarNotas, maiorNota } from './decisao'

const limiares = { revisao: 0.3, bloqueio: 0.8 }

describe('decidir', () => {
  it('aprova abaixo do limiar de revisao', () => {
    expect(decidir({ sexual: 0.2999, violence: 0.1 }, limiares)).toEqual({ status: 'APROVADO', categoria: 'sexual', nota: 0.2999 })
  })

  it('manda para revisao a partir do limiar de revisao e abaixo do de bloqueio', () => {
    expect(decidir({ sexual: 0.3 }, limiares).status).toBe('EM_REVISAO')
    expect(decidir({ harassment: 0.7999 }, limiares).status).toBe('EM_REVISAO')
  })

  it('reprova a partir do limiar de bloqueio', () => {
    expect(decidir({ violence: 0.8, sexual: 0.1 }, limiares)).toEqual({ status: 'REPROVADO', categoria: 'violence', nota: 0.8 })
  })

  it('sem notas aprova e nao inventa categoria', () => {
    expect(decidir({}, limiares)).toEqual({ status: 'APROVADO', categoria: null, nota: 0 })
  })
})

describe('juntarNotas', () => {
  it('fica com a pior nota de cada categoria e ignora valores que nao sao numero', () => {
    const notas = juntarNotas([{ sexual: 0.1, violence: 0.7 }, { sexual: 0.5, violence: 0.2 }, { hate: Number.NaN }])

    expect(notas).toEqual({ sexual: 0.5, violence: 0.7 })
    expect(maiorNota(notas)).toEqual({ categoria: 'violence', nota: 0.7 })
  })
})
