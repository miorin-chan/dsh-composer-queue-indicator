import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { test } from 'node:test'

const id = 'dsh-composer-queue-indicator'
const slot = 'conversation.input.overlay'
const require = createRequire(import.meta.url)
let plugin

globalThis.window = {
  __ModuleLoader__: {
    load({ id: moduleId, factory }) {
      assert.equal(moduleId, `@miorin/${id}`)
      plugin = factory(require)
    },
  },
}
await import('../client.js')
delete globalThis.window

const accelerated = `data-${id}-accelerated`

function mount() {
  const attrs = new Set<string>()
  const window = new EventTarget()
  const document = Object.assign(new EventTarget(), { documentElement: {
    hasAttribute(name) { return attrs.has(name) },
    toggleAttribute(name, force) { if (force) attrs.add(name); else attrs.delete(name) },
    removeAttribute(name) { attrs.delete(name) },
  } })
  const browser = { supportsGlyph: true }
  Object.assign(globalThis, { window, document, Element: ElementFixture, CSS: { supports: () => browser.supportsGlyph } })
  let renderEntry
  const disposers = []
  const detachments = []
  const sessions = new Map<string, { ctx: { id: string } }>()
  const submissions = []
  plugin.apply({
    effect(install) { disposers.push(install()) },
    sessions: { binding: sessionId => sessions.get(sessionId) },
    conversation: { input: { for: ctx => ({ submit: (mode, source) => submissions.push([ctx.id, mode, source]) }) } },
    slots: {
      inject(name, install) {
        assert.equal(name, slot)
        return install()
      },
      register({ inject, ...options }, render) {
        assert.deepEqual(options, { name: slot, id, locale: 'conversation' })
        renderEntry = (dictionary, sessionId) => render({ ...inject(sessionId), t: key => dictionary[key] ?? key })
        return () => {
          renderEntry = undefined
          for (const detach of detachments) detach()
        }
      },
    },
  })
  return {
    render(dictionary) { return renderEntry?.(dictionary, 'main') },
    attach(dictionary, sessionId = 'main') {
      sessions.set(sessionId, { ctx: { id: sessionId } })
      const card = new ComposerFixture(document)
      const element = renderEntry(dictionary, sessionId)
      element?.ref(card.style)
      detachments.push(() => element?.ref(null))
      return card
    },
    dispose() { for (const dispose of disposers) dispose() },
    get accelerated() { return attrs.has(accelerated) },
    window, document, browser, sessions, submissions,
  }
}

const cardSelector = '[data-composer-card]'

class ElementFixture extends EventTarget {
  routes = new Map()
  closest(selector) { return this.routes.get(selector) ?? null }
}

class ComposerFixture extends ElementFixture {
  style
  button = new ElementFixture()
  icon = new ElementFixture()
  label = ''
  enabled = true
  plainEditor = true

  constructor(document) {
    super()
    this.style = Object.assign(new ElementFixture(), { ownerDocument: document })
    this.style.routes.set(cardSelector, this)
    this.button.routes.set('button', this.button).set(cardSelector, this)
    this.icon.routes.set('button', this.button)
  }

  querySelector(selector) {
    assert.match(selector, /^:scope > /u)
    if (selector.includes('[data-composer-input]')) {
      assert.match(selector, /\[contenteditable="true"\]\[data-phase="plain"\]:not\(\[data-composer-composing\]\)/u)
      return this.plainEditor ? this : null
    }
    assert.match(selector, /\[aria-busy="false"\].*:enabled/u)
    return this.enabled && selector.includes(`[aria-label="${this.label}"]`) ? this.button : null
  }

  click({ target = this.icon, ...overrides } = {}) {
    const event = Object.assign(new Event('click', { bubbles: true, cancelable: true }), {
      button: 0, detail: 1, metaKey: true, ctrlKey: false, altKey: false, shiftKey: false,
      getModifierState: () => false, ...overrides,
    })
    Object.defineProperty(event, 'target', { value: target })
    this.dispatchEvent(event)
    return { canceled: event.defaultPrevented, stopped: event.cancelBubble }
  }
}

const queue = 'input.send.queue'
const steer = 'input.send.steer'

function key(target, type, key, { ctrlKey = false, metaKey = false, altKey = false, shiftKey = false, altGraph = false } = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), {
    key, ctrlKey, metaKey, altKey, shiftKey, getModifierState: name => name === 'AltGraph' && altGraph,
  })
  target.dispatchEvent(event)
  assert.equal(event.defaultPrevented, false)
}

test('registers a removable local style in the composer overlay', () => {
  assert.deepEqual(plugin.inject, ['slots', 'sessions', 'conversation'])
  const overlay = mount()
  const result = overlay.render({ [queue]: '排队发送' })
  assert.equal(result.type, 'style')
  assert.equal(result.props[`data-${id}`], '')
  assert.match(result.props.children, /\[data-composer-card\]:has\(> \[data-composer-overlay\]/u)
  assert.match(result.props.children, /button\[type="button"\]\[aria-busy="false"\]\[aria-label="排队发送"\]:enabled:has\(> svg\[aria-hidden="true"\]\)/u)
  assert.match(result.props.children, /@supports \(clip-path: path\("M8 1 /u)
  assert.match(result.props.children, /::after\s*\{[^}]+width: 16px;[^}]+clip-path: path\("M8 1 /u)
  assert.equal(result.props.onClick, undefined)
  overlay.dispose()
  assert.equal(overlay.render({ [queue]: '排队发送' }), undefined)
})

test('uses the current native label and escapes it as a CSS string', () => {
  const overlay = mount()
  const first = overlay.render({ [queue]: '排队发送' }).props.children
  const next = overlay.render({ [queue]: 'Queue "later"\\next\nline' }).props.children
  assert.match(first, /aria-label="排队发送"/u)
  assert.match(next, /\[aria-label="Queue \\22 later\\22 \\5c next\\a line"\]/u)
  assert.doesNotMatch(next, /排队发送/u)
})

test('leaves the original icon if the queue label is absent or ambiguous', () => {
  const overlay = mount()
  assert.equal(overlay.render({}), null)
  assert.equal(overlay.render({ [queue]: '' }), null)
  for (const other of ['input.send', 'input.send.steer', 'input.stop', 'input.sending', 'input.continue']) {
    assert.equal(overlay.render({ [queue]: 'Send', [other]: 'Send' }), null)
  }
  assert.equal(overlay.render({ [queue]: 'Queue', [steer]: 'Steer' }).type, 'style')
  const ambiguousSteer = overlay.render({ [queue]: 'Queue', [steer]: 'Send', 'input.send': 'Send' }).props.children
  assert.doesNotMatch(ambiguousSteer, /aria-label="Send"/u)
})

test('shows queue on the native Queue label without Mod and on Steer with Mod', () => {
  const overlay = mount()
  const css = overlay.render({ [queue]: '排队发送', [steer]: '插话发送' }).props.children
  assert.match(css, /:root:not\(\[data-dsh-composer-queue-indicator-accelerated\]\) [^,]+\[aria-label="排队发送"\]/u)
  assert.match(css, /:root\[data-dsh-composer-queue-indicator-accelerated\] [^,]+\[aria-label="插话发送"\]/u)
  overlay.dispose()
})

function pointer(target, type, { ctrlKey = false, metaKey = false, altKey = false, shiftKey = false, altGraph = false } = {}) {
  const event = Object.assign(new Event(type, { cancelable: true }), {
    ctrlKey, metaKey, altKey, shiftKey, getModifierState: name => name === 'AltGraph' && altGraph,
  })
  target.dispatchEvent(event)
  assert.equal(event.defaultPrevented, false)
}

test('tracks Ctrl and Meta without consuming keys and clears on release, pointer input, focus/blur, visibility changes and unload', () => {
  const overlay = mount()
  const { window, document } = overlay
  assert.equal(overlay.accelerated, false)
  key(window, 'keydown', 'Meta')
  assert.equal(overlay.accelerated, true)
  key(window, 'keydown', 'Control', { metaKey: true })
  assert.equal(overlay.accelerated, false)
  key(window, 'keyup', 'Control', { metaKey: true })
  assert.equal(overlay.accelerated, true)
  key(window, 'keyup', 'Meta', { metaKey: true })
  assert.equal(overlay.accelerated, false)
  key(window, 'keydown', 'Control')
  assert.equal(overlay.accelerated, true)
  for (const extra of ['Alt', 'Shift', 'AltGraph']) {
    key(window, 'keydown', 'Meta')
    assert.equal(overlay.accelerated, true)
    key(window, 'keydown', extra, { metaKey: true })
    assert.equal(overlay.accelerated, false)
  }
  for (const flags of [{ altKey: true }, { shiftKey: true }, { altGraph: true }]) {
    key(window, 'keydown', 'x', { ctrlKey: true, ...flags })
    assert.equal(overlay.accelerated, false)
  }
  for (const type of ['pointermove', 'pointerdown', 'mousedown']) {
    pointer(window, type, { metaKey: true })
    assert.equal(overlay.accelerated, false)
    key(window, 'keydown', 'Meta')
    assert.equal(overlay.accelerated, true)
    pointer(window, type, { metaKey: true })
    assert.equal(overlay.accelerated, true)
    pointer(window, type, { metaKey: false })
    assert.equal(overlay.accelerated, false)
    key(window, 'keydown', 'Control')
    pointer(window, type, { ctrlKey: true, shiftKey: true })
    assert.equal(overlay.accelerated, false)
  }
  for (const [target, type] of [[window, 'blur'], [window, 'focus'], [document, 'visibilitychange']]) {
    key(window, 'keydown', 'Control')
    target.dispatchEvent(new Event(type))
    assert.equal(overlay.accelerated, false)
  }
  key(window, 'keydown', 'Meta')
  overlay.dispose()
  assert.equal(overlay.accelerated, false)
  key(window, 'keydown', 'Meta')
  assert.equal(overlay.accelerated, false)
})

const labels = { [queue]: 'Queue', [steer]: 'Steer' }
const nativeClick = { canceled: false, stopped: false }
const alternateClick = { canceled: true, stopped: true }

test('the queue preview click queues once and the steer preview click steers once in the addressed session', t => {
  const overlay = mount()
  t.after(overlay.dispose)
  const main = overlay.attach(labels)
  const child = overlay.attach(labels, 'child')
  main.label = 'Steer'
  child.label = 'Queue'

  key(overlay.window, 'keydown', 'Meta')
  assert.deepEqual(main.click(), alternateClick)
  key(overlay.window, 'keyup', 'Meta')
  key(overlay.window, 'keydown', 'Control')
  assert.deepEqual(child.click({ ctrlKey: true, metaKey: false }), alternateClick)
  assert.deepEqual(overlay.submissions, [['main', 'queue', 'click'], ['child', 'steer', 'click']])
})

test('keeps ordinary activation and ignores mismatched modifiers, foreign controls, and unavailable buttons', t => {
  const overlay = mount()
  t.after(overlay.dispose)
  const card = overlay.attach(labels)
  const child = overlay.attach(labels, 'child')
  card.label = 'Steer'
  assert.deepEqual(card.click(), nativeClick) // No modifier preview is active.

  key(overlay.window, 'keydown', 'Meta')
  for (const click of [
    { metaKey: false }, { ctrlKey: true }, { altKey: true }, { shiftKey: true },
    { getModifierState: key => key === 'AltGraph' }, { detail: 0 }, { button: 2 },
    { target: child.icon }, { target: new ElementFixture() },
  ]) assert.deepEqual(card.click(click), nativeClick)

  card.enabled = false
  assert.deepEqual(card.click(), nativeClick)
  card.enabled = true
  for (const label of ['Send', 'Stop', 'Sending', 'Continue']) {
    card.label = label
    assert.deepEqual(card.click(), nativeClick)
  }
  card.label = 'Steer'
  card.plainEditor = false
  assert.deepEqual(card.click(), nativeClick) // Locked, missing, or composing editor.
  card.plainEditor = true
  overlay.sessions.delete('main')
  assert.deepEqual(card.click(), nativeClick)
  assert.deepEqual(overlay.submissions, [])
})

test('has no alternate click without a safe preview, or after overlay unmount', t => {
  const overlay = mount()
  const unknownSteer = overlay.attach({ [queue]: 'Queue' })
  unknownSteer.label = 'Queue'
  overlay.browser.supportsGlyph = false
  const unsupported = overlay.attach(labels)
  unsupported.label = 'Steer'
  overlay.browser.supportsGlyph = true
  const ready = overlay.attach(labels)
  ready.label = 'Steer'
  key(overlay.window, 'keydown', 'Meta')
  assert.deepEqual(unknownSteer.click(), nativeClick)
  assert.deepEqual(unsupported.click(), nativeClick)
  assert.deepEqual(ready.click(), alternateClick)
  overlay.dispose()
  overlay.document.documentElement.toggleAttribute(accelerated, true)
  assert.deepEqual(ready.click(), nativeClick)
  assert.deepEqual(overlay.submissions, [['main', 'queue', 'click']])
})
