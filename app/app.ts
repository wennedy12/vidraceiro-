import type { PanelAction, PanelLoad, SqlDatabase } from '@hark/sdk'

const STATUSES = ['aberto', 'aprovado', 'recusado']

function now(): string {
  return new Date().toISOString()
}

function guard(hark: any) {
  const actor = hark.run.actor()
  if (actor.kind === 'anonymous') {
    hark.run.refuse('Entre no Hark para salvar os dados.')
    return null
  }
  return actor
}

function cleanId(v: unknown): string {
  const s = String(v ?? '').trim()
  return /^[a-z0-9-]{1,64}$/.test(s) ? s : ''
}

export const load: PanelLoad = async (db: SqlDatabase, hark: any) => {
  const actor = hark.run.actor()
  const p = await db.get('SELECT body FROM prices WHERE id = 1')
  let prices = null
  if (p && p.body) {
    try { prices = JSON.parse(String(p.body)) } catch { prices = null }
  }
  const rows = await db.query('SELECT id, body, status FROM quotes ORDER BY updated_at DESC')
  const quotes: any[] = []
  for (const r of rows as any[]) {
    try {
      const q = JSON.parse(String(r.body))
      q.id = r.id
      q.status = r.status
      quotes.push(q)
    } catch { /* skip broken row */ }
  }
  let draft = null
  if (actor.kind !== 'anonymous' && actor.id) {
    const d = await db.get('SELECT body FROM drafts WHERE actor_id = ?', String(actor.id))
    if (d && d.body) {
      try { draft = JSON.parse(String(d.body)) } catch { draft = null }
    }
    // The sample quote is never kept as a draft.
    if (draft && (typeof draft !== 'object' || draft.exemplo)) draft = null
  }
  return { prices, quotes, draft, anonymous: actor.kind === 'anonymous', owner: actor.kind === 'owner' }
}

const save_draft: PanelAction = async (db: SqlDatabase, input: any, hark: any) => {
  const actor = guard(hark)
  if (!actor || !actor.id) return
  const draft = input && input.draft
  if (!draft || typeof draft !== 'object' || draft.exemplo) {
    await db.run('DELETE FROM drafts WHERE actor_id = ?', String(actor.id))
    return
  }
  const body = JSON.stringify(draft)
  if (body.length > 200000) return hark.run.refuse('Rascunho grande demais.')
  await db.run(
    'INSERT INTO drafts (actor_id, body, updated_at) VALUES (?, ?, ?) ON CONFLICT(actor_id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at',
    String(actor.id), body, now()
  )
}

const save_prices: PanelAction = async (db: SqlDatabase, input: any, hark: any) => {
  if (!guard(hark)) return
  const prices = input && input.prices
  if (!prices || typeof prices !== 'object') return hark.run.refuse('Tabela de preços inválida.')
  const body = JSON.stringify(prices)
  if (body.length > 200000) return hark.run.refuse('Tabela de preços grande demais.')
  await db.run(
    'INSERT INTO prices (id, body, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at',
    body, now()
  )
}

const reset_prices: PanelAction = async (db: SqlDatabase, _input: any, hark: any) => {
  if (!guard(hark)) return
  await db.run('DELETE FROM prices WHERE id = 1')
}

const save_quote: PanelAction = async (db: SqlDatabase, input: any, hark: any) => {
  const actor = guard(hark)
  if (!actor) return
  const id = cleanId(input && input.id)
  if (!id) return hark.run.refuse('Orçamento sem identificação.')
  const quote = input.quote
  if (!quote || typeof quote !== 'object') return hark.run.refuse('Orçamento inválido.')
  const status = STATUSES.includes(quote.status) ? quote.status : 'aberto'
  delete quote.id
  const body = JSON.stringify(quote)
  if (body.length > 200000) return hark.run.refuse('Orçamento grande demais.')
  await db.run(
    'INSERT INTO quotes (id, body, status, updated_at, updated_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET body = excluded.body, status = excluded.status, updated_at = excluded.updated_at, updated_by = excluded.updated_by',
    id, body, status, now(), actor.name || ''
  )
}

const set_status: PanelAction = async (db: SqlDatabase, input: any, hark: any) => {
  if (!guard(hark)) return
  const id = cleanId(input && input.id)
  const status = String(input && input.status)
  if (!id || !STATUSES.includes(status)) return hark.run.refuse('Status inválido.')
  await db.run('UPDATE quotes SET status = ? WHERE id = ?', status, id)
}

const delete_quote: PanelAction = async (db: SqlDatabase, input: any, hark: any) => {
  if (!guard(hark)) return
  const id = cleanId(input && input.id)
  if (!id) return hark.run.refuse('Orçamento sem identificação.')
  await db.run('DELETE FROM quotes WHERE id = ?', id)
}

export const actions = { save_prices, reset_prices, save_quote, set_status, delete_quote, save_draft }
