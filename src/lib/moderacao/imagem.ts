// Prepara imagens para a API: qualquer formato vira JPEG de até 768 px; animação vira até 4 quadros.
// Motivo (sessão 1): a API recusa AVIF, aceita 1 imagem por chamada e demora 8 s com um PNG de 25 MB.
import sharp from 'sharp'
import { tipoRealDaImagem } from '@/lib/image-signature'
import { LADO_MAXIMO_PX, LIMITE_IMAGEM_BYTES, LIMITE_PIXELS, QUADROS_ANIMACAO } from './config'

// nao_e_imagem: os primeiros bytes não são de GIF, JPEG, PNG, WebP nem AVIF (o tipo declarado no upload não é conferido pelo Blob).
export type MotivoSemChecagem = 'grande_demais' | 'nao_convertida' | 'download_falhou' | 'nao_e_imagem'

export type ImagemPreparada = { ok: true; quadros: string[] } | { ok: false; motivo: MotivoSemChecagem }

export type ImagemBaixada = { ok: true; bytes: Uint8Array } | { ok: false; motivo: MotivoSemChecagem }

function indicesDosQuadros(paginas: number): number[] {
  if (paginas <= 1) return [0]
  const fracoes = Array.from({ length: QUADROS_ANIMACAO }, (_, i) => i / QUADROS_ANIMACAO)
  return [...new Set(fracoes.map((fracao) => Math.floor(fracao * paginas)))]
}

export async function prepararImagem(
  bytes: Uint8Array,
  limiteBytes = LIMITE_IMAGEM_BYTES,
  limitePixels = LIMITE_PIXELS
): Promise<ImagemPreparada> {
  if (bytes.byteLength > limiteBytes) return { ok: false, motivo: 'grande_demais' }
  if (!tipoRealDaImagem(bytes.subarray(0, 16))) return { ok: false, motivo: 'nao_e_imagem' }

  try {
    const { pages, width, height } = await sharp(bytes, { animated: true, limitInputPixels: false }).metadata()
    // Confere pelo cabeçalho, antes de decodificar qualquer pixel. Com animated, a altura soma todos os quadros.
    if ((width ?? 0) * (height ?? 0) / Math.max(pages ?? 1, 1) > limitePixels) return { ok: false, motivo: 'grande_demais' }

    const quadros: string[] = []
    for (const pagina of indicesDosQuadros(pages ?? 1)) {
      const jpeg = await sharp(bytes, { page: pagina, limitInputPixels: limitePixels })
        .rotate() // respeita a orientação do EXIF
        .resize(LADO_MAXIMO_PX, LADO_MAXIMO_PX, { fit: 'inside', withoutEnlargement: true })
        .flatten({ background: '#ffffff' }) // transparência viraria preto no JPEG
        .jpeg({ quality: 80 })
        .toBuffer()
      quadros.push(`data:image/jpeg;base64,${jpeg.toString('base64')}`)
    }
    return { ok: true, quadros }
  } catch (error) {
    console.error('Imagem não convertida para moderação:', error instanceof Error ? error.message : error)
    return { ok: false, motivo: 'nao_convertida' }
  }
}

// Baixa do Blob sem passar do limite: não confia no Content-Length e corta a leitura se passar.
export async function baixarImagem(url: string, fetchImpl: typeof fetch = fetch, limiteBytes = LIMITE_IMAGEM_BYTES): Promise<ImagemBaixada> {
  try {
    const resposta = await fetchImpl(url, { signal: AbortSignal.timeout(15_000) })
    if (!resposta.ok || !resposta.body) return { ok: false, motivo: 'download_falhou' }

    const declarado = Number(resposta.headers.get('content-length'))
    if (Number.isFinite(declarado) && declarado > limiteBytes) {
      await resposta.body.cancel()
      return { ok: false, motivo: 'grande_demais' }
    }

    const partes: Uint8Array[] = []
    let total = 0
    const leitor = resposta.body.getReader()
    for (;;) {
      const { done, value } = await leitor.read()
      if (done) break
      total += value.byteLength
      if (total > limiteBytes) {
        await leitor.cancel()
        return { ok: false, motivo: 'grande_demais' }
      }
      partes.push(value)
    }

    const bytes = new Uint8Array(total)
    let posicao = 0
    for (const parte of partes) {
      bytes.set(parte, posicao)
      posicao += parte.byteLength
    }
    return { ok: true, bytes }
  } catch (error) {
    console.error('Download da imagem para moderação falhou:', error instanceof Error ? error.name : 'erro')
    return { ok: false, motivo: 'download_falhou' }
  }
}
