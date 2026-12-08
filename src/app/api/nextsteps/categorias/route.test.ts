import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/prisma';
import { verifyUser } from '@/utils/verifyUserAuth';
import { LIMITES } from '@/lib/limits';
import { moderarTexto, registrarModeracao, type ResultadoModeracao, type StatusModeracao } from '@/lib/moderacao';
import { POST } from './route';
import { PUT } from './[id]/route';

vi.mock('@/utils/verifyUserAuth', () => ({ verifyUser: vi.fn(), isHis: vi.fn() }));
vi.mock('@/lib/moderacao', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/moderacao')>()),
  moderarTexto: vi.fn(),
  registrarModeracao: vi.fn(),
}));

function resultado(status: StatusModeracao): ResultadoModeracao {
  return { status, notas: {}, categoria: null, nota: 0, latenciaMs: 1, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' };
}

const req = (method: string, body: unknown) =>
  new NextRequest('http://localhost/api/nextsteps/categorias', { method, body: JSON.stringify(body) });

describe('/api/nextsteps/categorias', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
  });

  it('cria categoria dentro dos limites', async () => {
    const create = vi.spyOn(prisma.categoria, 'create').mockResolvedValue({ id: 1 } as any);

    const response = await POST(req('POST', { nome: 'Motion', descricao: 'Animacoes curtas' }));

    expect(response.status).toBe(200);
    expect(create).toHaveBeenCalled();
  });

  it('recusa nome ou descricao acima do limite ao criar', async () => {
    const create = vi.spyOn(prisma.categoria, 'create');

    expect((await POST(req('POST', { nome: 'x'.repeat(LIMITES.categoriaNome + 1) }))).status).toBe(400);
    expect((await POST(req('POST', { nome: 'ok', descricao: 'x'.repeat(LIMITES.categoriaDescricao + 1) }))).status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('recusa nome acima do limite ao editar', async () => {
    const update = vi.spyOn(prisma.categoria, 'update');

    const response = await PUT(req('PUT', { nome: 'x'.repeat(LIMITES.categoriaNome + 1) }), { params: Promise.resolve({ id: '1' }) });

    expect(response.status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('/api/nextsteps/categorias com moderacao', () => {
  const existente = { id: 1, userId: 'user-maria', nome: 'Motion', name: null, descricao: 'Animacoes curtas' };
  const editar = (body: unknown) => PUT(req('PUT', body), { params: Promise.resolve({ id: '1' }) });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(moderarTexto).mockReset();
    vi.mocked(registrarModeracao).mockReset();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.categoria, 'create').mockResolvedValue({ id: 9 } as any);
    vi.spyOn(prisma.categoria, 'findFirst').mockResolvedValue(existente as any);
    vi.spyOn(prisma.categoria, 'update').mockResolvedValue({} as any);
    vi.stubEnv('MODERACAO_MODO', 'ativo');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('criar com nome proibido: 422 e nada criado', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('REPROVADO'));

    const response = await POST(req('POST', { nome: 'Nudes', descricao: 'Chama no zap' }));

    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/termos de uso/);
    expect(moderarTexto).toHaveBeenCalledWith('Nudes\nChama no zap');
    expect(prisma.categoria.create).not.toHaveBeenCalled();
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'categoria', alvoId: null }));
  });

  it('criar aprovado: registra com o id da categoria', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('APROVADO'));

    expect((await POST(req('POST', { nome: 'Motion' }))).status).toBe(200);
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'categoria', alvoId: 9 }));
  });

  it('editar com texto proibido: 422 e nada alterado', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('REPROVADO'));

    const response = await editar({ descricao: 'Vou te encher de porrada' });

    expect(response.status).toBe(422);
    expect(prisma.categoria.update).not.toHaveBeenCalled();
  });

  it('editar sem mudar texto nao chama a API', async () => {
    const response = await editar({ nome: 'Motion' });

    expect(response.status).toBe(200);
    expect(moderarTexto).not.toHaveBeenCalled();
  });
});
