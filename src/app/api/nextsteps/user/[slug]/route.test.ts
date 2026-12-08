import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/prisma';
import { verifyUser } from '@/utils/verifyUserAuth';
import { moderarTexto, registrarModeracao, type ResultadoModeracao, type StatusModeracao } from '@/lib/moderacao';
import { GET, PUT } from './route';

vi.mock('@/utils/verifyUserAuth', () => ({ verifyUser: vi.fn() }));
vi.mock('@/lib/moderacao', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/moderacao')>()),
  moderarTexto: vi.fn(),
  registrarModeracao: vi.fn(),
}));

function resultado(status: StatusModeracao): ResultadoModeracao {
  return { status, notas: {}, categoria: null, nota: 0, latenciaMs: 1, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' };
}

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Oi' }] }] };

function call(handler: typeof GET | typeof PUT, slug: string, body?: unknown) {
  const request = new NextRequest(`http://localhost/api/nextsteps/user/${slug}`, {
    method: body === undefined ? 'GET' : 'PUT',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return handler(request, { params: Promise.resolve({ slug }) });
}

describe('/api/nextsteps/user/[slug]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
  });

  it('nao deixa um usuario alterar a descricao de outro slug', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria' } as any);
    const update = vi.spyOn(prisma.usuario, 'update');

    const response = await call(PUT, 'joao', { desc: doc });

    expect(response.status).toBe(403);
    expect(update).not.toHaveBeenCalled();
  });

  it('atualiza a descricao do proprio usuario pelo id da sessao', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria' } as any);
    const update = vi.spyOn(prisma.usuario, 'update').mockResolvedValue({ name: 'Maria', image: null, desc: doc } as any);

    const response = await call(PUT, 'maria', { desc: doc });

    expect(response.status).toBe(200);
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'user-maria' }, data: { desc: doc } }));
  });

  it('recusa desc que nao e um documento do TipTap', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria' } as any);
    const update = vi.spyOn(prisma.usuario, 'update');

    const response = await call(PUT, 'maria', { desc: '<script>alert(1)</script>' });

    expect(response.status).toBe(400);
    expect(update).not.toHaveBeenCalled();
  });

  it('recusa desc grande demais', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria' } as any);
    const update = vi.spyOn(prisma.usuario, 'update');
    const enorme = { type: 'doc', content: [{ type: 'text', text: 'x'.repeat(200_000) }] };

    const response = await call(PUT, 'maria', { desc: enorme });

    expect(response.status).toBe(413);
    expect(update).not.toHaveBeenCalled();
  });

  it('recusa apresentacao com link, seja marca de link ou endereco no texto', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria' } as any);
    const update = vi.spyOn(prisma.usuario, 'update');
    const comMarca = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Meu site', marks: [{ type: 'link', attrs: { href: 'https://golpe.io' } }] }] }] };
    const comTexto = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Chama em golpe[.]io' }] }] };

    for (const desc of [comMarca, comTexto]) {
      const response = await call(PUT, 'maria', { desc });
      expect(response.status).toBe(400);
    }
    expect(update).not.toHaveBeenCalled();
  });

  it('nao devolve o perfil de outro slug no GET', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria', name: 'Maria', image: null, desc: doc } as any);

    const response = await call(GET, 'joao');

    expect(response.status).toBe(403);
  });

  it('devolve o proprio perfil no GET sem expor o slug', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria', name: 'Maria', image: null, desc: doc } as any);

    const response = await call(GET, 'maria');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Maria', image: null, desc: doc });
  });
});

describe('PUT /api/nextsteps/user/[slug] com moderacao da bio', () => {
  const bio = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(moderarTexto).mockReset();
    vi.mocked(registrarModeracao).mockReset();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ slug: 'maria' } as any);
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({ name: 'Maria', image: null, desc: doc } as any);
    vi.stubEnv('MODERACAO_MODO', 'ativo');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('bio com texto proibido: 422 e nada gravado', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('REPROVADO'));

    const response = await call(PUT, 'maria', { desc: bio('Vou te encher de porrada') });

    expect(response.status).toBe(422);
    expect((await response.json()).error).toMatch(/termos de uso/);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
    expect(moderarTexto).toHaveBeenCalledWith('Vou te encher de porrada');
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'bio', userId: 'user-maria' }));
  });

  it('bio em revisao: grava e registra para a fila', async () => {
    vi.mocked(moderarTexto).mockResolvedValue(resultado('EM_REVISAO'));

    const response = await call(PUT, 'maria', { desc: bio('Ensaios sensuais') });

    expect(response.status).toBe(200);
    expect(prisma.usuario.update).toHaveBeenCalled();
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'bio', resultado: expect.objectContaining({ status: 'EM_REVISAO' }) }));
  });

  it('apagar a bio (desc null) nao chama a API', async () => {
    const response = await call(PUT, 'maria', { desc: null });

    expect(response.status).toBe(200);
    expect(moderarTexto).not.toHaveBeenCalled();
  });

  it('outro slug recusa antes de gastar chamada', async () => {
    expect((await call(PUT, 'joao', { desc: bio('Oi') })).status).toBe(403);
    expect(moderarTexto).not.toHaveBeenCalled();
  });
});
