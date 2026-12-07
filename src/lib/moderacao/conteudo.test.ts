import { describe, it, expect, vi, beforeEach } from 'vitest'
import { moderarConteudo, moderarTexto, registrarModeracao, type ResultadoModeracao, type StatusModeracao } from './index'
import { checarConteudo, mensagemDeSalvo, piorStatus, registrarChecagem } from './conteudo'

vi.mock('./index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./index')>()),
  moderarConteudo: vi.fn(),
  moderarTexto: vi.fn(),
  registrarModeracao: vi.fn(),
}))

const url = 'https://abc123.public.blob.vercel-storage.com/nextsteps/users/user-maria/conteudos/a.gif'

function resultado(status: StatusModeracao): ResultadoModeracao {
  return { status, notas: { sexual: 0.1 }, categoria: 'sexual', nota: 0.1, latenciaMs: 12, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' }
}

describe('checarConteudo', () => {
  beforeEach(() => {
    vi.mocked(moderarConteudo).mockReset()
    vi.mocked(moderarTexto).mockReset()
    vi.mocked(registrarModeracao).mockReset()
  })

  it('desligado: nao chama a API e nao mexe no status', async () => {
    const checagem = await checarConteudo({ name: 'Reel', fonte: null, urlsNovas: [url] }, 'desligado')

    expect(checagem).toMatchObject({ recusar: false, status: null, resultado: null })
    expect(moderarConteudo).not.toHaveBeenCalled()
    expect(moderarTexto).not.toHaveBeenCalled()
  })

  it('sombra: checa, mas nao recusa nem esconde, mesmo reprovado', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('REPROVADO'))

    const checagem = await checarConteudo({ name: 'Reel', fonte: null, urlsNovas: [url] }, 'sombra')

    expect(checagem).toMatchObject({ recusar: false, status: null })
    expect(checagem.resultado?.status).toBe('REPROVADO')
  })

  it('ativo: manda nome e fonte junto com as midias novas', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('APROVADO'))

    const checagem = await checarConteudo({ name: 'Reel', fonte: 'Instagram', urlsNovas: [url] }, 'ativo')

    expect(moderarConteudo).toHaveBeenCalledWith({ texto: 'Reel\nInstagram', urls: [url] })
    expect(checagem).toMatchObject({ recusar: false, status: 'APROVADO' })
    expect(checagem.moderadoEm).toBeInstanceOf(Date)
  })

  it('ativo: reprovado recusa', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('REPROVADO'))

    expect(await checarConteudo({ name: 'x', fonte: null, urlsNovas: [url] }, 'ativo')).toMatchObject({ recusar: true, status: 'REPROVADO' })
  })

  it('ativo: em revisao salva fora da vitrine', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('EM_REVISAO'))

    expect(await checarConteudo({ name: 'x', fonte: null, urlsNovas: [url] }, 'ativo')).toMatchObject({ recusar: false, status: 'EM_REVISAO' })
  })

  it('ativo: API fora fica pendente, sem data de moderacao', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('PENDENTE'))

    const checagem = await checarConteudo({ name: 'x', fonte: null, urlsNovas: [url] }, 'ativo')

    expect(checagem).toMatchObject({ recusar: false, status: 'PENDENTE', moderadoEm: null })
  })

  it('edicao sem midia nova checa so o texto e nao alivia o status das imagens', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('APROVADO'))

    const checagem = await checarConteudo({ name: 'Novo nome', fonte: null, urlsNovas: [], statusAtual: 'EM_REVISAO' }, 'ativo')

    expect(moderarConteudo).not.toHaveBeenCalled()
    expect(moderarTexto).toHaveBeenCalledWith('Novo nome')
    expect(checagem.status).toBe('EM_REVISAO')
  })

  it('edicao sem midia nova: texto em revisao tira da vitrine um conteudo aprovado', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('EM_REVISAO'))

    expect((await checarConteudo({ name: 'x', fonte: null, urlsNovas: [], statusAtual: 'APROVADO' }, 'ativo')).status).toBe('EM_REVISAO')
  })

  it('edicao com midia nova vale o resultado novo, mesmo que o antigo estivesse em revisao', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('APROVADO'))

    expect((await checarConteudo({ name: 'x', fonte: null, urlsNovas: [url], statusAtual: 'EM_REVISAO' }, 'ativo')).status).toBe('APROVADO')
  })
})

describe('piorStatus', () => {
  it('ordena aprovado < em revisao < pendente < reprovado', () => {
    expect(piorStatus('APROVADO', 'EM_REVISAO')).toBe('EM_REVISAO')
    expect(piorStatus('EM_REVISAO', 'PENDENTE')).toBe('PENDENTE')
    expect(piorStatus('REPROVADO', 'APROVADO')).toBe('REPROVADO')
    expect(piorStatus('APROVADO', 'APROVADO')).toBe('APROVADO')
  })
})

describe('registrarChecagem', () => {
  beforeEach(() => vi.mocked(registrarModeracao).mockReset())

  it('registra com o modo e o alvo', async () => {
    const checagem = { modo: 'sombra' as const, resultado: resultado('EM_REVISAO'), recusar: false, status: null, moderadoEm: null }

    await registrarChecagem(checagem, { userId: 'user-maria', alvoId: 7, urls: [url] })

    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'conteudo', alvoId: 7, modo: 'sombra', urls: [url] }))
  })

  it('desligado nao registra nada', async () => {
    await registrarChecagem({ modo: 'desligado', resultado: null, recusar: false, status: null, moderadoEm: null }, { userId: 'u', alvoId: 1, urls: [] })

    expect(registrarModeracao).not.toHaveBeenCalled()
  })
})

describe('mensagemDeSalvo', () => {
  it('avisa quando ficou fora da vitrine', () => {
    expect(mensagemDeSalvo('EM_REVISAO', 'ok')).toMatch(/em análise/)
    expect(mensagemDeSalvo('PENDENTE', 'ok')).toMatch(/em análise/)
    expect(mensagemDeSalvo('APROVADO', 'ok')).toBe('ok')
  })
})
