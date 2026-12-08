import { NextRequest, NextResponse } from 'next/server'

import { userService } from '@/app/services/userService'
import { refreshSlugCache } from '@/lib/db/slug-service'
import { RECUSA_SLUG, checarTextoPerfil, registrarChecagemPerfil, textoDoSlug } from '@/lib/moderacao/perfil'
import { UserSlugError, assertValidUserSlug } from '@/lib/user-slug'
import { verifyUser } from '@/utils/verifyUserAuth'

export async function PUT(request: NextRequest) {
  try {
    const authResult = await verifyUser()
    if (authResult instanceof NextResponse) return authResult

    const { userId, isPremium } = authResult
    if (!isPremium) {
      return NextResponse.json(
        { error: '404 Not Found' },
        { status: 403 }
      )
    }
    const { slug } = await request.json()
    if (typeof slug !== 'string') {
      return NextResponse.json({ error: 'Slug inválido' }, { status: 400 })
    }

    // Formato primeiro (lança UserSlugError 400), depois a moderação do slug já normalizado.
    const slugValido = assertValidUserSlug(slug)
    const checagem = await checarTextoPerfil(textoDoSlug(slugValido))
    await registrarChecagemPerfil(checagem, { alvoTipo: 'slug', userId, alvoId: userId })
    if (checagem.recusar) {
      return NextResponse.json({ error: RECUSA_SLUG }, { status: 422 })
    }

    const updatedUser = await userService.updateSlug(userId, slugValido)
    await refreshSlugCache()

    return NextResponse.json({
      success: true,
      user: {
        slug: updatedUser.slug,
        name: updatedUser.name,
        image: updatedUser.image,
      },
    })
  } catch (error: any) {
    console.error('Error updating slug:', error)

    const status = error instanceof UserSlugError ? error.status : 500

    return NextResponse.json(
      { error: error.message || 'Erro ao atualizar slug' },
      { status }
    )
  }
}
