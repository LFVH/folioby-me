import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/prisma';
import { isHis, verifyUser } from '@/utils/verifyUserAuth';
import { GET } from './route';

vi.mock('@/utils/verifyUserAuth', () => ({ verifyUser: vi.fn(), isHis: vi.fn() }));

function abrir(id = '5') {
  return GET(new NextRequest(`http://localhost/api/nextsteps/conteudos/${id}`), { params: Promise.resolve({ id }) });
}

describe('GET /api/nextsteps/conteudos/[id] (tela de edicao)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.mocked(isHis).mockResolvedValue(true);
  });

  it('nao pede o storageBytes (BigInt) nem os bytes antigos, que quebravam o JSON', async () => {
    vi.spyOn(prisma.conteudo, 'findUnique').mockResolvedValue({ id: 5, name: 'Reel', moderacaoStatus: 'EM_REVISAO', categorias: [] } as any);

    const response = await abrir();

    expect(response.status).toBe(200);
    const select = (vi.mocked(prisma.conteudo.findUnique).mock.calls[0][0] as any).select;
    expect(select.storageBytes).toBeUndefined();
    expect(select.data).toBeUndefined();
    expect(select.moderacaoStatus).toBe(true);
    expect((await response.json()).data.moderacaoStatus).toBe('EM_REVISAO');
  });
});
