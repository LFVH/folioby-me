import prisma from "@/prisma"
import { isReservedUserSlug } from "@/lib/user-slug"
const slugCache = {
  data: [] as string[],
  timestamp: 0,
  ttl: 5 * 60 * 1000, // 5min
  isRefreshing: false
}
async function fetchSlugsFromDB(): Promise<string[]> {
  const users = await prisma.usuario.findMany({
    where: { isPremium: true, isBlocked: false },
    select: { slug: true }
  })
  return users
    .map((user: { slug: string | null }) => user.slug)
    .filter((slug): slug is string => {
      return typeof slug === 'string' && !isReservedUserSlug(slug)
    })
}
export async function getValidUserSlugs(): Promise<string[]> {
  const now = Date.now()
  const isCacheValid = slugCache.data.length > 0 && 
                      (now - slugCache.timestamp) < slugCache.ttl
  if (isCacheValid) {
    return slugCache.data
  }
  if (slugCache.isRefreshing) {
    return slugCache.data.length > 0 ? slugCache.data : []
  }
  try {
    slugCache.isRefreshing = true
    const freshSlugs = await fetchSlugsFromDB()
    slugCache.data = freshSlugs
    slugCache.timestamp = now
    slugCache.isRefreshing = false
    return freshSlugs
  } catch (error) {
    slugCache.isRefreshing = false
    console.error('❌ Erro ao atualizar cache:', error)
    return slugCache.data
  }
}
export async function refreshSlugCache(): Promise<void> {
  try {
    const freshSlugs = await fetchSlugsFromDB()
    slugCache.data = freshSlugs
    slugCache.timestamp = Date.now()
      } catch (error) {
    console.error('❌ Falha ao refresh cache:', error)
    slugCache.timestamp = 0
  }
}
export function invalidateSlugCache(): void {
  slugCache.timestamp = 0
}
export function getCachedSlugsSync(): string[] {
  return slugCache.data
}
