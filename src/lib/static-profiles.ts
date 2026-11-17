// Slugs cuja vitrine é substituída por uma página estática em public/ (rewrite em next.config.mjs).
export const STATIC_PROFILE_PAGES = ['/luizfvieirah', '/luizfvieirah/en']

export const hasStaticShowcase = (slug: string) => STATIC_PROFILE_PAGES.includes(`/${slug}`)

// Páginas estáticas em public/ que não são vitrines de perfil e precisam ser acessíveis sem login
// (rewrite em next.config.mjs). Ex.: política de privacidade do app de WhatsApp "Assistente IA", lida pela Meta.
export const STATIC_PUBLIC_PAGES = ['/assistente-ia/privacidade']
