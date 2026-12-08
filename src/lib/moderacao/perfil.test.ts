import { describe, it, expect, vi, beforeEach } from 'vitest'
import { moderarFotoPerfil, moderarTexto, registrarModeracao, type ResultadoModeracao, type StatusModeracao } from './index'
import { RECUSA_FOTO, RECUSA_TEXTO, checarFotoPerfil, checarTextoPerfil, registrarChecagemPerfil, textoDoSlug } from './perfil'

vi.mock('./index', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./index')>()),
  moderarFotoPerfil: vi.fn(),
  moderarTexto: vi.fn(),
  registrarModeracao: vi.fn(),
}))

function resultado(status: StatusModeracao): ResultadoModeracao {
  return { status, notas: { harassment: 0.1 }, categoria: 'harassment', nota: 0.1, latenciaMs: 9, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' }
}

const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

describe('checarTextoPerfil', () => {
  beforeEach(() => {
    vi.mocked(moderarTexto).mockReset()
    vi.mocked(registrarModeracao).mockReset()
  })

  it('desligado: nao chama a API', async () => {
    const checagem = await checarTextoPerfil('Fotógrafa de casamentos', 'desligado')

    expect(checagem).toEqual({ modo: 'desligado', resultado: null, recusar: false })
    expect(moderarTexto).not.toHaveBeenCalled()
  })

  it('texto vazio nao gasta chamada', async () => {
    const checagem = await checarTextoPerfil('   ', 'ativo')

    expect(checagem.recusar).toBe(false)
    expect(moderarTexto).not.toHaveBeenCalled()
  })

  it('ativo: so REPROVADO recusa; revisao e pendente passam (ficam na fila)', async () => {
    for (const [status, recusar] of [['APROVADO', false], ['EM_REVISAO', false], ['PENDENTE', false], ['REPROVADO', true]] as const) {
      vi.mocked(moderarTexto).mockResolvedValueOnce(resultado(status))
      const checagem = await checarTextoPerfil('bio', 'ativo')
      expect(checagem.recusar, status).toBe(recusar)
      expect(checagem.resultado?.status).toBe(status)
    }
  })

  it('sombra: chama a API mas nunca recusa', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('REPROVADO'))

    const checagem = await checarTextoPerfil('bio', 'sombra')

    expect(checagem.recusar).toBe(false)
    expect(checagem.resultado?.status).toBe('REPROVADO')
  })
})

describe('checarFotoPerfil', () => {
  beforeEach(() => {
    vi.mocked(moderarFotoPerfil).mockReset()
  })

  it('desligado: nao chama a API', async () => {
    expect((await checarFotoPerfil(bytes, 'desligado')).recusar).toBe(false)
    expect(moderarFotoPerfil).not.toHaveBeenCalled()
  })

  it('ativo: foto reprovada recusa; em revisao passa', async () => {
    vi.mocked(moderarFotoPerfil).mockResolvedValueOnce(resultado('REPROVADO')).mockResolvedValueOnce(resultado('EM_REVISAO'))

    expect((await checarFotoPerfil(bytes, 'ativo')).recusar).toBe(true)
    expect((await checarFotoPerfil(bytes, 'ativo')).recusar).toBe(false)
    expect(moderarFotoPerfil).toHaveBeenCalledWith(bytes)
  })
})

describe('registrarChecagemPerfil e textos', () => {
  beforeEach(() => {
    vi.mocked(registrarModeracao).mockReset()
  })

  it('registra com o tipo, o usuario e as urls', async () => {
    await registrarChecagemPerfil(
      { modo: 'ativo', resultado: resultado('APROVADO'), recusar: false },
      { alvoTipo: 'foto_perfil', userId: 'user-maria', alvoId: 'user-maria', urls: ['https://x/foto.png'] }
    )

    expect(registrarModeracao).toHaveBeenCalledWith(
      expect.objectContaining({ alvoTipo: 'foto_perfil', userId: 'user-maria', alvoId: 'user-maria', urls: ['https://x/foto.png'], modo: 'ativo' })
    )
  })

  it('sem checagem nao registra', async () => {
    await registrarChecagemPerfil({ modo: 'desligado', resultado: null, recusar: false }, { alvoTipo: 'bio', userId: 'user-maria' })

    expect(registrarModeracao).not.toHaveBeenCalled()
  })

  it('slug vira texto legivel para a API', () => {
    expect(textoDoSlug('manda-nudes')).toBe('manda nudes')
    expect(textoDoSlug('ana--souza')).toBe('ana souza')
  })

  it('mensagens de recusa apontam o contato', () => {
    expect(RECUSA_FOTO).toMatch(/foto.*termos de uso.*@/s)
    expect(RECUSA_TEXTO).toMatch(/texto.*termos de uso.*@/s)
  })
})
