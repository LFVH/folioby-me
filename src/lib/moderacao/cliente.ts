// Chamada à API de moderação. Nunca lança: devolve ok ou o motivo da falha, e quem chama decide.
import { TEMPO_LIMITE_MS, TENTATIVAS, URL_API, MODELO } from './config'
import type { Notas } from './decisao'

export type PedacoEntrada = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } }
export type EntradaModeracao = string | PedacoEntrada[]

export type RespostaCliente =
  | { ok: true; notas: Notas; latenciaMs: number }
  | { ok: false; erro: string; latenciaMs: number }

export interface OpcoesCliente {
  chave?: string
  fetchImpl?: typeof fetch
  tempoLimiteMs?: number
  tentativas?: number
  esperaEntreTentativasMs?: number
}

type Tentativa = { ok: true; notas: Notas } | { ok: false; erro: string; repetir: boolean }

function lerNotas(json: unknown): Notas | null {
  const resultado = (json as { results?: Array<{ category_scores?: unknown }> })?.results?.[0]
  const notas = resultado?.category_scores
  if (!notas || typeof notas !== 'object') return null
  const lidas: Notas = {}
  for (const [categoria, nota] of Object.entries(notas as Record<string, unknown>)) {
    if (typeof nota === 'number' && Number.isFinite(nota)) lidas[categoria] = nota
  }
  return Object.keys(lidas).length > 0 ? lidas : null
}

async function tentar(input: EntradaModeracao, chave: string, fetchImpl: typeof fetch, tempoLimiteMs: number): Promise<Tentativa> {
  let resposta: Response
  try {
    resposta = await fetchImpl(URL_API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: MODELO, input }),
      signal: AbortSignal.timeout(tempoLimiteMs),
    })
  } catch (error) {
    const nome = error instanceof Error ? error.name : 'erro'
    return { ok: false, erro: nome === 'TimeoutError' ? 'tempo esgotado' : `falha de rede (${nome})`, repetir: true }
  }

  if (!resposta.ok) {
    // 429 e 5xx são passageiros; o resto (chave errada, entrada recusada) não melhora tentando de novo.
    const repetir = resposta.status === 429 || resposta.status >= 500
    return { ok: false, erro: `HTTP ${resposta.status}`, repetir }
  }

  let json: unknown
  try {
    json = await resposta.json()
  } catch {
    return { ok: false, erro: 'resposta não é JSON', repetir: true }
  }

  const notas = lerNotas(json)
  return notas ? { ok: true, notas } : { ok: false, erro: 'resposta sem notas', repetir: false }
}

export async function classificar(input: EntradaModeracao, opcoes: OpcoesCliente = {}): Promise<RespostaCliente> {
  const inicio = performance.now()
  const latencia = () => Math.round(performance.now() - inicio)
  const chave = opcoes.chave ?? process.env.OPENAI_API_KEY
  if (!chave) return { ok: false, erro: 'OPENAI_API_KEY não configurada', latenciaMs: 0 }

  const fetchImpl = opcoes.fetchImpl ?? fetch
  const tentativas = opcoes.tentativas ?? TENTATIVAS
  const espera = opcoes.esperaEntreTentativasMs ?? 300

  let ultimoErro = 'sem tentativa'
  for (let vez = 1; vez <= tentativas; vez++) {
    const resultado = await tentar(input, chave, fetchImpl, opcoes.tempoLimiteMs ?? TEMPO_LIMITE_MS)
    if (resultado.ok) return { ok: true, notas: resultado.notas, latenciaMs: latencia() }
    ultimoErro = resultado.erro
    if (!resultado.repetir || vez === tentativas) break
    if (espera > 0) await new Promise((resolve) => setTimeout(resolve, espera))
  }
  return { ok: false, erro: ultimoErro, latenciaMs: latencia() }
}
