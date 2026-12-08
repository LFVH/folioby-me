// src/app/api/letsgo/categorias/route.ts
import { NextRequest, NextResponse } from 'next/server'
import prisma from "../../../../prisma";
import { findBySlug } from '@/utils/verifyUserAuth';
import { DOMINIOS_PERMITIDOS, urlDeDominioPermitido } from '@/lib/profile-links';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url)
    const slug = searchParams.get('slug')
    if(!slug) return NextResponse.json(
      { 
        success: false,
        error: 'Erro interno do servidor',
        message: 'Erro Slug'
      },
      { status: 500 }
    )
    const userDB = await findBySlug(slug)
    if(userDB instanceof NextResponse) return userDB;
    // A vitrine só mostra conteúdo aprovado pela moderação (em análise, pendente e reprovado ficam de fora).
    // Categoria cujos conteúdos estão todos fora da vitrine também não aparece.
    const conteudoVisivel = { userId: userDB.id, moderacaoStatus: 'APROVADO' as const }
    const [categorias, total] = await Promise.all([
    prisma.categoria.findMany({
      where: {
        conteudos: {
          some: conteudoVisivel
        }
      },
      include: {
        conteudos: {
          where: conteudoVisivel,
          select: {
            id: true,
            name: true,
            filename: true,
            mimetype: true,
            mediaType: true,
            mediaUrls: true,
            link: true,
            linkext: true,
            fonte: true,
            createdAt: true,
            isTrend: true,
          },
          orderBy: [
            { isTrend: 'desc' },   // istrend true vem antes
            { createdAt: 'desc' },
          ],
        }
      },
        orderBy: [
          { isTrend: 'desc' },
          { createdAt: 'desc' },
        ],
      }),
      prisma.categoria.count({
        where: {
          conteudos: {
            some: conteudoVisivel
          }
        }
      })
    ])
    // Link externo salvo antes da lista de domínios: só abre se ainda for de um site aceito.
    const categoriasSeguras = categorias.map((categoria) => ({
      ...categoria,
      conteudos: categoria.conteudos.map((conteudo) => ({
        ...conteudo,
        linkext: conteudo.linkext ? urlDeDominioPermitido(conteudo.linkext, DOMINIOS_PERMITIDOS) : null,
      })),
    }))
    return NextResponse.json({
      success: true,
      data: categoriasSeguras,
      name: userDB.name
    })
  } catch (error) {
    console.error('Erro ao buscar categorias:', error)
    return NextResponse.json(
      { 
        success: false,
        error: 'Erro interno do servidor',
        message: error instanceof Error ? error.message : 'Erro desconhecido'
      },
      { status: 500 }
    )
  }
}