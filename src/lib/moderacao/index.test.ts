import { describe, it, expect, vi, beforeEach } from 'vitest'
import sharp from 'sharp'
import prisma from '@/prisma'
import { moderarConteudo, moderarFotoPerfil, moderarTexto, registrarModeracao } from './index'

const limiares = { revisao: 0.3, bloqueio: 0.8 }

// Respostas na ordem das chamadas: bytes = download do Blob; 'falha' = API fora; objeto = notas da API.
function api(...respostas: Array<Record<string, number> | 'falha' | Uint8Array>) {
  const fetchImpl = vi.fn()
  for (const item of respostas) {
    if (item instanceof Uint8Array) fetchImpl.mockResolvedValueOnce(new Response(item as BodyInit))
    else if (item === 'falha') fetchImpl.mockResolvedValueOnce(new Response('fora', { status: 503 }))
    else fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify({ results: [{ category_scores: item }] })))
  }
  return { chave: 'sk-teste', fetchImpl: fetchImpl as unknown as typeof fetch, limiares, tentativas: 1, esperaEntreTentativasMs: 0 }
}

async function png() {
  return new Uint8Array(await sharp({ create: { width: 50, height: 50, channels: 3, background: '#888' } }).png().toBuffer())
}

describe('moderarTexto: os quatro resultados', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('aprovado', async () => {
    expect(await moderarTexto('Ensaio na praia', api({ sexual: 0.01 }))).toMatchObject({ status: 'APROVADO', erro: null, modelo: 'omni-moderation-latest', provedor: 'openai' })
  })

  it('em revisao', async () => {
    expect(await moderarTexto('Manda nudes', api({ sexual: 0.375 }))).toMatchObject({ status: 'EM_REVISAO', categoria: 'sexual', nota: 0.375 })
  })

  it('reprovado', async () => {
    expect(await moderarTexto('ameaça', api({ violence: 0.93 }))).toMatchObject({ status: 'REPROVADO', categoria: 'violence' })
  })

  it('API fora fica pendente, com o motivo registrado', async () => {
    expect(await moderarTexto('qualquer', api('falha'))).toMatchObject({ status: 'PENDENTE', erro: 'HTTP 503', notas: {} })
  })
})

describe('moderarConteudo e moderarFotoPerfil', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })

  it('checa texto e cada imagem e fica com a pior nota', async () => {
    // 1ª chamada baixa a imagem do Blob; as duas seguintes vão para a API (texto e imagem).
    const opcoes = api(await png(), { sexual: 0.01 }, { violence: 0.5 })
    const r = await moderarConteudo({ texto: 'Ensaio', urls: ['https://x.public.blob.vercel-storage.com/a.png'] }, opcoes)

    expect(r).toMatchObject({ status: 'EM_REVISAO', notas: { sexual: 0.01, violence: 0.5 } })
    expect(opcoes.fetchImpl).toHaveBeenCalledTimes(3)
  })

  it('imagem que nao deu para checar manda para revisao, mesmo com o resto limpo', async () => {
    const quebrada = (await png()).slice(0, 60)
    const opcoes = api(quebrada, { sexual: 0.01 })

    const r = await moderarConteudo({ texto: 'Ensaio', urls: ['https://x.public.blob.vercel-storage.com/quebrada.png'] }, opcoes)

    expect(r).toMatchObject({ status: 'EM_REVISAO', erro: 'imagem: nao_convertida' })
  })

  it('arquivo que nao e imagem e reprovado', async () => {
    const opcoes = api(new TextEncoder().encode('<svg onload="alert(1)">'), { sexual: 0.01 })

    const r = await moderarConteudo({ texto: 'Ensaio', urls: ['https://x.public.blob.vercel-storage.com/falsa.png'] }, opcoes)

    expect(r).toMatchObject({ status: 'REPROVADO', erro: 'imagem: nao_e_imagem' })
  })

  it('nota que reprova vence a falha de outra chamada', async () => {
    const r = await moderarConteudo({ texto: 'texto', urls: [] }, api({ violence: 0.95 }))
    const comFalha = await moderarFotoPerfil(await png(), api('falha'))

    expect(r.status).toBe('REPROVADO')
    expect(comFalha.status).toBe('PENDENTE')
  })
})

describe('registrarModeracao', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  const resultado = { status: 'EM_REVISAO' as const, notas: { sexual: 0.4 }, categoria: 'sexual', nota: 0.4, latenciaMs: 320, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' }

  it('grava a checagem na tabela Moderacao', async () => {
    vi.spyOn(prisma.moderacao, 'create').mockResolvedValue({ id: 12 } as any)

    const id = await registrarModeracao({ alvoTipo: 'conteudo', alvoId: 7, userId: 'user-maria', urls: ['u1'], modo: 'sombra', resultado })

    expect(id).toBe(12)
    expect(prisma.moderacao.create).toHaveBeenCalledWith({
      data: {
        alvoTipo: 'conteudo', alvoId: '7', userId: 'user-maria', urls: ['u1'], provedor: 'openai', modelo: 'omni-moderation-latest',
        notas: { sexual: 0.4 }, decisaoAuto: 'EM_REVISAO', modo: 'sombra', latenciaMs: 320, erro: null,
      },
      select: { id: true },
    })
  })

  it('nao derruba quem chamou se o banco falhar', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(prisma.moderacao, 'create').mockRejectedValue(new Error('banco fora'))

    expect(await registrarModeracao({ alvoTipo: 'bio', userId: 'u', modo: 'ativo', resultado })).toBeNull()
  })
})
