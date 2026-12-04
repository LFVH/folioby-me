import { describe, it, expect, vi } from 'vitest'
import sharp from 'sharp'
import { baixarImagem, prepararImagem } from './imagem'

async function imagem(formato: 'png' | 'avif' | 'webp', largura = 2000, altura = 1000) {
  const base = sharp({ create: { width: largura, height: altura, channels: 4, background: { r: 200, g: 50, b: 50, alpha: 0.5 } } })
  return new Uint8Array(await base[formato]().toBuffer())
}

async function gifAnimado(quadros: number) {
  const cores = Array.from({ length: quadros }, (_, i) =>
    sharp({ create: { width: 60, height: 40, channels: 3, background: { r: i * 30, g: 80, b: 200 } } }).png().toBuffer()
  )
  return new Uint8Array(await sharp(await Promise.all(cores), { join: { animated: true } }).gif().toBuffer())
}

async function dimensoes(dataUrl: string) {
  const bytes = Buffer.from(dataUrl.split(',')[1], 'base64')
  const { width, height, format } = await sharp(bytes).metadata()
  return { width, height, format }
}

describe('prepararImagem', () => {
  it('converte PNG grande com transparencia em um JPEG de ate 768 px', async () => {
    const r = await prepararImagem(await imagem('png'))

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.quadros).toHaveLength(1)
    expect(r.quadros[0].startsWith('data:image/jpeg;base64,')).toBe(true)
    expect(await dimensoes(r.quadros[0])).toEqual({ width: 768, height: 384, format: 'jpeg' })
  })

  it('aceita AVIF, que a API recusa direto', async () => {
    const r = await prepararImagem(await imagem('avif', 300, 200))

    expect(r.ok).toBe(true)
    if (r.ok) expect(await dimensoes(r.quadros[0])).toEqual({ width: 300, height: 200, format: 'jpeg' })
  })

  it('tira 4 quadros de um GIF animado longo e todos de um curto', async () => {
    const longo = await prepararImagem(await gifAnimado(8))
    const curto = await prepararImagem(await gifAnimado(2))

    expect(longo.ok && longo.quadros.length).toBe(4)
    expect(curto.ok && curto.quadros.length).toBe(2)
  })

  it('recusa pelos primeiros bytes o arquivo que nao e imagem, mesmo com nome de imagem', async () => {
    const html = new TextEncoder().encode('<html><script>alert(1)</script></html>')

    expect(await prepararImagem(html)).toEqual({ ok: false, motivo: 'nao_e_imagem' })
    expect(await prepararImagem(new Uint8Array([1, 2, 3, 4]))).toEqual({ ok: false, motivo: 'nao_e_imagem' })
  })

  it('imagem com assinatura certa mas corrompida nao e convertida', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const corrompida = (await imagem('png', 100, 100)).slice(0, 60)

    expect(await prepararImagem(corrompida)).toEqual({ ok: false, motivo: 'nao_convertida' })
  })

  it('imagem bomba (muitos pixels em poucos bytes) nao e decodificada', async () => {
    const bomba = new Uint8Array(await sharp({ create: { width: 12000, height: 10000, channels: 3, background: '#808080' } }).png({ compressionLevel: 9 }).toBuffer())

    expect(bomba.byteLength).toBeLessThan(1024 * 1024)
    expect(await prepararImagem(bomba)).toEqual({ ok: false, motivo: 'grande_demais' })
  })

  it('o limite de pixels vale por quadro num GIF animado', async () => {
    expect((await prepararImagem(await gifAnimado(8), undefined, 60 * 40)).ok).toBe(true)
    expect(await prepararImagem(await gifAnimado(8), undefined, 60 * 40 - 1)).toEqual({ ok: false, motivo: 'grande_demais' })
  })

  it('acima do limite nem tenta converter', async () => {
    expect(await prepararImagem(await imagem('webp', 100, 100), 10)).toEqual({ ok: false, motivo: 'grande_demais' })
  })
})

describe('baixarImagem', () => {
  it('baixa os bytes da imagem', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(new Uint8Array([9, 8, 7])))

    expect(await baixarImagem('https://x.public.blob.vercel-storage.com/a.png', fetchImpl)).toEqual({ ok: true, bytes: new Uint8Array([9, 8, 7]) })
  })

  it('recusa pelo tamanho declarado e pelo tamanho real, sem confiar no cabecalho', async () => {
    const declarado = vi.fn().mockResolvedValue(new Response(new Uint8Array(5), { headers: { 'content-length': '999' } }))
    const real = vi.fn().mockResolvedValue(new Response(new Uint8Array(50)))

    expect(await baixarImagem('u', declarado, 10)).toEqual({ ok: false, motivo: 'grande_demais' })
    expect(await baixarImagem('u', real, 10)).toEqual({ ok: false, motivo: 'grande_demais' })
  })

  it('falha de rede ou 404 vira download_falhou', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})

    expect(await baixarImagem('u', vi.fn().mockRejectedValue(new TypeError('rede')))).toEqual({ ok: false, motivo: 'download_falhou' })
    expect(await baixarImagem('u', vi.fn().mockResolvedValue(new Response('x', { status: 404 })))).toEqual({ ok: false, motivo: 'download_falhou' })
  })
})
