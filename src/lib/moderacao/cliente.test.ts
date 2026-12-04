import { describe, it, expect, vi } from 'vitest'
import { classificar } from './cliente'

const notasApi = { sexual: 0.01, violence: 0.4 }

function resposta(status: number, corpo: unknown) {
  return new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status })
}

const ok = () => resposta(200, { results: [{ flagged: false, category_scores: notasApi }] })
const opcoes = (fetchImpl: typeof fetch) => ({ chave: 'sk-teste', fetchImpl, esperaEntreTentativasMs: 0 })

describe('classificar', () => {
  it('devolve as notas de uma resposta boa e manda modelo, entrada e chave', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok())

    const r = await classificar('texto', opcoes(fetchImpl))

    expect(r).toEqual({ ok: true, notas: notasApi, latenciaMs: expect.any(Number) })
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://api.openai.com/v1/moderations')
    expect(JSON.parse(init.body)).toEqual({ model: 'omni-moderation-latest', input: 'texto' })
    expect(init.headers.Authorization).toBe('Bearer sk-teste')
  })

  it('tenta de novo depois de erro 500 e aproveita a segunda resposta', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(resposta(500, 'erro')).mockResolvedValueOnce(ok())

    const r = await classificar('texto', opcoes(fetchImpl))

    expect(r.ok).toBe(true)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('desiste depois de duas falhas seguidas', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(resposta(503, 'fora'))

    const r = await classificar('texto', opcoes(fetchImpl))

    expect(r).toEqual({ ok: false, erro: 'HTTP 503', latenciaMs: expect.any(Number) })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('trata tempo esgotado como falha passageira', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new DOMException('demorou', 'TimeoutError'))

    const r = await classificar('texto', opcoes(fetchImpl))

    expect(r).toMatchObject({ ok: false, erro: 'tempo esgotado' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('corta a chamada no tempo limite', async () => {
    const fetchImpl = vi.fn((_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(init.signal?.reason)))
    ) as unknown as typeof fetch

    const r = await classificar('texto', { ...opcoes(fetchImpl), tempoLimiteMs: 20, tentativas: 1 })

    expect(r).toMatchObject({ ok: false, erro: 'tempo esgotado' })
  })

  it('JSON invalido conta como falha e tenta de novo', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(resposta(200, '<html>'))

    const r = await classificar('texto', opcoes(fetchImpl))

    expect(r).toMatchObject({ ok: false, erro: 'resposta não é JSON' })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('nao repete erro 400 nem resposta sem notas', async () => {
    const recusa = vi.fn().mockResolvedValue(resposta(400, { error: { message: 'Unsupported format' } }))
    const vazia = vi.fn().mockResolvedValue(resposta(200, { results: [] }))

    expect(await classificar('x', opcoes(recusa))).toMatchObject({ ok: false, erro: 'HTTP 400' })
    expect(await classificar('x', opcoes(vazia))).toMatchObject({ ok: false, erro: 'resposta sem notas' })
    expect(recusa).toHaveBeenCalledTimes(1)
    expect(vazia).toHaveBeenCalledTimes(1)
  })

  it('sem chave nao chama a API', async () => {
    const fetchImpl = vi.fn()
    vi.stubEnv('OPENAI_API_KEY', '')

    const r = await classificar('texto', { fetchImpl })

    expect(r).toMatchObject({ ok: false, erro: 'OPENAI_API_KEY não configurada' })
    expect(fetchImpl).not.toHaveBeenCalled()
    vi.unstubAllEnvs()
  })
})
