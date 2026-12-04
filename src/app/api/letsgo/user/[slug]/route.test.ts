import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import prisma from '@/prisma';
import { GET } from './route';

function buscar(slug: string) {
  return GET(new NextRequest(`http://localhost/api/letsgo/user/${slug}`), { params: Promise.resolve({ slug }) });
}

describe('GET /api/letsgo/user/[slug]', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('devolve o perfil publico de um usuario ativo', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ name: 'Maria', image: null, desc: null, links: [], isBlocked: false } as any);

    const response = await buscar('maria');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ name: 'Maria', image: null, desc: null, links: [] });
  });

  it('esconde links fora da lista e tira a marca de link da apresentacao salvos antes da regra', async () => {
    const desc = { type: 'doc', content: [{ type: 'text', text: 'site', marks: [{ type: 'bold' }, { type: 'link', attrs: { href: 'https://golpe.io' } }] }] };
    const links = [[1, 'https://instagram.com/maria', 'Insta'], [0, 'https://golpe.io', 'Site'], [12, 'mailto:maria@exemplo.com', 'E-mail'], 'lixo'];
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ name: 'Maria', image: null, desc, links, isBlocked: false } as any);

    const corpo = await (await buscar('maria')).json();

    expect(corpo.links).toEqual([[1, 'https://instagram.com/maria', 'Insta'], [12, 'mailto:maria@exemplo.com', 'E-mail']]);
    expect(corpo.desc).toEqual({ type: 'doc', content: [{ type: 'text', text: 'site', marks: [{ type: 'bold' }] }] });
  });

  it('responde 404 para usuario bloqueado', async () => {
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ name: 'Bloqueado', image: null, desc: null, links: [], isBlocked: true } as any);

    const response = await buscar('bloqueado');

    expect(response.status).toBe(404);
  });
});
