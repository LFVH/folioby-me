import { LIMITES, textoOpcional, urlOpcional } from './limits'
import { isBlobUrl } from './media'
import { DOMINIOS_PERMITIDOS, urlDeDominioPermitido } from './profile-links'
import { validarSemLink } from './sem-links'

export interface ConteudoInput {
  name: string | null
  fonte: string | null
  link: string | null
  linkext: string | null
  mediaUrls: string[]
}

// Valida os campos de texto e de mídia do conteúdo (criação e edição).
// O tamanho em bytes nunca vem daqui: é medido no Blob pela rota.
export function validarConteudo(body: Record<string, unknown>): { ok: true; value: ConteudoInput } | { ok: false; error: string } {
  const name = textoOpcional(body.name, LIMITES.conteudoNome, 'O nome')
  if (!name.ok) return name

  const fonte = textoOpcional(body.fonte, LIMITES.conteudoFonte, 'A fonte')
  if (!fonte.ok) return fonte

  for (const [valor, campo] of [[name.value, 'O nome'], [fonte.value, 'A fonte']] as const) {
    const semLink = validarSemLink(valor, campo)
    if (!semLink.ok) return semLink
  }

  const linkextInformado = urlOpcional(body.linkext, 'O link externo')
  if (!linkextInformado.ok) return linkextInformado
  // Link externo só para redes e sites de portfólio aceitos (a mesma lista dos links do perfil).
  const linkext = { ok: true as const, value: linkextInformado.value && urlDeDominioPermitido(linkextInformado.value, DOMINIOS_PERMITIDOS) }
  if (linkextInformado.value && !linkext.value) {
    return { ok: false, error: 'O link externo precisa ser de uma rede ou site de portfólio aceito (YouTube, Vimeo, Instagram, TikTok, Behance...).' }
  }

  const link = urlOpcional(body.link, 'O link do arquivo')
  if (!link.ok) return link
  // O arquivo do conteúdo só pode morar no nosso Blob: link de outro site escapa da moderação e da cota.
  if (link.value && !isBlobUrl(link.value)) {
    return { ok: false, error: 'Arquivo inválido. Envie o arquivo pelo formulário do FolioBy.' }
  }

  const mediaUrls = Array.isArray(body.mediaUrls)
    ? body.mediaUrls.filter((item): item is string => typeof item === 'string').map((item) => item.trim()).filter(Boolean)
    : []

  if (mediaUrls.length > LIMITES.midiasPorConteudo) {
    return { ok: false, error: `Envie no máximo ${LIMITES.midiasPorConteudo} imagens por conteúdo.` }
  }

  if (mediaUrls.some((url) => !isBlobUrl(url))) {
    return { ok: false, error: 'Arquivo inválido. Envie o arquivo pelo formulário do FolioBy.' }
  }

  return { ok: true, value: { name: name.value, fonte: fonte.value, link: link.value, linkext: linkext.value, mediaUrls } }
}
