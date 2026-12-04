import { describe, it, expect } from 'vitest'
import { linkDePerfilPermitido, normalizeProfileLink, PROFILE_LINK_TYPE as T, urlDeDominioPermitido } from './profile-links'

describe('normalizeProfileLink', () => {
  it('aceita o dominio da rede escolhida, com ou sem www e https', () => {
    expect(normalizeProfileLink('instagram.com/maria', T.INSTAGRAM)).toEqual({ ok: true, value: 'https://instagram.com/maria' })
    expect(normalizeProfileLink('http://www.youtube.com/@maria', T.YOUTUBE)).toEqual({ ok: true, value: 'https://www.youtube.com/@maria' })
    expect(normalizeProfileLink('https://youtu.be/abc', T.YOUTUBE).ok).toBe(true)
    expect(normalizeProfileLink('https://vm.tiktok.com/abc', T.TIKTOK).ok).toBe(true)
    expect(normalizeProfileLink('https://wa.me/5511999999999', T.WHATSAPP).ok).toBe(true)
  })

  it('recusa dominio de outra rede ou site qualquer, com mensagem em portugues', () => {
    expect(normalizeProfileLink('https://tiktok.com/@maria', T.INSTAGRAM)).toEqual({ ok: false, error: 'Para Instagram, use um link do instagram.com.' })
    expect(normalizeProfileLink('https://golpe.io', T.OTHER)).toEqual({ ok: false, error: expect.stringContaining('Em "Outros" só aceitamos Behance') })
  })

  it('Outros aceita so os sites de portfolio da lista', () => {
    for (const url of ['https://www.behance.net/maria', 'https://www.artstation.com/maria', 'https://br.pinterest.com/maria', 'https://vimeo.com/123', 'https://www.deviantart.com/maria']) {
      expect(normalizeProfileLink(url, T.OTHER).ok).toBe(true)
    }
    expect(normalizeProfileLink('https://instagram.com/maria', T.OTHER).ok).toBe(false)
  })

  it('e-mail continua aceito no tipo Email', () => {
    expect(normalizeProfileLink('maria@exemplo.com', T.EMAIL)).toEqual({ ok: true, value: 'mailto:maria@exemplo.com' })
    expect(normalizeProfileLink('nao-e-email', T.EMAIL).ok).toBe(false)
  })
})

describe('urlDeDominioPermitido', () => {
  const insta = ['instagram.com']

  it.each([
    ['sosia com o dominio no comeco', 'https://instagram.com.golpe.io/maria'],
    ['sosia com o dominio no fim do nome', 'https://fakeinstagram.com/maria'],
    ['usuario embutido', 'https://instagram.com@golpe.io/maria'],
    ['usuario e senha', 'https://a:b@instagram.com/maria'],
    ['porta', 'https://instagram.com:8443/maria'],
    ['outro protocolo', 'javascript:alert(1)//instagram.com'],
    ['redirecionador l.', 'https://l.instagram.com/?u=https://golpe.io'],
    ['caminho de redirecionamento', 'https://instagram.com/redirect?url=https://golpe.io'],
    ['vazio', '   '],
  ])('recusa %s', (_caso, url) => {
    expect(urlDeDominioPermitido(url, insta)).toBeNull()
  })

  it('troca http por https e aceita subdominio', () => {
    expect(urlDeDominioPermitido('http://help.instagram.com/x', insta)).toBe('https://help.instagram.com/x')
    expect(urlDeDominioPermitido('https://INSTAGRAM.COM./maria', insta)).toBe('https://instagram.com./maria')
  })
})

describe('linkDePerfilPermitido', () => {
  it('filtra links salvos antes da regra', () => {
    expect(linkDePerfilPermitido('https://github.com/maria', T.GITHUB)).toBe(true)
    expect(linkDePerfilPermitido('https://golpe.io', T.OTHER)).toBe(false)
    expect(linkDePerfilPermitido('mailto:maria@exemplo.com', T.EMAIL)).toBe(true)
    expect(linkDePerfilPermitido(123, T.GITHUB)).toBe(false)
    expect(linkDePerfilPermitido('https://github.com/maria', '11')).toBe(false)
  })
})
