import { describe, it, expect, vi, beforeEach } from 'vitest'
import { LIMIARES_PADRAO, lerLimiares, lerModo } from './config'

describe('config da moderacao', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('modo comeca desligado e so aceita os tres valores', () => {
    expect(lerModo({})).toBe('desligado')
    expect(lerModo({ MODERACAO_MODO: ' Sombra ' })).toBe('sombra')
    expect(lerModo({ MODERACAO_MODO: 'ativo' })).toBe('ativo')
    expect(lerModo({ MODERACAO_MODO: 'ligado' })).toBe('desligado')
  })

  it('le limiares validos', () => {
    expect(lerLimiares({ MODERACAO_LIMIAR_REVISAO: '0.25', MODERACAO_LIMIAR_BLOQUEIO: '0.9' })).toEqual({ revisao: 0.25, bloqueio: 0.9 })
  })

  it('cai no padrao com limiar fora de 0 a 1, texto ou revisao maior que bloqueio', () => {
    expect(lerLimiares({})).toEqual(LIMIARES_PADRAO)
    expect(lerLimiares({ MODERACAO_LIMIAR_REVISAO: 'abc' })).toEqual(LIMIARES_PADRAO)
    expect(lerLimiares({ MODERACAO_LIMIAR_BLOQUEIO: '1.5' })).toEqual(LIMIARES_PADRAO)
    expect(lerLimiares({ MODERACAO_LIMIAR_REVISAO: '0.9', MODERACAO_LIMIAR_BLOQUEIO: '0.5' })).toEqual(LIMIARES_PADRAO)
  })
})
