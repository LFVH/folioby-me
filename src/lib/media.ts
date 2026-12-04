import { head } from '@vercel/blob'
import { BlobService } from './blob-service'
import prisma from '@/prisma'

const BLOB_HOST_SUFFIX = '.public.blob.vercel-storage.com'

// Só aceitamos mídia hospedada no nosso Vercel Blob: é o que conta na cota de armazenamento.
export function isBlobUrl(valor: string): boolean {
  try {
    const url = new URL(valor)
    return url.protocol === 'https:' && url.hostname.endsWith(BLOB_HOST_SUFFIX)
  } catch {
    return false
  }
}

// Foto de perfil só vale se estiver na pasta de perfil do próprio usuário (nextsteps/users/<id>/profile/).
// O caminho é montado em minúsculas por BlobService.buildShortUniquePath.
export function isFotoDePerfilDoUsuario(valor: string, userId: string): boolean {
  if (!isBlobUrl(valor)) return false
  const pasta = `/nextsteps/users/${userId.toLowerCase()}/profile/`
  const caminho = new URL(valor).pathname
  if (!caminho.startsWith(pasta)) return false
  const arquivo = caminho.slice(pasta.length)
  return arquivo.length > 0 && !arquivo.includes('/') && !arquivo.includes('%')
}

// Pasta dos arquivos de conteúdo de cada usuário. O id no caminho é o que prova de quem é o arquivo.
export function pastaDeConteudoDoUsuario(userId: string): string {
  return `nextsteps/users/${userId.toLowerCase()}/conteudos`
}

// Arquivo de conteúdo só vale se estiver dentro da pasta de conteúdos do próprio usuário.
export function isMidiaDoUsuario(valor: string, userId: string): boolean {
  if (!isBlobUrl(valor)) return false
  const pasta = `/${pastaDeConteudoDoUsuario(userId)}/`
  const caminho = new URL(valor).pathname
  return caminho.startsWith(pasta) && caminho.length > pasta.length && !caminho.includes('%')
}

const PASTA_DE_USUARIOS = '/nextsteps/users/'

// Das mídias gravadas num conteúdo, devolve só as que este usuário pode apagar do Blob.
// - Na pasta dele: pode.
// - Na pasta de outro usuário: nunca.
// - Arquivo antigo, de antes da pasta por usuário: só se nenhum conteúdo de outra pessoa usa o mesmo arquivo.
export async function midiasQuePodemSerApagadas(urls: string[], userId: string): Promise<string[]> {
  const apagaveis: string[] = []
  for (const url of urls) {
    if (isMidiaDoUsuario(url, userId)) {
      apagaveis.push(url)
      continue
    }
    if (!isBlobUrl(url) || new URL(url).pathname.startsWith(PASTA_DE_USUARIOS)) continue

    const usadoPorOutro = await prisma.conteudo.count({
      where: { userId: { not: userId }, OR: [{ mediaUrls: { has: url } }, { link: url }] },
    })
    if (usadoPorOutro === 0) apagaveis.push(url)
  }
  return apagaveis
}

// Tamanho real das mídias, lido no Blob. O valor enviado pelo navegador não é confiável.
export async function medirMidias(urls: string[]): Promise<number> {
  const tamanhos = await Promise.all(urls.map(async (url) => (await head(url)).size))
  return tamanhos.reduce((total, tamanho) => total + tamanho, 0)
}

// Remove mídias que acabaram de subir mas não foram aceitas (ex.: cota estourada).
// Só apaga o que está na pasta do próprio usuário.
export async function descartarMidias(urls: string[], userId: string): Promise<void> {
  await Promise.all(urls.filter((url) => isMidiaDoUsuario(url, userId)).map((url) => BlobService.deleteFile(url)))
}
