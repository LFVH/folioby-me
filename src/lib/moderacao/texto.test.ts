import { describe, it, expect } from 'vitest'
import { juntarTextos, textoDoTiptap } from './texto'

describe('textos para moderar', () => {
  it('junta so os textos preenchidos, sem repetir', () => {
    expect(juntarTextos(['  Ensaio  ', null, '', 'Fonte X', 'Ensaio', 42])).toBe('Ensaio\nFonte X')
  })

  it('extrai o texto visivel da bio em TipTap, um bloco por linha', () => {
    const bio = {
      type: 'doc',
      content: [
        { type: 'heading', content: [{ type: 'text', text: 'Fotógrafa' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Ensaios ' }, { type: 'text', marks: [{ type: 'bold' }], text: 'externos' }] },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Casamento' }] }] }] },
        { type: 'paragraph' },
      ],
    }

    expect(textoDoTiptap(bio)).toBe('Fotógrafa\nEnsaios externos\nCasamento')
  })

  it('aceita bio antiga em texto simples e ignora lixo', () => {
    expect(textoDoTiptap('  Olá  ')).toBe('Olá')
    expect(textoDoTiptap(null)).toBe('')
    expect(textoDoTiptap({ content: 'x' })).toBe('')
  })
})
