// Encaixe da moderação no perfil: foto, bio, links, categorias, nome (cadastro) e slug.
// Aqui não há status gravado no registro, como no conteúdo: o texto ou a foto passa ou é recusado.
// desligado: não chama a API.
// sombra: chama e registra, mas nunca recusa.
// ativo: REPROVADO recusa com 422. EM_REVISAO e PENDENTE passam e ficam na tabela Moderacao,
// que é a fila de revisão (decisaoFinal vazia).
import { contact_mail } from '@/types'
import {
  lerModo,
  moderarFotoPerfil,
  moderarTexto,
  registrarModeracao,
  type ModoModeracao,
  type RegistroModeracao,
  type ResultadoModeracao,
} from './index'

export type AlvoPerfil = Exclude<RegistroModeracao['alvoTipo'], 'conteudo'>

function recusa(oQue: string) {
  return (
    `${oQue} vai contra os termos de uso do FolioBy. ` +
    `Se achar que é um engano, escreva para ${contact_mail}.`
  )
}

export const RECUSA_FOTO = recusa('Esta foto não pode ser usada porque')
export const RECUSA_TEXTO = recusa('Este texto não pode ser publicado porque')
export const RECUSA_NOME = recusa('Este nome não pode ser usado porque')
export const RECUSA_SLUG = recusa('Este endereço não pode ser usado porque')

export interface ChecagemPerfil {
  modo: ModoModeracao
  resultado: ResultadoModeracao | null
  // true só no modo ativo com REPROVADO.
  recusar: boolean
}

function concluir(modo: ModoModeracao, resultado: ResultadoModeracao): ChecagemPerfil {
  return { modo, resultado, recusar: modo === 'ativo' && resultado.status === 'REPROVADO' }
}

// Texto vazio não gasta chamada: não há o que checar.
export async function checarTextoPerfil(texto: string, modo: ModoModeracao = lerModo()): Promise<ChecagemPerfil> {
  if (modo === 'desligado' || !texto.trim()) return { modo, resultado: null, recusar: false }
  return concluir(modo, await moderarTexto(texto))
}

// Foto de perfil: checada com os bytes do upload, antes de ir para o Blob.
export async function checarFotoPerfil(bytes: Uint8Array, modo: ModoModeracao = lerModo()): Promise<ChecagemPerfil> {
  if (modo === 'desligado') return { modo, resultado: null, recusar: false }
  return concluir(modo, await moderarFotoPerfil(bytes))
}

// O slug é lido como texto: "manda-nudes" vira "manda nudes".
export function textoDoSlug(slug: string): string {
  return slug.replace(/-+/g, ' ').trim()
}

// Grava a checagem na tabela Moderacao (nunca lança). Sem checagem, não faz nada.
export async function registrarChecagemPerfil(
  checagem: ChecagemPerfil,
  { alvoTipo, userId, alvoId = null, urls = [] }: { alvoTipo: AlvoPerfil; userId: string; alvoId?: string | number | null; urls?: string[] }
): Promise<void> {
  if (!checagem.resultado || checagem.modo === 'desligado') return
  await registrarModeracao({ alvoTipo, alvoId, userId, urls, modo: checagem.modo, resultado: checagem.resultado })
}
