import { describe, it, expect } from 'vitest'
import { contemLink, docTemLink, removerLinksDoDoc, validarSemLink } from './sem-links'

describe('contemLink', () => {
  it.each([
    'https://golpe.io',
    'HTTP://GOLPE.IO',
    'acesse www.golpe',
    'meusite.com.br',
    'Visite meu-site.art agora',
    'golpe[.]com',
    'golpe(.)com',
    'manda no meusite ponto com',
    'veja...golpe.io',
    'ftp://arquivos',
  ])('acha link em %j', (texto) => {
    expect(contemLink(texto)).toBe(true)
  })

  it.each([
    'Ensaio de casamento na praia, fim de tarde.',
    'Fim.Ponto final',
    'Maria Souza Jr.',
    'contato: maria@exemplo.com',
    'Liga (11) 98765-4321',
    'Fotografia, vídeo e design',
    'Book de gestante...',
    '',
  ])('nao acha link em %j', (texto) => {
    expect(contemLink(texto)).toBe(false)
  })

  it('nao trava com texto enorme sem espaco (ReDoS)', () => {
    for (const texto of ['a'.repeat(200_000), 'a.'.repeat(100_000), 'a@'.repeat(100_000), 'a1+-'.repeat(50_000)]) {
      const inicio = performance.now()
      contemLink(texto)
      expect(performance.now() - inicio).toBeLessThan(500)
    }
  })

  it('validarSemLink so olha strings', () => {
    expect(validarSemLink('meusite.com', 'O nome')).toEqual({ ok: false, error: 'O nome não pode ter links. Use a parte de links do perfil.' })
    expect(validarSemLink(42, 'O nome')).toEqual({ ok: true })
  })
})

describe('apresentacao em TipTap', () => {
  const texto = (t: string, marks?: unknown[]) => ({ type: 'text', text: t, ...(marks ? { marks } : {}) })
  const doc = (...nos: unknown[]) => ({ type: 'doc', content: [{ type: 'paragraph', content: nos }] })

  it('docTemLink acha marca de link e endereco escrito', () => {
    expect(docTemLink(doc(texto('oi', [{ type: 'link', attrs: { href: 'https://x' } }])))).toBe(true)
    expect(docTemLink(doc(texto('oi'), texto('golpe.io')))).toBe(true)
    expect(docTemLink(doc(texto('Fotógrafa em SP', [{ type: 'bold' }])))).toBe(false)
    expect(docTemLink(null)).toBe(false)
  })

  it('removerLinksDoDoc tira so a marca de link e mantem o texto e as outras marcas', () => {
    const original = doc(texto('site', [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://golpe.io' } }]), texto('so link', [{ type: 'link' }]))

    expect(removerLinksDoDoc(original)).toEqual(doc(texto('site', [{ type: 'bold' }]), texto('so link')))
    expect(original.content[0].content[1]).toHaveProperty('marks')
    expect(removerLinksDoDoc(null)).toBeNull()
  })
})
