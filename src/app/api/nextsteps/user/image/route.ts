// app/api/nextsteps/user/image/route.ts
import { NextRequest, NextResponse } from 'next/server';
import { BlobService } from '@/lib/blob-service';
import { checkUserStorageQuotaByDelta, MAX_PROFILE_IMAGE_BYTES, MAX_USER_STORAGE_BYTES, removeUserStorageBytes, applyUserStorageDelta } from '@/lib/storage-quota';
import { verifyUser } from '@/utils/verifyUserAuth';
import prisma from '@/prisma';
import { tipoRealDaImagem } from '@/lib/image-signature';
import { head } from '@vercel/blob';
import { isFotoDePerfilDoUsuario } from '@/lib/media';
import { RECUSA_FOTO, checarFotoPerfil, registrarChecagemPerfil } from '@/lib/moderacao/perfil';

// Apaga do Blob a foto que está gravada no banco e devolve à cota o tamanho lido no próprio Blob.
// Nada aqui vem do navegador: nem a URL, nem o tamanho.
async function apagarFotoGravada(userId: string, urlGravada: string) {
  // Fora da pasta de perfil do usuário (foto antiga, avatar externo) não é nossa para apagar.
  if (!isFotoDePerfilDoUsuario(urlGravada, userId)) return;

  let tamanho = 0;
  try {
    tamanho = (await head(urlGravada)).size;
  } catch (error) {
    console.error('Erro ao medir a foto antiga no Blob:', error instanceof Error ? error.message : error);
  }

  await BlobService.deleteFile(urlGravada);
  await removeUserStorageBytes(userId, tamanho);
}

// POST - Upload de nova imagem
export async function POST(request: NextRequest) {
  try {
    const authResult = await verifyUser();
    if (authResult instanceof NextResponse) return authResult;
    const { userId, isPremium } = authResult;
    if (!isPremium) {
      return NextResponse.json(
        { error: '404 Not Found' },
        { status: 403 }
      );
    }

    const formData = await request.formData();
    const file = formData.get('file') as File;

    if (!file) {
      return NextResponse.json(
        { error: 'Nenhum arquivo enviado' },
        { status: 400 }
      );
    }

    // Validar imagem
    const validation = BlobService.validateImage(file);
    if (!validation.valid) {
      return NextResponse.json(
        { error: validation.error },
        { status: 400 }
      );
    }

    if (file.size > MAX_PROFILE_IMAGE_BYTES) {
      return NextResponse.json(
        { error: 'Arquivo muito grande. Máximo 5MB para foto de perfil.' },
        { status: 400 }
      );
    }

    // O tipo declarado vem do navegador; a assinatura do arquivo confirma que é mesmo uma imagem.
    const cabecalho = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    if (!tipoRealDaImagem(cabecalho)) {
      return NextResponse.json(
        { error: 'O arquivo não é uma imagem válida. Use GIF, JPEG, PNG, WebP ou AVIF.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_USER_STORAGE_BYTES) {
      return NextResponse.json(
        { error: 'Não é possivel inserir esse arquivo pois excede 2GB de armazenamento por usuario' },
        { status: 400 }
      );
    }

    const quota = await checkUserStorageQuotaByDelta(userId, file.size);
    if (!quota.allowed) {
      return NextResponse.json(
        { error: quota.message },
        { status: 400 }
      );
    }

    // Moderação com os bytes que o servidor já tem: a foto recusada nunca chega ao Blob.
    const checagem = await checarFotoPerfil(new Uint8Array(await file.arrayBuffer()));
    if (checagem.recusar) {
      await registrarChecagemPerfil(checagem, { alvoTipo: 'foto_perfil', userId, alvoId: userId });
      return NextResponse.json(
        { error: RECUSA_FOTO },
        { status: 422 }
      );
    }

    const path = BlobService.buildShortUniquePath(`nextsteps/users/${userId}/profile`, file.name);

    // Upload para o blob
    const uploaded = await BlobService.uploadFromClient(file, path);
    await applyUserStorageDelta(userId, uploaded.size);
    await registrarChecagemPerfil(checagem, { alvoTipo: 'foto_perfil', userId, alvoId: userId, urls: [uploaded.url] });

    return NextResponse.json({
      url: uploaded.url,
      filename: uploaded.filename,
      size: uploaded.size
    });

  } catch (error) {
    console.error('Erro no upload:', error);
    return NextResponse.json(
      { error: 'Erro interno ao fazer upload' },
      { status: 500 }
    );
  }
}

// PUT - Atualizar URL da imagem no perfil
export async function PUT(request: NextRequest) {
  try {
    const authResult = await verifyUser();
    if (authResult instanceof NextResponse) return authResult;
    const { userId, isPremium } = authResult;
    if (!isPremium) {
      return NextResponse.json(
        { error: '404 Not Found' },
        { status: 403 }
      );
    }

    // oldImageUrl e oldImageSizeBytes do navegador são ignorados: vale o que está no banco.
    const { imageUrl } = await request.json();

    if (!imageUrl) {
      return NextResponse.json(
        { error: 'URL da imagem é obrigatória' },
        { status: 400 }
      );
    }

    if (typeof imageUrl !== 'string' || !isFotoDePerfilDoUsuario(imageUrl, userId)) {
      return NextResponse.json(
        { error: 'Imagem inválida. Envie a foto pelo formulário do FolioBy.' },
        { status: 400 }
      );
    }

    const atual = await prisma.usuario.findUnique({
      where: { id: userId },
      select: { image: true }
    });

    await prisma.usuario.update({
      where: { id: userId },
      data: { image: imageUrl }
    });

    if (atual?.image && atual.image !== imageUrl) {
      await apagarFotoGravada(userId, atual.image);
    }

    return NextResponse.json({ 
      success: true,
      message: 'Imagem atualizada com sucesso' 
    });

  } catch (error) {
    console.error('Erro ao atualizar imagem:', error);
    return NextResponse.json(
      { error: 'Erro interno ao atualizar imagem' },
      { status: 500 }
    );
  }
}

// DELETE - Remover imagem
export async function DELETE(request: NextRequest) {
  try {
    const authResult = await verifyUser();
    if (authResult instanceof NextResponse) return authResult;
    const { userId, isPremium } = authResult;
    if (!isPremium) {
      return NextResponse.json(
        { error: '404 Not Found' },
        { status: 403 }
      );
    }

    // url e sizeBytes da query são ignorados: apaga só a foto gravada para este usuário.
    const atual = await prisma.usuario.findUnique({
      where: { id: userId },
      select: { image: true }
    });

    if (atual?.image) {
      await apagarFotoGravada(userId, atual.image);
    }

    await prisma.usuario.update({
      where: { id: userId },
      data: { image: null }
    });

    return NextResponse.json({ 
      success: true,
      message: 'Imagem removida com sucesso' 
    });

  } catch (error) {
    console.error('Erro ao remover imagem:', error);
    return NextResponse.json(
      { error: 'Erro interno ao remover imagem' },
      { status: 500 }
    );
  }
}
