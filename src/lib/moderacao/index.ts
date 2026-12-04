// Moderação de conteúdo: junta texto e imagens, chama a API, decide e registra.
// As rotas chamam moderarConteudo / moderarFotoPerfil / moderarTexto e depois registrarModeracao.
import prisma from '@/prisma'
import { CHAMADAS_EM_PARALELO, MODELO, PROVEDOR, lerLimiares, type Limiares, type ModoModeracao } from './config'
import { classificar, type EntradaModeracao, type OpcoesCliente } from './cliente'
import { decidir, juntarNotas, type Notas, type StatusModeracao } from './decisao'
import { baixarImagem, prepararImagem, type MotivoSemChecagem } from './imagem'

export { lerModo, lerLimiares } from './config'
export type { ModoModeracao, Limiares } from './config'
export type { StatusModeracao, Notas } from './decisao'
export { juntarTextos, textoDoTiptap } from './texto'

export interface ResultadoModeracao {
  status: StatusModeracao
  notas: Notas
  categoria: string | null
  nota: number
  latenciaMs: number
  erro: string | null
  provedor: string
  modelo: string
}

export interface OpcoesModeracao extends OpcoesCliente {
  limiares?: Limiares
}

async function emParalelo<T, R>(itens: T[], limite: number, tarefa: (item: T) => Promise<R>): Promise<R[]> {
  const resultados = new Array<R>(itens.length)
  let proximo = 0
  async function trabalhador() {
    while (proximo < itens.length) {
      const indice = proximo++
      resultados[indice] = await tarefa(itens[indice])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limite, itens.length) }, trabalhador))
  return resultados
}

// Ordem de precedência:
// 1. Nota que já reprova: REPROVADO, mesmo que outra parte tenha falhado (já se sabe o bastante para recusar).
// 2. Alguma chamada à API falhou: PENDENTE (não publica sem checar; nova checagem depois).
// 3. Arquivo que não é imagem (o upload só aceita imagem; os bytes dizem outra coisa): REPROVADO.
// 4. Alguma imagem não pôde ser checada (grande demais, formato quebrado): no mínimo EM_REVISAO.
// 5. Senão, a decisão pelas notas.
async function moderarEntradas(
  entradas: EntradaModeracao[],
  semChecagem: MotivoSemChecagem[],
  opcoes: OpcoesModeracao
): Promise<ResultadoModeracao> {
  const limiares = opcoes.limiares ?? lerLimiares()
  const inicio = performance.now()
  const respostas = await emParalelo(entradas, CHAMADAS_EM_PARALELO, (entrada) => classificar(entrada, opcoes))
  const latenciaMs = Math.round(performance.now() - inicio)

  const notas = juntarNotas(respostas.flatMap((resposta) => (resposta.ok ? [resposta.notas] : [])))
  const decisao = decidir(notas, limiares)
  const falhas = respostas.flatMap((resposta) => (resposta.ok ? [] : [resposta.erro]))

  const erros = [...new Set([...falhas, ...semChecagem.map((motivo) => `imagem: ${motivo}`)])]
  let status = decisao.status
  if (semChecagem.includes('nao_e_imagem')) status = 'REPROVADO'
  if (status !== 'REPROVADO') {
    if (falhas.length > 0) status = 'PENDENTE'
    else if (semChecagem.length > 0) status = 'EM_REVISAO'
  }

  return {
    status,
    notas,
    categoria: decisao.categoria,
    nota: decisao.nota,
    latenciaMs,
    erro: erros.length > 0 ? erros.join('; ') : null,
    provedor: PROVEDOR,
    modelo: MODELO,
  }
}

async function moderarBytes(imagens: Uint8Array[], texto: string, opcoes: OpcoesModeracao, semChecagem: MotivoSemChecagem[] = []) {
  const entradas: EntradaModeracao[] = texto ? [texto] : []
  const motivos = [...semChecagem]
  for (const bytes of imagens) {
    const preparada = await prepararImagem(bytes)
    if (!preparada.ok) {
      motivos.push(preparada.motivo)
      continue
    }
    for (const url of preparada.quadros) entradas.push([{ type: 'image_url', image_url: { url } }])
  }
  return moderarEntradas(entradas, motivos, opcoes)
}

export async function moderarTexto(texto: string, opcoes: OpcoesModeracao = {}): Promise<ResultadoModeracao> {
  return moderarBytes([], texto.trim(), opcoes)
}

// Foto de perfil: o servidor já tem os bytes antes de enviar ao Blob.
export async function moderarFotoPerfil(bytes: Uint8Array, opcoes: OpcoesModeracao = {}): Promise<ResultadoModeracao> {
  return moderarBytes([bytes], '', opcoes)
}

// Conteúdo: as imagens já estão no Blob; baixa cada uma (com limite de tamanho) e checa junto com os textos.
export async function moderarConteudo(
  { texto, urls }: { texto: string; urls: string[] },
  opcoes: OpcoesModeracao = {}
): Promise<ResultadoModeracao> {
  const baixadas = await emParalelo(urls, CHAMADAS_EM_PARALELO, (url) => baixarImagem(url, opcoes.fetchImpl))
  const bytes = baixadas.flatMap((imagem) => (imagem.ok ? [imagem.bytes] : []))
  const semChecagem = baixadas.flatMap((imagem) => (imagem.ok ? [] : [imagem.motivo]))
  return moderarBytes(bytes, texto.trim(), opcoes, semChecagem)
}

export interface RegistroModeracao {
  alvoTipo: 'conteudo' | 'foto_perfil' | 'bio' | 'categoria' | 'link' | 'nome' | 'slug'
  alvoId?: string | number | null
  userId: string
  urls?: string[]
  modo: Exclude<ModoModeracao, 'desligado'>
  resultado: ResultadoModeracao
}

// Grava a checagem na tabela Moderacao. Nunca lança: perder o registro não pode derrubar a publicação.
export async function registrarModeracao(registro: RegistroModeracao): Promise<number | null> {
  try {
    const criado = await prisma.moderacao.create({
      data: {
        alvoTipo: registro.alvoTipo,
        alvoId: registro.alvoId == null ? null : String(registro.alvoId),
        userId: registro.userId,
        urls: registro.urls ?? [],
        provedor: registro.resultado.provedor,
        modelo: registro.resultado.modelo,
        notas: registro.resultado.notas,
        decisaoAuto: registro.resultado.status,
        modo: registro.modo,
        latenciaMs: registro.resultado.latenciaMs,
        erro: registro.resultado.erro,
      },
      select: { id: true },
    })
    return criado.id
  } catch (error) {
    console.error('Registro de moderação não gravado:', error instanceof Error ? error.message : error)
    return null
  }
}
