import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/prisma';
import { verifyUser } from '@/utils/verifyUserAuth';
import { moderarTexto, registrarModeracao, type ResultadoModeracao, type StatusModeracao } from '@/lib/moderacao';
import { POST } from './route';

vi.mock('@/utils/verifyUserAuth', () => ({ verifyUser: vi.fn() }));
vi.mock('@/lib/moderacao', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/moderacao')>()),
  moderarTexto: vi.fn(),
  registrarModeracao: vi.fn(),
}));

function resultado(status: StatusModeracao): ResultadoModeracao {
  return { status, notas: {}, categoria: null, nota: 0, latenciaMs: 1, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' };
}

const adicionar = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/nextsteps/user/links', { method: 'POST', body: JSON.stringify(body) }));

const instagram = { nr_redesocial: 1, link: 'https://instagram.com/maria.fotos', titulo: 'Meu Instagram' };

describe('POST /api/nextsteps/user/links com moderacao', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(moderarTexto).mockReset();
    vi.mocked(registrarModeracao).mockReset();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ id: 'user-maria', links: [] } as any);
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({} as any);
    vi.stubEnv('MODERACAO_MODO', 'ativo');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('titulo proibido: 422 e o link nao entra no perfil', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('REPROVADO'));

    const response = await adicionar({ ...instagram, titulo: 'Manda nudes' });

    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/termos de uso/);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
    expect(vi.mocked(moderarTexto).mock.calls[0][0]).toMatch(/^Manda nudes\n.*instagram\.com/);
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'link', userId: 'user-maria' }));
  });

  it('aprovado: grava o link', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('APROVADO'));

    expect((await adicionar(instagram)).status).toBe(200);
    expect(prisma.usuario.update).toHaveBeenCalled();
  });

  it('link mal formado recusa com 400 antes de chamar a API', async () => {
    expect((await adicionar({ ...instagram, titulo: '' })).status).toBe(400);
    expect(moderarTexto).not.toHaveBeenCalled();
  });
});
