export const PROFILE_LINK_OPTIONS = [
  'Outros',
  'Instagram',
  'TikTok',
  'YouTube',
  'X',
  'Facebook',
  'LinkedIn',
  'WhatsApp',
  'Telegram',
  'Discord',
  'Twitch',
  'GitHub',
  'Email',
] as const;

export const PROFILE_LINK_TYPE = {
  OTHER: 0,
  INSTAGRAM: 1,
  TIKTOK: 2,
  YOUTUBE: 3,
  X: 4,
  FACEBOOK: 5,
  LINKEDIN: 6,
  WHATSAPP: 7,
  TELEGRAM: 8,
  DISCORD: 9,
  TWITCH: 10,
  GITHUB: 11,
  EMAIL: 12,
} as const;

const HTTP_PROTOCOL_PATTERN = /^https?:\/\//i;
const MAILTO_PATTERN = /^mailto:/i;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeExternalUrl(value: string) {
  const trimmedValue = value.trim();

  if (!trimmedValue) {
    return '';
  }

  return HTTP_PROTOCOL_PATTERN.test(trimmedValue)
    ? trimmedValue
    : `https://${trimmedValue}`;
}

export function extractFonteFromUrl(value: string) {
  const normalizedUrl = normalizeExternalUrl(value);

  if (!normalizedUrl) {
    return '';
  }

  try {
    const hostname = new URL(normalizedUrl).hostname;
    const domain = hostname.replace(/^www\./i, '').split('.')[0];

    if (!domain) {
      return '';
    }

    return domain.charAt(0).toUpperCase() + domain.slice(1).toLowerCase();
  } catch {
    return '';
  }
}

function normalizeEmailLink(value: string) {
  const emailValue = value.trim().replace(MAILTO_PATTERN, '').trim();

  if (!emailValue || !EMAIL_PATTERN.test(emailValue)) {
    return {
      ok: false as const,
      error: 'Informe um e-mail valido.',
    };
  }

  return {
    ok: true as const,
    value: `mailto:${emailValue}`,
  };
}

// Sites aceitos no tipo "Outros" e no link externo do conteúdo: portfólio e vídeo, sem encurtador.
export const SITES_DE_PORTFOLIO = [
  'behance.net',
  'artstation.com',
  'dribbble.com',
  'pinterest.com',
  'vimeo.com',
  'flickr.com',
  'deviantart.com',
] as const;

// Domínios aceitos por tipo de link. Subdomínio vale (br.pinterest.com, vm.tiktok.com); sósia não (instagram.com.golpe.io).
export const DOMINIOS_POR_TIPO: Record<number, readonly string[]> = {
  [PROFILE_LINK_TYPE.OTHER]: SITES_DE_PORTFOLIO,
  [PROFILE_LINK_TYPE.INSTAGRAM]: ['instagram.com'],
  [PROFILE_LINK_TYPE.TIKTOK]: ['tiktok.com'],
  [PROFILE_LINK_TYPE.YOUTUBE]: ['youtube.com', 'youtu.be'],
  [PROFILE_LINK_TYPE.X]: ['x.com', 'twitter.com'],
  [PROFILE_LINK_TYPE.FACEBOOK]: ['facebook.com'],
  [PROFILE_LINK_TYPE.LINKEDIN]: ['linkedin.com'],
  [PROFILE_LINK_TYPE.WHATSAPP]: ['wa.me', 'whatsapp.com'],
  [PROFILE_LINK_TYPE.TELEGRAM]: ['t.me', 'telegram.me'],
  [PROFILE_LINK_TYPE.DISCORD]: ['discord.gg', 'discord.com'],
  [PROFILE_LINK_TYPE.TWITCH]: ['twitch.tv'],
  [PROFILE_LINK_TYPE.GITHUB]: ['github.com'],
};

// Todos os domínios aceitos: vale para o link externo do conteúdo.
export const DOMINIOS_PERMITIDOS: readonly string[] = [...new Set(Object.values(DOMINIOS_POR_TIPO).flat())];

// Redirecionadores dentro de sites permitidos (l.facebook.com, youtube.com/redirect...) levariam para qualquer lugar.
const CAMINHOS_DE_REDIRECIONAMENTO = /^\/(redirect|redir|l\.php|out|away|link)(\/|$)/i;

function nomeDoSite(dominio: string) {
  const nome = dominio.split('.')[0];
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

// Confere se a URL é https/http de um dos domínios aceitos, sem usuário/senha embutidos e sem redirecionador.
export function urlDeDominioPermitido(value: string, dominios: readonly string[]): string | null {
  const normalizedUrl = normalizeExternalUrl(value);
  if (!normalizedUrl) return null;

  try {
    const url = new URL(normalizedUrl);
    if (!/^https?:$/i.test(url.protocol) || url.username || url.password || url.port) return null;

    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const permitido = dominios.some((dominio) => host === dominio || host.endsWith(`.${dominio}`));
    if (!permitido) return null;
    if (/^l[m]?\./.test(host) || CAMINHOS_DE_REDIRECIONAMENTO.test(url.pathname)) return null;

    url.protocol = 'https:';
    return url.toString();
  } catch {
    return null;
  }
}

function mensagemDeDominio(linkType: number) {
  if (linkType === PROFILE_LINK_TYPE.OTHER) {
    const sites = SITES_DE_PORTFOLIO.map(nomeDoSite);
    return `Em "Outros" só aceitamos ${sites.slice(0, -1).join(', ')} e ${sites[sites.length - 1]}.`;
  }
  const rede = PROFILE_LINK_OPTIONS[linkType] ?? 'essa rede';
  const dominios = DOMINIOS_POR_TIPO[linkType] ?? [];
  return `Para ${rede}, use um link do ${dominios.join(' ou ')}.`;
}

function normalizeHttpLink(value: string, linkType: number) {
  if (!normalizeExternalUrl(value)) {
    return {
      ok: false as const,
      error: 'Informe um link valido.',
    };
  }

  const permitido = urlDeDominioPermitido(value, DOMINIOS_POR_TIPO[linkType] ?? []);
  if (!permitido) {
    return {
      ok: false as const,
      error: mensagemDeDominio(linkType),
    };
  }

  return {
    ok: true as const,
    value: permitido,
  };
}

// Link salvo antes da regra de domínios: só aparece no perfil público se ainda passar nela.
export function linkDePerfilPermitido(link: unknown, linkType: unknown) {
  if (typeof link !== 'string' || typeof linkType !== 'number') return false;
  if (linkType === PROFILE_LINK_TYPE.EMAIL) return normalizeEmailLink(link).ok;
  return urlDeDominioPermitido(link, DOMINIOS_POR_TIPO[linkType] ?? []) !== null;
}

export function normalizeProfileLink(value: string, linkType: number) {
  if (linkType === PROFILE_LINK_TYPE.EMAIL) {
    return normalizeEmailLink(value);
  }

  return normalizeHttpLink(value, linkType);
}
