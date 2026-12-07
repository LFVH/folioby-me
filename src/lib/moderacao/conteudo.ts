// Encaixe da moderação nas rotas de conteúdo (POST e PUT): diz se a rota recusa e qual status gravar.
// desligado: não chama a API e não mexe no status.
// sombra: chama e registra, mas não recusa nem esconde nada.
// ativo: REPROVADO recusa com 422; EM_REVISAO e PENDENTE salvam fora da vitrine.
import { contact_mail } from '@/types'
import {
  juntarTextos,
  lerModo,
  moderarConteudo,
  moderarTexto,
  registrarModeracao,
  type ModoModeracao,
  type ResultadoModeracao,
  type StatusModeracao,
} from './index'

export const MENSAGEM_RECUSA =
  `Este conteúdo não pode ser publicado porque vai contra os termos de uso do FolioBy. ` +
  `Se achar que é um engano, escreva para ${contact_mail} com o nome do conteúdo.`

export const MENSAGEM_EM_ANALISE = 'Conteúdo salvo. Ele está em análise e só aparece na sua página depois da revisão.'

// Mensagem de sucesso da rota: avisa quando o conteúdo salvo ficou fora da vitrine.
export function mensagemDeSalvo(status: StatusModeracao | null | undefined, padrao: string): string {
  return status === 'EM_REVISAO' || status === 'PENDENTE' ? MENSAGEM_EM_ANALISE : padrao
}

export interface ChecagemConteudo {
  modo: ModoModeracao
  resultado: ResultadoModeracao | null
  // true só no modo ativo com REPROVADO: a rota descarta as mídias novas e responde 422.
  recusar: boolean
  // Status a gravar no conteúdo. null = não mexe (modo desligado ou sombra).
  status: StatusModeracao | null
  // Quando a API respondeu. null se não houve resposta (desligado ou PENDENTE).
  moderadoEm: Date | null
}

// Do mais brando ao mais grave. PENDENTE fica acima de EM_REVISAO porque ainda falta checar alguma parte.
const GRAVIDADE: Record<StatusModeracao, number> = { APROVADO: 0, EM_REVISAO: 1, PENDENTE: 2, REPROVADO: 3 }

export function piorStatus(a: StatusModeracao, b: StatusModeracao): StatusModeracao {
  return GRAVIDADE[a] >= GRAVIDADE[b] ? a : b
}

export interface EntradaChecagem {
  name: string
  fonte: string | null | undefined
  // Só as mídias que acabaram de subir. Vazio na edição que não troca o arquivo: aí só o texto é checado.
  urlsNovas: string[]
  // Status gravado hoje (edição). Sem mídia nova, o resultado do texto não pode aliviar o das imagens.
  statusAtual?: StatusModeracao | null
}

export async function checarConteudo(entrada: EntradaChecagem, modo: ModoModeracao = lerModo()): Promise<ChecagemConteudo> {
  if (modo === 'desligado') return { modo, resultado: null, recusar: false, status: null, moderadoEm: null }

  const texto = juntarTextos([entrada.name, entrada.fonte])
  const resultado =
    entrada.urlsNovas.length > 0
      ? await moderarConteudo({ texto, urls: entrada.urlsNovas })
      : await moderarTexto(texto)

  if (modo === 'sombra') return { modo, resultado, recusar: false, status: null, moderadoEm: null }

  const recusar = resultado.status === 'REPROVADO'
  const status =
    entrada.urlsNovas.length === 0 && entrada.statusAtual
      ? piorStatus(entrada.statusAtual, resultado.status)
      : resultado.status
  const moderadoEm = resultado.status === 'PENDENTE' ? null : new Date()
  return { modo, resultado, recusar, status, moderadoEm }
}

// Grava a checagem na tabela Moderacao (nunca lança). Sem checagem (modo desligado), não faz nada.
export async function registrarChecagem(
  checagem: ChecagemConteudo,
  { userId, alvoId, urls }: { userId: string; alvoId: number | null; urls: string[] }
): Promise<void> {
  if (!checagem.resultado || checagem.modo === 'desligado') return
  await registrarModeracao({ alvoTipo: 'conteudo', alvoId, userId, urls, modo: checagem.modo, resultado: checagem.resultado })
}
