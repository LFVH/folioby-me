// Regra "texto não tem link": nome, apresentação, categorias, nome e fonte do conteúdo, título de link.
// Link só existe na parte de links do perfil e no link externo do conteúdo, com lista de domínios.
// E-mail e telefone escritos no texto continuam permitidos.

// Terminações mais usadas. Lista fechada para não confundir "fim.Ponto" com site; ".com.br" cai em "com".
const TLDS = [
  'com', 'net', 'org', 'br', 'io', 'me', 'tv', 'gg', 'app', 'dev', 'co', 'info', 'xyz', 'link', 'site', 'online',
  'store', 'shop', 'ly', 'to', 'be', 'us', 'uk', 'de', 'fr', 'es', 'pt', 'ai', 'ink', 'art', 'studio', 'page', 'blog',
  'club', 'live', 'pro', 'biz', 'top', 'vip', 'cc', 'ws', 'onion', 'gl', 'gd', 'is', 'social', 'bio', 'lat', 'click',
]

// Cada padrão só começa no início de uma palavra (lookbehind). Sem isso, uma palavra enorme sem ponto
// faz a regex recomeçar em cada letra e ler até o fim: custo quadrático, que travava o servidor (ReDoS).
const PADRAO_LINK = new RegExp(
  [
    String.raw`(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/`, // http://, https://, ftp://
    String.raw`\bwww\.`,
    // site.com, sub.site.com.br, site[.]com, site(.)com
    String.raw`(?<![\p{L}\p{N}_.-])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*(?:\.|\[\.\]|\(\.\))(?:${TLDS.join('|')})(?![\p{L}\p{N}_])`,
    String.raw`\bponto\s+com\b`,
  ].join('|'),
  'iu'
)

const PADRAO_EMAIL = /(?<![^\s@])[^\s@]+@[^\s@]+\.[^\s@]+/gu

export function contemLink(texto: string): boolean {
  // Reticências viram espaço: "veja...site.com" continua sendo achado mesmo com o lookbehind.
  return PADRAO_LINK.test(texto.replace(PADRAO_EMAIL, ' ').replace(/\.{2,}/g, ' '))
}

export const MENSAGEM_SEM_LINK = 'não pode ter links. Use a parte de links do perfil.'

// Para validações que recebem qualquer valor do corpo da requisição.
export function validarSemLink(valor: unknown, campo: string): { ok: true } | { ok: false; error: string } {
  if (typeof valor === 'string' && contemLink(valor)) return { ok: false, error: `${campo} ${MENSAGEM_SEM_LINK}` }
  return { ok: true }
}

type NoTiptap = { type?: unknown; text?: unknown; marks?: unknown; content?: unknown; [chave: string]: unknown }

function ehMarcaDeLink(marca: unknown) {
  return !!marca && typeof marca === 'object' && (marca as { type?: unknown }).type === 'link'
}

// Apresentação em TipTap: tem link se algum trecho tem a marca de link ou se o texto parece link.
export function docTemLink(doc: unknown): boolean {
  if (!doc || typeof doc !== 'object') return false
  const { text, marks, content } = doc as NoTiptap
  if (Array.isArray(marks) && marks.some(ehMarcaDeLink)) return true
  if (typeof text === 'string' && contemLink(text)) return true
  return Array.isArray(content) && content.some(docTemLink)
}

// Tira a marca de link (o texto continua). Usado ao exibir apresentações salvas antes da regra.
export function removerLinksDoDoc<T>(doc: T): T {
  if (Array.isArray(doc)) return doc.map((item) => removerLinksDoDoc(item)) as T
  if (!doc || typeof doc !== 'object') return doc
  const copia: NoTiptap = { ...(doc as NoTiptap) }
  if (Array.isArray(copia.marks)) {
    const marcas = copia.marks.filter((marca) => !ehMarcaDeLink(marca))
    if (marcas.length > 0) copia.marks = marcas
    else delete copia.marks
  }
  if (Array.isArray(copia.content)) copia.content = copia.content.map((filho) => removerLinksDoDoc(filho))
  return copia as T
}
