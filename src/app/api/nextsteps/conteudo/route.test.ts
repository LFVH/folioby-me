import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { del, head } from '@vercel/blob';
import prisma from '@/prisma';
import { verifyUser } from '@/utils/verifyUserAuth';
import { MAX_USER_STORAGE_BYTES } from '@/lib/storage-quota';
import { moderarConteudo, registrarModeracao, type ResultadoModeracao, type StatusModeracao } from '@/lib/moderacao';
import { POST } from './route';

vi.mock('@/utils/verifyUserAuth', () => ({ verifyUser: vi.fn() }));
vi.mock('@vercel/blob', () => ({ head: vi.fn(), del: vi.fn(), put: vi.fn(), list: vi.fn() }));
vi.mock('@/lib/moderacao', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/moderacao')>()),
  moderarConteudo: vi.fn(),
  moderarTexto: vi.fn(),
  registrarModeracao: vi.fn(),
}));

function resultado(status: StatusModeracao): ResultadoModeracao {
  return { status, notas: {}, categoria: null, nota: 0, latenciaMs: 1, erro: null, provedor: 'openai', modelo: 'omni-moderation-latest' };
}

const MB = 1024 * 1024;
const blob = 'https://abc123.public.blob.vercel-storage.com/nextsteps/users/user-maria/conteudos/a.gif';
const deOutro = 'https://abc123.public.blob.vercel-storage.com/nextsteps/users/user-joao/conteudos/dele.gif';
const antigoDeOutro = 'https://abc123.public.blob.vercel-storage.com/nextsteps/dele.gif';
const valido = { name: 'Reel', categoriasIds: [1], mediaUrls: [blob], link: blob };

function criar(body: unknown) {
  return POST(new NextRequest('http://localhost/api/nextsteps/conteudo', { method: 'POST', body: JSON.stringify(body) }));
}

describe('POST /api/nextsteps/conteudo', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(head).mockReset();
    vi.mocked(del).mockReset();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.categoria, 'findMany').mockResolvedValue([{ id: 1 }] as any);
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ storageUsedBytes: 0n } as any);
    vi.spyOn(prisma.conteudo, 'create').mockResolvedValue({ id: 7 } as any);
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({} as any);
  });

  it('usa o tamanho real do Blob e ignora o storageBytes do navegador', async () => {
    vi.mocked(head).mockResolvedValue({ size: 3 * MB } as any);

    const response = await criar({ ...valido, storageBytes: 1 });

    expect(response.status).toBe(200);
    expect(prisma.conteudo.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ storageBytes: BigInt(3 * MB) }) })
    );
    expect(prisma.usuario.update).toHaveBeenCalledWith({
      where: { id: 'user-maria' },
      data: { storageUsedBytes: { increment: BigInt(3 * MB) } },
    });
  });

  it('recusa e apaga o arquivo enviado quando estoura a cota de 2 GB', async () => {
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue({ storageUsedBytes: BigInt(MAX_USER_STORAGE_BYTES - MB) } as any);
    vi.mocked(head).mockResolvedValue({ size: 2 * MB } as any);

    const response = await criar(valido);

    expect(response.status).toBe(400);
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
    expect(del).toHaveBeenCalledWith(blob);
  });

  it('recusa midia de fora do nosso Blob sem consultar tamanho', async () => {
    const response = await criar({ ...valido, mediaUrls: ['https://outro-site.com/a.gif'] });

    expect(response.status).toBe(400);
    expect(head).not.toHaveBeenCalled();
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
  });

  it('recusa nome longo demais e link externo que nao seja http(s)', async () => {
    expect((await criar({ ...valido, name: 'x'.repeat(121) })).status).toBe(400);
    expect((await criar({ ...valido, linkext: 'javascript:alert(1)' })).status).toBe(400);
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
  });

  it('recusa arquivo do Blob fora da pasta do usuario e nunca o apaga, mesmo estourando a cota', async () => {
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue({ storageUsedBytes: BigInt(MAX_USER_STORAGE_BYTES - MB) } as any);
    vi.mocked(head).mockResolvedValue({ size: 2 * MB } as any);

    for (const url of [deOutro, antigoDeOutro]) {
      const response = await criar({ ...valido, mediaUrls: [url], link: url });
      expect(response.status).toBe(400);
    }
    expect(head).not.toHaveBeenCalled();
    expect(del).not.toHaveBeenCalled();
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
  });

  it('recusa link de outro site com 400', async () => {
    vi.mocked(head).mockResolvedValue({ size: MB } as any);

    const response = await criar({ ...valido, link: 'https://outro-site.com/a.gif' });

    expect(response.status).toBe(400);
    expect(head).not.toHaveBeenCalled();
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
  });

  it('nao cria conteudo so com link, sem arquivo medido no Blob', async () => {
    const response = await criar({ name: 'Reel', categoriasIds: [1], link: blob });

    expect(response.status).toBe(400);
    expect(head).not.toHaveBeenCalled();
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
  });

  it('recusa quando nao consegue confirmar o arquivo no Blob', async () => {
    vi.mocked(head).mockRejectedValue(new Error('not found'));

    const response = await criar(valido);

    expect(response.status).toBe(400);
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
  });

  it('moderacao desligada: nao chama a API e grava aprovado', async () => {
    vi.mocked(moderarConteudo).mockClear();
    vi.mocked(head).mockResolvedValue({ size: MB } as any);

    const response = await criar(valido);

    expect(response.status).toBe(200);
    expect(moderarConteudo).not.toHaveBeenCalled();
    expect(prisma.conteudo.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ moderacaoStatus: 'APROVADO' }) })
    );
  });
});

describe('POST /api/nextsteps/conteudo com moderacao', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(head).mockReset();
    vi.mocked(del).mockReset();
    vi.mocked(moderarConteudo).mockReset();
    vi.mocked(registrarModeracao).mockReset();
    vi.mocked(head).mockResolvedValue({ size: MB } as any);
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.categoria, 'findMany').mockResolvedValue([{ id: 1 }] as any);
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ storageUsedBytes: 0n } as any);
    vi.spyOn(prisma.conteudo, 'create').mockImplementation(((args: any) =>
      Promise.resolve({ id: 7, moderacaoStatus: args.data.moderacaoStatus })) as any);
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({} as any);
    vi.stubEnv('MODERACAO_MODO', 'ativo');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('aprovado: salva aprovado e registra a checagem com o id do conteudo', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('APROVADO'));

    const response = await criar({ ...valido, fonte: 'Instagram' });

    expect(response.status).toBe(200);
    expect(moderarConteudo).toHaveBeenCalledWith({ texto: 'Reel\nInstagram', urls: [blob] });
    expect(prisma.conteudo.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ moderacaoStatus: 'APROVADO', moderadoEm: expect.any(Date) }) })
    );
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoTipo: 'conteudo', alvoId: 7, modo: 'ativo' }));
  });

  it('reprovado: 422 com mensagem, apaga o arquivo, nao grava e nao conta na cota', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('REPROVADO'));

    const response = await criar(valido);
    const corpo = await response.json();

    expect(response.status).toBe(422);
    expect(corpo.error).toMatch(/termos de uso/);
    expect(corpo.error).toMatch(/contact@folioby\.me/);
    expect(del).toHaveBeenCalledWith(blob);
    expect(prisma.conteudo.create).not.toHaveBeenCalled();
    expect(prisma.usuario.update).not.toHaveBeenCalled();
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ alvoId: null, urls: [blob] }));
  });

  it('em revisao: salva fora da vitrine e avisa na mensagem', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('EM_REVISAO'));

    const response = await criar(valido);
    const corpo = await response.json();

    expect(response.status).toBe(200);
    expect(corpo.data.moderacaoStatus).toBe('EM_REVISAO');
    expect(corpo.message).toMatch(/em análise/);
    expect(del).not.toHaveBeenCalled();
  });

  it('API fora: salva pendente, sem data de moderacao', async () => {
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('PENDENTE'));

    const response = await criar(valido);

    expect(response.status).toBe(200);
    expect(prisma.conteudo.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ moderacaoStatus: 'PENDENTE', moderadoEm: null }) })
    );
  });

  it('modo sombra: reprovado nao recusa, grava aprovado e registra como sombra', async () => {
    vi.stubEnv('MODERACAO_MODO', 'sombra');
    vi.mocked(moderarConteudo).mockResolvedValue(resultado('REPROVADO'));

    const response = await criar(valido);

    expect(response.status).toBe(200);
    expect(del).not.toHaveBeenCalled();
    expect(prisma.conteudo.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ moderacaoStatus: 'APROVADO' }) })
    );
    expect(registrarModeracao).toHaveBeenCalledWith(expect.objectContaining({ modo: 'sombra', alvoId: 7 }));
  });

  it('nao chama a moderacao quando a cota ja recusou', async () => {
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue({ storageUsedBytes: BigInt(MAX_USER_STORAGE_BYTES) } as any);

    const response = await criar(valido);

    expect(response.status).toBe(400);
    expect(moderarConteudo).not.toHaveBeenCalled();
  });
});
