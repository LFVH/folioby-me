import { NextRequest, NextResponse } from "next/server";
import prisma from "../../../../../prisma";
import { verifyUser } from "@/utils/verifyUserAuth";
import { validarTextosCategoria } from "@/lib/limits";
import { juntarTextos } from "@/lib/moderacao";
import { RECUSA_TEXTO, checarTextoPerfil, registrarChecagemPerfil } from "@/lib/moderacao/perfil";

const normalizeOptionalText = (value: unknown) => {
  if (typeof value !== "string") return null;

  const normalizedValue = value.trim();

  return normalizedValue.length > 0 ? normalizedValue : null;
};

async function ensureCategoriaAccess(isPremium: boolean) {
  if (!isPremium) {
    return NextResponse.json(
      { success: false, error: "404 Not Found" },
      { status: 403 }
    );
  }

  return null;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await verifyUser();
    if (authResult instanceof NextResponse) return authResult;

    const { userId, isPremium } = authResult;
    const id = parseInt((await params).id, 10);

    if (isNaN(id)) {
      return NextResponse.json({ message: "id invalido" }, { status: 400 });
    }

    const accessError = await ensureCategoriaAccess(isPremium);
    if (accessError) return accessError;

    const body = await request.json();
    const limitesCategoria = validarTextosCategoria(body);
    if (!limitesCategoria.ok) {
      return NextResponse.json(
        { success: false, error: limitesCategoria.error },
        { status: 400 }
      );
    }
    const categoriaExistente = await prisma.categoria.findFirst({
      where: { id, userId },
    });

    if (!categoriaExistente) {
      return NextResponse.json(
        { success: false, error: "Categoria nao encontrada" },
        { status: 404 }
      );
    }

    const nome =
      body?.nome !== undefined
        ? normalizeOptionalText(body.nome)
        : categoriaExistente.nome;
    const name =
      body?.name !== undefined
        ? normalizeOptionalText(body.name)
        : categoriaExistente.name;
    const descricao =
      body?.descricao !== undefined
        ? normalizeOptionalText(body.descricao)
        : categoriaExistente.descricao;

    if (!nome && !name) {
      return NextResponse.json(
        {
          success: false,
          error: "A categoria precisa ter nome em portugues ou em ingles.",
        },
        { status: 400 }
      );
    }

    // Só checa quando algum texto mudou: trocar nada não gasta chamada à API.
    const mudouTexto =
      nome !== categoriaExistente.nome ||
      name !== categoriaExistente.name ||
      descricao !== categoriaExistente.descricao;
    if (mudouTexto) {
      const checagem = await checarTextoPerfil(juntarTextos([nome, name, descricao]));
      await registrarChecagemPerfil(checagem, { alvoTipo: "categoria", userId, alvoId: id });
      if (checagem.recusar) {
        return NextResponse.json(
          { success: false, error: RECUSA_TEXTO },
          { status: 422 }
        );
      }
    }

    await prisma.categoria.update({
      where: { id },
      data: {
        nome,
        name,
        descricao,
      },
    });

    const categoria = await prisma.categoria.findFirst({
      where: { id, userId },
      select: {
        id: true,
        nome: true,
        name: true,
        descricao: true,
        isTrend: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            conteudos: true,
          },
        },
      },
    });

    return NextResponse.json({
      success: true,
      data: categoria,
      message: "Categoria atualizada com sucesso",
    });
  } catch (error: any) {
    console.error("Erro ao atualizar categoria:", error);

    if (error.code === "P2002") {
      return NextResponse.json(
        { success: false, error: "Ja existe uma categoria com este nome" },
        { status: 400 }
      );
    }

    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await verifyUser();
    if (authResult instanceof NextResponse) return authResult;

    const { userId, isPremium } = authResult;
    const id = parseInt((await params).id, 10);

    if (isNaN(id)) {
      return NextResponse.json({ message: "id invalido" }, { status: 400 });
    }

    const accessError = await ensureCategoriaAccess(isPremium);
    if (accessError) return accessError;

    const categoria = await prisma.categoria.findFirst({
      where: { id, userId },
      include: {
        _count: {
          select: {
            conteudos: true,
          },
        },
      },
    });

    if (!categoria) {
      return NextResponse.json(
        { success: false, error: "Categoria nao encontrada" },
        { status: 404 }
      );
    }

    if (categoria._count.conteudos > 0) {
      return NextResponse.json(
        {
          success: false,
          error: "Nao e possivel excluir categoria com conteudos associados",
        },
        { status: 400 }
      );
    }

    await prisma.categoria.deleteMany({
      where: { id, userId },
    });

    return NextResponse.json({
      success: true,
      message: "Categoria excluida com sucesso",
    });
  } catch (error) {
    console.error("Erro ao excluir categoria:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await verifyUser();
    if (authResult instanceof NextResponse) return authResult;

    const { userId, isPremium } = authResult;
    const id = parseInt((await params).id, 10);

    if (isNaN(id)) {
      return NextResponse.json({ message: "id invalido" }, { status: 400 });
    }

    const accessError = await ensureCategoriaAccess(isPremium);
    if (accessError) return accessError;

    const categoria = await prisma.categoria.findFirst({
      where: { id, userId },
      select: {
        id: true,
        nome: true,
        name: true,
        descricao: true,
        isTrend: true,
        createdAt: true,
        updatedAt: true,
        _count: {
          select: {
            conteudos: true,
          },
        },
      },
    });

    if (!categoria) {
      return NextResponse.json(
        { success: false, error: "Categoria nao encontrada" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      data: categoria,
    });
  } catch (error) {
    console.error("Erro ao buscar categoria:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await verifyUser();
    if (authResult instanceof NextResponse) return authResult;

    const { userId, isPremium } = authResult;
    const id = parseInt((await params).id, 10);

    if (isNaN(id)) {
      return NextResponse.json({ message: "id invalido" }, { status: 400 });
    }

    const accessError = await ensureCategoriaAccess(isPremium);
    if (accessError) return accessError;

    const categoriaExistente = await prisma.categoria.findFirst({
      where: { id, userId },
    });

    if (!categoriaExistente) {
      return NextResponse.json(
        { success: false, error: "Categoria nao encontrada" },
        { status: 404 }
      );
    }

    const body = await request.json();
    const { toggle } = body;

    if (!toggle) {
      return NextResponse.json(
        { success: false, error: "O que fazer?" },
        { status: 404 }
      );
    }

    let categoria = null;

    if (toggle === "istrend") {
      await prisma.categoria.updateMany({
        where: { id, userId },
        data: {
          isTrend: !categoriaExistente.isTrend,
        },
      });

      categoria = await prisma.categoria.findFirst({
        where: { id, userId },
        select: {
          id: true,
          isTrend: true,
        },
      });
    }

    return NextResponse.json({
      success: true,
      data: categoria,
      message: "Atualizada com sucesso",
    });
  } catch (error: any) {
    console.error("Erro ao atualizar categoria:", error);
    return NextResponse.json(
      { success: false, error: "Erro interno do servidor" },
      { status: 500 }
    );
  }
}
