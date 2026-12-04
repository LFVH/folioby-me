import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { del, head, put } from '@vercel/blob';
import prisma from '@/prisma';
import { verifyUser } from '@/utils/verifyUserAuth';
import { MAX_PROFILE_IMAGE_BYTES, MAX_USER_STORAGE_BYTES } from '@/lib/storage-quota';
import { DELETE, POST, PUT } from './route';

vi.mock('@/utils/verifyUserAuth', () => ({ verifyUser: vi.fn() }));
vi.mock('@vercel/blob', () => ({ head: vi.fn(), del: vi.fn(), put: vi.fn(), list: vi.fn() }));

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function arquivo(bytes: number[], tamanho: number, tipo = 'image/png') {
  const conteudo = new Uint8Array(tamanho);
  conteudo.set(bytes);
  return new File([conteudo], 'foto.png', { type: tipo });
}

function enviar(file: File) {
  const form = new FormData();
  form.append('file', file);
  return POST(new NextRequest('http://localhost/api/nextsteps/user/image', { method: 'POST', body: form }));
}

describe('POST /api/nextsteps/user/image', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(put).mockReset().mockResolvedValue({ url: 'https://abc.public.blob.vercel-storage.com/foto.png' } as any);
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ storageUsedBytes: 0n } as any);
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({} as any);
  });

  it('recusa foto acima de 5 MB', async () => {
    const response = await enviar(arquivo(PNG, MAX_PROFILE_IMAGE_BYTES + 1));

    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it('recusa arquivo que diz ser imagem mas nao e', async () => {
    const response = await enviar(arquivo([0x3c, 0x73, 0x76, 0x67], 1024));

    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it('recusa tipo nao permitido', async () => {
    const response = await enviar(arquivo(PNG, 1024, 'image/svg+xml'));

    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it('recusa quando estoura a cota de 2 GB', async () => {
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue({ storageUsedBytes: BigInt(MAX_USER_STORAGE_BYTES - 100) } as any);

    const response = await enviar(arquivo(PNG, 1024));

    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it('aceita uma imagem valida e soma o tamanho na cota', async () => {
    const response = await enviar(arquivo(PNG, 2048));

    expect(response.status).toBe(200);
    expect(prisma.usuario.update).toHaveBeenCalledWith({
      where: { id: 'user-maria' },
      data: { storageUsedBytes: { increment: 2048n } },
    });
  });
});

const BLOB = 'https://abc.public.blob.vercel-storage.com';
const fotoAtual = `${BLOB}/nextsteps/users/user-maria/profile/atual.png`;
const fotoNova = `${BLOB}/nextsteps/users/user-maria/profile/nova.png`;

function trocar(body: Record<string, unknown>) {
  return PUT(new NextRequest('http://localhost/api/nextsteps/user/image', { method: 'PUT', body: JSON.stringify(body) }));
}

function remover(query = '') {
  return DELETE(new NextRequest(`http://localhost/api/nextsteps/user/image${query}`, { method: 'DELETE' }));
}

describe('PUT e DELETE /api/nextsteps/user/image', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(head).mockReset().mockResolvedValue({ size: 4096 } as any);
    vi.mocked(del).mockReset();
    vi.mocked(verifyUser).mockResolvedValue({ userId: 'user-maria', isPremium: true });
    vi.spyOn(prisma.usuario, 'findUnique').mockResolvedValue({ image: fotoAtual } as any);
    vi.spyOn(prisma.usuario, 'update').mockResolvedValue({} as any);
    vi.spyOn(prisma, '$executeRaw').mockResolvedValue(1 as any);
  });

  it('recusa imageUrl de outro dominio com 400', async () => {
    const response = await trocar({ imageUrl: 'https://outro-site.com/foto.png' });

    expect(response.status).toBe(400);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
  });

  it('recusa imageUrl do Blob fora da pasta de perfil do proprio usuario', async () => {
    expect((await trocar({ imageUrl: `${BLOB}/nextsteps/users/user-joao/profile/foto.png` })).status).toBe(400);
    expect((await trocar({ imageUrl: `${BLOB}/nextsteps/arquivo.png` })).status).toBe(400);
    expect((await trocar({ imageUrl: `${BLOB}/nextsteps/users/user-maria/profile/../../user-joao/profile/x.png` })).status).toBe(400);
    expect(prisma.usuario.update).not.toHaveBeenCalled();
  });

  it('troca a foto e apaga so a que estava gravada, com o tamanho lido no Blob', async () => {
    const response = await trocar({ imageUrl: fotoNova, oldImageUrl: `${BLOB}/nextsteps/users/user-joao/profile/dele.png`, oldImageSizeBytes: 999999999 });

    expect(response.status).toBe(200);
    expect(prisma.usuario.update).toHaveBeenCalledWith({ where: { id: 'user-maria' }, data: { image: fotoNova } });
    expect(head).toHaveBeenCalledWith(fotoAtual);
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith(fotoAtual);
    expect(prisma.$executeRaw).toHaveBeenCalledWith(expect.anything(), 4096n, 'user-maria');
  });

  it('remover apaga so a foto gravada no banco e ignora a URL e o tamanho do navegador', async () => {
    const outra = encodeURIComponent(`${BLOB}/nextsteps/users/user-joao/profile/dele.png`);
    const response = await remover(`?url=${outra}&sizeBytes=999999999`);

    expect(response.status).toBe(200);
    expect(del).toHaveBeenCalledTimes(1);
    expect(del).toHaveBeenCalledWith(fotoAtual);
    expect(prisma.$executeRaw).toHaveBeenCalledWith(expect.anything(), 4096n, 'user-maria');
    expect(prisma.usuario.update).toHaveBeenCalledWith({ where: { id: 'user-maria' }, data: { image: null } });
  });

  it('remover sem foto gravada nao apaga nada no Blob', async () => {
    vi.mocked(prisma.usuario.findUnique).mockResolvedValue({ image: null } as any);

    const response = await remover();

    expect(response.status).toBe(200);
    expect(del).not.toHaveBeenCalled();
    expect(prisma.$executeRaw).not.toHaveBeenCalled();
  });
});

