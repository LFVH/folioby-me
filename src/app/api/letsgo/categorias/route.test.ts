import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/prisma';
import { findBySlug } from '@/utils/verifyUserAuth';
import { GET } from './route';

vi.mock('@/utils/verifyUserAuth', () => ({ findBySlug: vi.fn() }));

describe('GET /api/letsgo/categorias (vitrine publica)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(findBySlug).mockResolvedValue({ id: 'user-maria', name: 'Maria' } as any);
    vi.spyOn(prisma.categoria, 'findMany').mockResolvedValue([]);
    vi.spyOn(prisma.categoria, 'count').mockResolvedValue(0);
  });

  it('so mostra conteudo aprovado, na lista e na escolha das categorias', async () => {
    const response = await GET(new NextRequest('http://localhost/api/letsgo/categorias?slug=maria'));

    expect(response.status).toBe(200);
    const visivel = { userId: 'user-maria', moderacaoStatus: 'APROVADO' };
    const busca = vi.mocked(prisma.categoria.findMany).mock.calls[0][0] as any;
    expect(busca.where.conteudos.some).toEqual(visivel);
    expect(busca.include.conteudos.where).toEqual(visivel);
    const contagem = vi.mocked(prisma.categoria.count).mock.calls[0][0] as any;
    expect(contagem.where.conteudos.some).toEqual(visivel);
  });
});
