import { NextRequest, NextResponse } from 'next/server'
import prisma from "../../../../prisma"
import { verifyUser } from "@/utils/verifyUserAuth"
import { applyUserStorageDelta, checkUserStorageQuotaByDelta, removeUserStorageBytes } from '@/lib/storage-quota'
import { validarConteudo } from '@/lib/conteudo-input'
import { descartarMidias, isMidiaDoUsuario, medirMidias } from '@/lib/media'
import { MENSAGEM_RECUSA, checarConteudo, mensagemDeSalvo, registrarChecagem } from '@/lib/moderacao/conteudo'

const serializeJsonSafe = <T>(value: T): T => {
  if (typeof value === 'bigint') {
    return Number(value) as T
  }

  if (Array.isArray(value)) {
    return value.map((item) => serializeJsonSafe(item)) as T
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, serializeJsonSafe(item)])
    ) as T
  }

  return value
}

const normalizeCategoriaIds = (value: unknown) => {
  if (!Array.isArray(value)) return []

  return [
    ...new Set(
      value
        .map((item) => Number(item))
        .filter((item) => Number.isInteger(item) && item > 0)
    ),
  ]
}

export async function GET(request: NextRequest) {
  try {
    const authResult = await verifyUser()
    if (authResult instanceof NextResponse) return authResult

    const { userId, isPremium } = authResult
    if (!isPremium) {
      return NextResponse.json(
        { success: false, error: '404 Not Found' },
        { status: 403 }
      )
    }

    const { searchParams } = new URL(request.url)
    const page = parseInt(searchParams.get('page') || '1')
    const limit = parseInt(searchParams.get('limit') || '12')
    const search = searchParams.get('search')
    const skip = (page - 1) * limit

    const where: any = {
      userId,
    }

    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { filename: { contains: search, mode: 'insensitive' } },
      ]
    }

    const [conteudos, total] = await Promise.all([
      prisma.conteudo.findMany({
        where,
        select: {
          id: true,
          name: true,
          filename: true,
          mimetype: true,
          link: true,
          linkext: true,
          mediaUrls: true,
          mediaType: true,
          isTrend: true,
          moderacaoStatus: true,
          createdAt: true,
          updatedAt: true,
          categorias: {
            select: {
              id: true,
              nome: true,
              name: true,
            },
          },
        },
        orderBy: [
          {
            isTrend: 'desc',
          },
          {
            updatedAt: 'desc',
          },
        ],
        skip,
        take: limit,
      }),
      prisma.conteudo.count({ where }),
    ])

    const totalPages = Math.ceil(total / limit)
    const hasNextPage = page < totalPages
    const hasPrevPage = page > 1

    return NextResponse.json({
      success: true,
      data: serializeJsonSafe(conteudos),
      pagination: {
        currentPage: page,
        totalPages,
        totalItems: total,
        hasNextPage,
        hasPrevPage,
        nextPage: hasNextPage ? page + 1 : null,
        prevPage: hasPrevPage ? page - 1 : null,
      },
    })
  } catch (error) {
    console.error('Erro ao buscar conteudos:', error)
    return NextResponse.json(
      { success: false, error: 'Erro interno do servidor' },
      { status: 500 }
    )
  }
}

export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyUser()
    if (authResult instanceof NextResponse) return authResult

    const { userId, isPremium } = authResult
    if (!isPremium) {
      return NextResponse.json(
        { success: false, error: '404 Not Found' },
        { status: 403 }
      )
    }

    const body = await request.json()
    const { categoriasIds, isSequence } = body

    const validacao = validarConteudo(body)
    if (!validacao.ok) {
      return NextResponse.json(
        { success: false, error: validacao.error },
        { status: 400 }
      )
    }

    const {
      name: normalizedName,
      fonte: normalizedFonte,
      linkext: normalizedLinkext,
      mediaUrls: normalizedMediaUrls,
    } = validacao.value
    const normalizedCategoriasIds = normalizeCategoriaIds(categoriasIds)

    if (!normalizedName) {
      return NextResponse.json(
        { success: false, error: 'Informe o nome do conteudo.' },
        { status: 400 }
      )
    }

    if (normalizedCategoriasIds.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Selecione pelo menos uma categoria.' },
        { status: 400 }
      )
    }

    // O link gravado sai sempre da primeira mídia medida no Blob, nunca do que o navegador mandou.
    if (normalizedMediaUrls.length === 0) {
      return NextResponse.json(
        { success: false, error: 'Envie um arquivo antes de salvar o conteudo.' },
        { status: 400 }
      )
    }

    // Só aceita arquivo da pasta do próprio usuário: o de outra pessoa não é medido, não é usado e nunca é apagado.
    if (normalizedMediaUrls.some((url) => !isMidiaDoUsuario(url, userId))) {
      return NextResponse.json(
        { success: false, error: 'Arquivo inválido. Envie o arquivo pelo formulário do FolioBy.' },
        { status: 400 }
      )
    }

    const categoriasValidas = await prisma.categoria.findMany({
      where: {
        id: {
          in: normalizedCategoriasIds,
        },
        userId,
      },
      select: {
        id: true,
      },
    })

    if (categoriasValidas.length !== normalizedCategoriasIds.length) {
      return NextResponse.json(
        { success: false, error: 'Uma ou mais categorias selecionadas sao invalidas.' },
        { status: 400 }
      )
    }

    // Tamanho real lido no Blob; o storageBytes enviado pelo navegador é ignorado.
    let requestedStorageBytes = 0
    if (normalizedMediaUrls.length > 0) {
      try {
        requestedStorageBytes = await medirMidias(normalizedMediaUrls)
      } catch (error) {
        console.error('Erro ao medir mídia no Vercel Blob:', error instanceof Error ? error.message : error)
        return NextResponse.json(
          { success: false, error: 'Nao foi possivel confirmar o arquivo enviado. Envie de novo.' },
          { status: 400 }
        )
      }

      const quota = await checkUserStorageQuotaByDelta(userId, requestedStorageBytes)
      if (!quota.allowed) {
        await descartarMidias(normalizedMediaUrls, userId)
        return NextResponse.json(
          { success: false, error: quota.message },
          { status: 400 }
        )
      }
    }

    // Moderação depois da cota (as mídias já foram confirmadas no Blob) e antes de gravar.
    const checagem = await checarConteudo({
      name: normalizedName,
      fonte: normalizedFonte,
      urlsNovas: normalizedMediaUrls,
    })
    if (checagem.recusar) {
      await descartarMidias(normalizedMediaUrls, userId)
      await registrarChecagem(checagem, { userId, alvoId: null, urls: normalizedMediaUrls })
      return NextResponse.json(
        { success: false, error: MENSAGEM_RECUSA, moderacaoStatus: 'REPROVADO' },
        { status: 422 }
      )
    }

    let mediaType = 'single'
    let filename = ''
    let mimetype = ''

    if (isSequence && normalizedMediaUrls.length > 0) {
      mediaType = 'sequence'
      filename = 'sequence'
      mimetype = 'image/sequence'
    } else if (normalizedMediaUrls.length > 0) {
      mediaType = 'single'

      const fileUrl = normalizedMediaUrls[0]
      filename = fileUrl.split('/').pop() || ''

      if (filename.endsWith('.mp4')) {
        mimetype = 'video/mp4'
      } else if (filename.endsWith('.pdf')) {
        mimetype = 'application/pdf'
      } else {
        mimetype = 'image/jpeg'
      }
    }

    const conteudo = await prisma.conteudo.create({
      data: {
        name: normalizedName,
        fonte: normalizedFonte,
        link: normalizedMediaUrls[0],
        linkext: normalizedLinkext,
        filename,
        mimetype,
        data: Buffer.from(''),
        mediaType,
        mediaUrls: normalizedMediaUrls,
        storageBytes: BigInt(requestedStorageBytes > 0 ? requestedStorageBytes : 0),
        // Explícito: com a moderação desligada ou em modo sombra, o conteúdo entra aprovado como antes.
        moderacaoStatus: checagem.status ?? 'APROVADO',
        moderadoEm: checagem.moderadoEm,
        categorias: {
          connect: categoriasValidas.map(({ id }: { id: number }) => ({ id })),
        },
        user: {
          connect: {
            id: userId,
          },
        },
      },
      select: {
        id: true,
        name: true,
        fonte: true,
        link: true,
        linkext: true,
        filename: true,
        mimetype: true,
        mediaType: true,
        mediaUrls: true,
        isTrend: true,
        moderacaoStatus: true,
        createdAt: true,
        updatedAt: true,
        categorias: {
          select: {
            id: true,
            nome: true,
            name: true,
          },
        },
      },
    })

    if (requestedStorageBytes > 0) {
      await applyUserStorageDelta(userId, requestedStorageBytes)
    }

    await registrarChecagem(checagem, { userId, alvoId: conteudo.id, urls: normalizedMediaUrls })

    return NextResponse.json({
      success: true,
      data: conteudo,
      message: mensagemDeSalvo(conteudo.moderacaoStatus, 'Conteudo criado com sucesso'),
    })
  } catch (error) {
    console.error('Erro ao criar conteudo:', error)
    return NextResponse.json(
      {
        success: false,
        error: 'Erro interno do servidor',
      },
      {
        status: 500,
      }
    )
  }
}
