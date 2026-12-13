import { describe, expect, test } from 'bun:test'
import { accept, chunk, formatPermission, parseEnv, parseVerdict, mayHoldBridge, shouldTakeBridge, threadOf } from '../lib.ts'

const cfg = { owner: 'UOWNER', channel: 'CBRIDGE', botUserId: 'UBOT' }
const msg = { user: 'UOWNER', channel: 'CBRIDGE', ts: '1.1', text: 'hi' }

describe('accept', () => {
  test('owner in the bridge channel', () => expect(accept(msg, cfg)).toBe(true))
  test('other user', () => expect(accept({ ...msg, user: 'UOTHER' }, cfg)).toBe(false))
  test('other channel', () => expect(accept({ ...msg, channel: 'COTHER' }, cfg)).toBe(false))
  test('bot message, including our own', () => expect(accept({ ...msg, bot_id: 'B1' }, cfg)).toBe(false))
  test('owner via an allowed app (connector)', () =>
    expect(accept({ ...msg, bot_id: 'BCOMP', app_id: 'ACOMP' }, { ...cfg, ownerApps: ['ACOMP'] })).toBe(true))
  test('owner via an app not on the list', () =>
    expect(accept({ ...msg, bot_id: 'BX', app_id: 'AOTHER' }, { ...cfg, ownerApps: ['ACOMP'] })).toBe(false))
  test('allowed app posting as someone else', () =>
    expect(accept({ ...msg, user: 'UOTHER', bot_id: 'BCOMP', app_id: 'ACOMP' }, { ...cfg, ownerApps: ['ACOMP'] })).toBe(false))
  test('our bot user', () => expect(accept({ ...msg, user: 'UBOT' }, { ...cfg, owner: 'UBOT' })).toBe(false))
  test('edits and other subtypes', () => expect(accept({ ...msg, subtype: 'message_changed' }, cfg)).toBe(false))
  test('empty text', () => expect(accept({ ...msg, text: '' }, cfg)).toBe(false))
})

describe('threadOf', () => {
  test('top-level message starts its own thread', () => expect(threadOf(msg)).toBe('1.1'))
  test('reply belongs to its parent', () => expect(threadOf({ ...msg, ts: '2.2', thread_ts: '1.1' })).toBe('1.1'))
})

describe('parseVerdict', () => {
  test('yes', () => expect(parseVerdict('yes abcde')).toEqual({ request_id: 'abcde', behavior: 'allow' }))
  test('no', () => expect(parseVerdict('no abcde')).toEqual({ request_id: 'abcde', behavior: 'deny' }))
  test('short forms', () => expect(parseVerdict('y abcde')?.behavior).toBe('allow'))
  test('dictation capitals and punctuation', () =>
    expect(parseVerdict('Yes, ABCDE.')).toEqual({ request_id: 'abcde', behavior: 'allow' }))
  test('ID alphabet excludes l', () => expect(parseVerdict('yes abcle')).toBeNull())
  test('not a verdict', () => expect(parseVerdict('yes please do it')).toBeNull())
  test('verdict inside a sentence is not a verdict', () => expect(parseVerdict('I said yes abcde')).toBeNull())
})

describe('chunk', () => {
  test('short text is one chunk', () => expect(chunk('hello')).toEqual(['hello']))
  test('splits on paragraphs under the limit', () => {
    const parts = chunk('a'.repeat(60) + '\n\n' + 'b'.repeat(60), 100)
    expect(parts).toEqual(['a'.repeat(60), 'b'.repeat(60)])
  })
  test('hard-splits a long line', () => {
    const parts = chunk('x'.repeat(250), 100)
    expect(parts.map((p) => p.length)).toEqual([100, 100, 50])
  })
})

describe('formatPermission', () => {
  test('code comes first and the reply format is spelled out', () => {
    const s = formatPermission({ request_id: 'abcde', tool_name: 'Bash', description: 'List files', input_preview: '{"command":"ls"}' })
    expect(s.startsWith('Approval needed, code abcde.')).toBe(true)
    expect(s).toContain('"yes abcde" or "no abcde"')
  })
  test('long previews are cut', () => {
    const s = formatPermission({ request_id: 'abcde', tool_name: 'Write', description: 'd', input_preview: 'z'.repeat(5000) })
    expect(s.length).toBeLessThan(1800)
  })
})

describe('shouldTakeBridge', () => {
  const alive = (pid: number) => pid === 456 // 456 is the only running process
  test('a live session holds the lock', () => expect(shouldTakeBridge('456\n', false, alive)).toBe(false))
  test('takeover wins over a live session', () => expect(shouldTakeBridge('456\n', true, alive)).toBe(true))
  test('the lock owner is gone', () => expect(shouldTakeBridge('789\n', false, alive)).toBe(true))
  test('missing or garbled lock', () => {
    expect(shouldTakeBridge(null, false, alive)).toBe(true)
    expect(shouldTakeBridge('', false, alive)).toBe(true)
    expect(shouldTakeBridge('not a pid', false, alive)).toBe(true)
  })
  test('zero and negative PIDs are never asked about', () => {
    // kill(0) and kill(-n) address process groups, so they would always look alive.
    expect(shouldTakeBridge('0', false, () => true)).toBe(true)
    expect(shouldTakeBridge('-456', false, () => true)).toBe(true)
  })
})

describe('mayHoldBridge', () => {
  const alive = (pid: number) => pid === 456 // 456 is the only running process
  test('lock names us', () => expect(mayHoldBridge('123\n', 123, alive)).toBe(true))
  test('a live session took over', () => expect(mayHoldBridge('456', 123, alive)).toBe(false))
  test('the session that took over is gone', () => {
    expect(mayHoldBridge('789', 123, alive)).toBe(true) // killed, its PID left in the lock
    expect(mayHoldBridge(null, 123, alive)).toBe(true) // exited and removed the lock
  })
  test('missing or garbled lock keeps the current bridge', () => {
    expect(mayHoldBridge('', 123, alive)).toBe(true)
    expect(mayHoldBridge('not a pid', 123, alive)).toBe(true)
  })
})

describe('parseEnv', () => {
  test('reads KEY=value lines and ignores the rest', () =>
    expect(parseEnv('A=1\n# comment\nB = no\nC=x=y\n')).toEqual({ A: '1', C: 'x=y' }))
})
