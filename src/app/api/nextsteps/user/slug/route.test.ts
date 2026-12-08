import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/prisma';
import { verifyUser } from '@/utils/verifyUserAuth';
import { moderarTexto, registrarModeracao, type ResultadoModeracao, type StatusModeracao } from '@/lib/moderacao';
import { PUT } from './route';

vi.mock('@/utils/verifyUserAuth', () => ({ verifyUser: vi.fn() }));
vi.mock('@/lib/db/slug-service', () => ({ refreshSlugCache: vi.fn() }));
vi.mock('@/lib/moderacao', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/moderacao')>()),
  moderarTexto: vi.fn(),
  registrarModeracao: vi.fn(),
}));

function resultado(status: StatusModeracao): ResultadoModeracao {
  return { status, notas: {}, categoria: null, nota: 0, latenciaMs: 1, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' };
}

const trocar = (body: unknown) =>
  PUT(new NextRequest('http://localhost/api/nextsteps/user/slug', { method: 'PUT', body: JSON.stringify(body) }));

describe('PUT /api/nextsteps/user/slug com moderacao', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(moderarTexto).mockReset();
    vi.mocked(registrarModeracao).mockReset();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.usuario, 'findFirst').mockResolvedValue(null);
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({ slug: 'maria-fotos', name: 'Maria', image: null } as any);
    vi.stubEnv('MODERACAO_MODO', 'ativo');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('slug proibido: 422, le o slug como texto e nao grava', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('REPROVADO'));

    const response = await trocar({ slug: 'manda-nudes' });

    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/endereço.*termos de uso/);
    expect(moderarTexto).toHaveBeenCalledWith('manda nudes');
    expect(prisma.usuario.update).not.toHaveBeenCalled();
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'slug', userId: 'user-maria' }));
  });

  it('aprovado: grava o slug', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('APROVADO'));

    const response = await trocar({ slug: 'maria-fotos' });

    expect(response.status).toBe(200);
    expect(prisma.usuario.update).toHaveBeenCalledWith(expect.objectContaining({ data: { slug: 'maria-fotos' } }));
  });

  it('formato invalido recusa com 400 antes de chamar a API', async () => {
    expect((await trocar({ slug: 'Não Vale!' })).status).toBe(400);
    expect((await trocar({ slug: 42 })).status).toBe(400);
    expect(moderarTexto).not.toHaveBeenCalled();
  });
});
