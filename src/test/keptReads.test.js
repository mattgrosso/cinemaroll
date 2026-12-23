import { describe, it, expect, vi } from 'vitest'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const { createKeptReads, readIfChanged } = require('../../aws-lambda/keptReads.js')

// The sweeps' "only if changed" reads (2026-12-23): with nobody awake the two
// quarter-hour Lambdas were re-downloading about 290 MB a day.
const memoryStore = (initial = []) => {
  let saved = initial
  return { load: vi.fn(async () => saved), save: vi.fn(async (entries) => { saved = JSON.parse(JSON.stringify(entries)) }), peek: () => saved }
}
const answer = (status, body, etag) => ({ status, ok: status >= 200 && status < 300, text: async () => JSON.stringify(body), headers: { get: (h) => (h === 'etag' ? etag : null) } })

describe('reads kept between runs', () => {
  it('downloads once, then a run that finds the node unchanged gets it from the kept copy', async () => {
    const store = memoryStore()
    const first = createKeptReads({ name: 't', store })
    const asked = []
    const db = (reply) => async (headers) => { asked.push(headers); return reply }
    expect(await readIfChanged(first, 'a/movieLog', db(answer(200, { x: 1 }, 'tag1')), () => new Error('no'))).toEqual({ x: 1 })
    expect(asked[0]['If-None-Match']).toBeUndefined()
    expect(asked[0]['X-Firebase-ETag']).toBe('true')
    expect(await first.save()).toBe(true)

    // A fresh copy of the function (a cold start): it loads what the last run kept.
    const second = createKeptReads({ name: 't', store })
    const got = await readIfChanged(second, 'a/movieLog', db(answer(304, null, null)), () => new Error('no'))
    expect(got).toEqual({ x: 1 })
    expect(asked[1]['If-None-Match']).toBe('tag1')
    expect(await second.save()).toBe(false) // nothing new learned, nothing written
    expect(store.save).toHaveBeenCalledTimes(1)
  })

  it('a node that moved is downloaded and its new tag kept; each caller gets its own copy', async () => {
    const store = memoryStore([['p', { etag: 'old', text: '{"n":1}' }]])
    const kept = createKeptReads({ name: 't', store })
    const fresh = await readIfChanged(kept, 'p', async () => answer(200, { n: 2 }, 'new'), () => new Error('no'))
    expect(fresh).toEqual({ n: 2 })
    fresh.n = 99
    const again = await readIfChanged(kept, 'p', async () => answer(304, null, null), () => new Error('no'))
    expect(again).toEqual({ n: 2 })
    await kept.save()
    expect(store.peek()).toEqual([['p', { etag: 'new', text: '{"n":2}' }]])
  })

  it('a store that cannot be read, or cannot be written, only means plain reads', async () => {
    const lines = []
    const kept = createKeptReads({ name: 't', store: { load: async () => { throw new Error('AccessDenied') }, save: async () => { throw new Error('AccessDenied') } }, log: (l) => lines.push(l) })
    expect(await readIfChanged(kept, 'p', async (h) => { expect(h['If-None-Match']).toBeUndefined(); return answer(200, [1, 2], 'e') }, () => new Error('no'))).toEqual([1, 2])
    expect(await kept.save()).toBe(false)
    expect(lines.join(' ')).toMatch(/could not load.*could not save/)
  })

  it('a slow store is given up on, not waited for', async () => {
    const kept = createKeptReads({ name: 't', deadlineMs: 20, store: { load: () => new Promise(() => {}), save: async () => {} } })
    expect(await readIfChanged(kept, 'p', async () => answer(200, 'v', 'e'), () => new Error('no'))).toBe('v')
  })

  it('a failed read throws what the caller says and keeps nothing; a damaged file is ignored', async () => {
    const kept = createKeptReads({ name: 't', store: memoryStore('not a list') })
    await expect(readIfChanged(kept, 'p', async () => answer(500, null, null), (res) => new Error(`failed ${res.status}`))).rejects.toThrow('failed 500')
    expect(kept.size()).toBe(0)
  })

  it('stays small: no answer over the size limit, the oldest dropped past the count', async () => {
    const store = memoryStore()
    const kept = createKeptReads({ name: 't', store, maxEntries: 2, maxBytes: 20 })
    for (const [path, body] of [['a', 'x'], ['b', 'y'], ['big', 'z'.repeat(50)], ['c', 'w']]) await readIfChanged(kept, path, async () => answer(200, body, `e-${path}`), () => new Error('no'))
    await kept.save()
    expect(store.peek().map(([k]) => k)).toEqual(['b', 'c'])
  })
})
