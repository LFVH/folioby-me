-- Moderacao de conteudo: status por conteudo e registro de cada checagem.
-- ADD COLUMN com DEFAULT constante nao reescreve a tabela (Postgres 11+): o acervo atual fica APROVADO e segue no ar.

-- CreateEnum
CREATE TYPE "ModeracaoStatus" AS ENUM ('PENDENTE', 'APROVADO', 'EM_REVISAO', 'REPROVADO');

-- AlterTable
ALTER TABLE "Conteudo" ADD COLUMN     "moderacaoStatus" "ModeracaoStatus" NOT NULL DEFAULT 'APROVADO',
ADD COLUMN     "moderadoEm" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Moderacao" (
    "id" SERIAL NOT NULL,
    "alvoTipo" TEXT NOT NULL,
    "alvoId" TEXT,
    "userId" TEXT NOT NULL,
    "urls" TEXT[],
    "provedor" TEXT NOT NULL,
    "modelo" TEXT NOT NULL,
    "notas" JSONB NOT NULL,
    "decisaoAuto" "ModeracaoStatus" NOT NULL,
    "decisaoFinal" "ModeracaoStatus",
    "revisadoPor" TEXT,
    "revisadoEm" TIMESTAMP(3),
    "motivo" TEXT,
    "modo" TEXT NOT NULL,
    "latenciaMs" INTEGER,
    "erro" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Moderacao_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Moderacao_decisaoFinal_createdAt_idx" ON "Moderacao"("decisaoFinal", "createdAt");

-- CreateIndex
CREATE INDEX "Moderacao_userId_createdAt_idx" ON "Moderacao"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "Conteudo_userId_moderacaoStatus_idx" ON "Conteudo"("userId", "moderacaoStatus");

