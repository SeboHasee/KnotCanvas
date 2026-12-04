import { test } from 'node:test'
import assert from 'node:assert/strict'
import { en } from './en.ts'
import { getLocale, registerLocale, setLocale, t } from './index.ts'

test('t returns English strings and fills placeholders', () => {
  assert.equal(t('top.undo'), 'Undo')
  assert.equal(t('status.size', { width: 9, height: 40 }), '9 × 40 knots')
  assert.equal(t('msg.changeRejected', {}), 'Change not applied: {reason}')
})

test('a registered locale overrides keys and falls back to English', () => {
  registerLocale('de', { 'top.undo': 'Rückgängig' })
  assert.equal(setLocale('de'), true)
  assert.equal(getLocale(), 'de')
  assert.equal(t('top.undo'), 'Rückgängig')
  assert.equal(t('top.redo'), 'Redo')
  assert.equal(setLocale('xx'), false)
  assert.equal(getLocale(), 'de')
  setLocale('en')
})

test('every English string is non-empty and placeholders are well formed', () => {
  for (const [key, value] of Object.entries(en)) {
    assert.ok(value.trim().length > 0, key)
    assert.equal((value.match(/\{/g) ?? []).length, (value.match(/\{\w+\}/g) ?? []).length, key)
  }
})
