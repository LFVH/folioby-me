import { describe, it, expect, vi, beforeEach } from 'vitest';
import prisma from '@/prisma';
import { refreshSlugCache, getCachedSlugsSync } from './slug-service';

describe('slug-service', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('so lista slugs de usuarios premium e nao bloqueados', async () => {
    vi.spyOn(prisma.usuario, 'findMany').mockResolvedValue([{ slug: 'maria' }] as any);

    await refreshSlugCache();

    expect(prisma.usuario.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { isPremium: true, isBlocked: false } })
    );
    expect(getCachedSlugsSync()).toEqual(['maria']);
  });
});
