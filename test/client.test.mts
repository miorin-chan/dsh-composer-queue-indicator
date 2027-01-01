import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createTestContext, loadClientBundle } from '@miorin/dsh-plugin-test-kit'

const id = 'dsh-composer-queue-indicator'
const slot = 'conversation.input.overlay'
const { plugin } = loadClientBundle(new URL('../client.js', import.meta.url), {
  expectedId: `@miorin/${id}`,
})

const accelerated = `data-${id}-accelerated`
const tooltipAttr = `data-${id}-tooltip`

class TooltipFixture {
  attributes = new Map<string, string>()
  style: { visibility?: string; left?: string; top?: string } = {}
  firstElementChild: { textContent: string }
  children: unknown[]
  rect: { left: number; right: number; top: number; bottom: number; width: number; height: number }

  constructor(text: string, {
    rect = { left: 180, right: 240, top: 68, bottom: 92, width: 60, height: 24 },
    style = { visibility: 'visible' },
    portal = true,
    hasShortcut = false,
    pinned = false,
    extraChildren = 0,
  } = {}) {
    this.firstElementChild = { textContent: text }
    this.children = [this.firstElementChild, ...Array.from({ length: extraChildren }, () => ({}))]
    this.rect = rect
    this.style = style
    if (portal) this.attributes.set('data-portal', 'true')
    if (hasShortcut) this.attributes.set('data-has-shortcut', 'true')
    if (pinned) this.attributes.set('data-pinned', 'true')
  }

  getAttribute(name: string) { return this.attributes.get(name) ?? null }
  setAttribute(name: string, value: string) { this.attributes.set(name, value) }
  removeAttribute(name: string) { this.attributes.delete(name) }
  hasAttribute(name: string) { return this.attributes.has(name) }
  getBoundingClientRect() { return this.rect }
}

class FakeMutationObserver {
  static instances: FakeMutationObserver[] = []
  callback: () => void
  targets = new Set<unknown>()

  constructor(callback: () => void) {
    this.callback = callback
    FakeMutationObserver.instances.push(this)
  }

  observe(target: unknown) { this.targets.add(target) }
  disconnect() { this.targets.clear() }
  static notify(target: unknown) {
    for (const observer of [...FakeMutationObserver.instances]) {
      if (observer.targets.has(target)) observer.callback()
    }
  }
}

class StyleElementFixture {
  attributes = new Map<string, string>()
  parent: HeadFixture | null = null
  writes = 0
  #textContent = ''

  get textContent() { return this.#textContent }
  set textContent(value: string) {
    this.writes++
    this.#textContent = value
  }

  setAttribute(name: string, value: string) { this.attributes.set(name, value) }
  getAttribute(name: string) { return this.attributes.get(name) ?? null }
  remove() {
    if (this.parent === null) return
    const index = this.parent.children.indexOf(this)
    if (index >= 0) this.parent.children.splice(index, 1)
    this.parent = null
  }
}

class HeadFixture {
  children: StyleElementFixture[] = []
  appends = 0

  appendChild(node: StyleElementFixture) {
    this.appends++
    node.parent = this
    this.children.push(node)
    return node
  }
}

function mount() {
  const attrs = new Set<string>()
  const window = Object.assign(new EventTarget(), {
    getComputedStyle(el: ElementFixture) {
      return { visibility: el.visibility ?? 'visible', display: el.display ?? 'inline-flex' }
    },
  })
  const tooltips: TooltipFixture[] = []
  const head = new HeadFixture()
  const body = {
    querySelectorAll(selector: string) {
      assert.match(selector, /^:scope > \[role="tooltip"\]\[data-portal\]/u)
      return tooltips.filter(tip =>
        tip.hasAttribute('data-portal')
        && !(selector.includes(':not([data-has-shortcut])') && tip.hasAttribute('data-has-shortcut'))
        && !(selector.includes(':not([data-pinned])') && tip.hasAttribute('data-pinned')))
    },
  }
  const document = Object.assign(new EventTarget(), {
    activeElement: null as ElementFixture | null,
    defaultView: window,
    head,
    body,
    createElement(tag: string) {
      assert.equal(tag, 'style')
      return new StyleElementFixture()
    },
    documentElement: {
      hasAttribute(name: string) { return attrs.has(name) },
      toggleAttribute(name: string, force?: boolean) { if (force) attrs.add(name); else attrs.delete(name) },
      removeAttribute(name: string) { attrs.delete(name) },
    },
  })
  const browser = { supportsGlyph: true }
  FakeMutationObserver.instances = []
  Object.assign(globalThis, {
    window, document, Element: ElementFixture, MutationObserver: FakeMutationObserver,
    CSS: { supports: () => browser.supportsGlyph },
  })
  const detachments = new Set<() => void>()
  const sessions = new Map<string, { ctx: { id: string } }>()
  const submissions: [string, string, string][] = []
  const ctx = createTestContext({
    services: {
      sessions: { binding: (sessionId: string) => sessions.get(sessionId) },
      conversation: {
        input: {
          for: (sessionCtx: { id: string }) => ({
            submit: (mode: string, source: string) => submissions.push([sessionCtx.id, mode, source]),
          }),
        },
      },
    },
  })
  plugin.apply(ctx)
  const entry = ctx.slots.require(slot)
  assert.deepEqual(
    { name: entry.options.name, id: entry.options.id, locale: entry.options.locale },
    { name: slot, id, locale: 'conversation' },
  )
  const renderEntry = (dictionary: Record<string, string>, sessionId: string) => {
    const current = ctx.slots.get(slot)
    if (!current) return undefined
    const injected = (current.options.inject as (id: string) => Record<string, unknown>)(sessionId)
    return current.component({ ...injected, t: (key: string) => dictionary[key] ?? key })
  }
  return {
    render(dictionary: Record<string, string>) { return renderEntry(dictionary, 'main') },
    attach(dictionary: Record<string, string>, sessionId = 'main') {
      sessions.set(sessionId, { ctx: { id: sessionId } })
      const card = new ComposerFixture(document)
      const element = renderEntry(dictionary, sessionId)
      element?.props.ref(card.anchor)
      const detach = () => {
        if (!detachments.delete(detach)) return
        element?.props.ref(null)
      }
      detachments.add(detach)
      card.detach = detach
      return card
    },
    dispose() {
      for (const detach of [...detachments]) detach()
      ctx.disposeSync()
      ctx.assertClean()
    },
    get accelerated() { return attrs.has(accelerated) },
    get style() { return head.children[0] },
    window, document, head, body, tooltips, browser, sessions, submissions,
  }
}

const cardSelector = '[data-composer-card]'

class ElementFixture extends EventTarget {
  routes = new Map()
  hovered = false
  visibility = 'visible'
  display = 'inline-flex'
  ownerDocument: unknown = null
  rect = { left: 193, right: 227, top: 100, bottom: 134, width: 34, height: 34 }
  childrenSet = new Set<ElementFixture>()

  closest(selector: string) { return this.routes.get(selector) ?? null }
  matches(selector: string) { return selector === ':hover' ? this.hovered : false }
  contains(node: unknown) { return node === this || this.childrenSet.has(node as ElementFixture) }
  getBoundingClientRect() { return this.rect }
}

class ComposerFixture extends ElementFixture {
  anchor
  detach = () => {}
  button = new ElementFixture()
  icon = new ElementFixture()
  label = ''
  enabled = true
  plainEditor = true

  constructor(document) {
    super()
    this.ownerDocument = document
    this.anchor = Object.assign(new ElementFixture(), { ownerDocument: document })
    this.anchor.routes.set(cardSelector, this)
    this.button.ownerDocument = document
    this.button.childrenSet.add(this.icon)
    this.button.routes.set('button', this.button).set(cardSelector, this)
    this.icon.ownerDocument = document
    this.icon.routes.set('button', this.button)
  }

  querySelector(selector) {
    if (selector.includes('[data-composer-input]')) {
      assert.match(selector, /^:scope \[data-input-scroll\] \[data-composer-input\]\[contenteditable="true"\]\[data-phase="plain"\]:not\(\[data-composer-composing\]\)$/u)
      return this.plainEditor ? this : null
    }
    assert.match(selector, /^:scope > div > div > button\[aria-busy="false"\].*:enabled/u)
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

  pointerOver({ target = this.icon, pointerType = 'mouse', relatedTarget = null } = {}) {
    if (pointerType !== 'touch' && (target === this.button || target === this.icon)) this.button.hovered = true
    const event = Object.assign(new Event('pointerover', { bubbles: true }), { pointerType, relatedTarget })
    Object.defineProperty(event, 'target', { value: target })
    this.dispatchEvent(event)
  }

  pointerOut({ target = this.icon, pointerType = 'mouse', relatedTarget = null } = {}) {
    if (relatedTarget === null || !this.button.contains(relatedTarget)) this.button.hovered = false
    const event = Object.assign(new Event('pointerout', { bubbles: true }), { pointerType, relatedTarget })
    Object.defineProperty(event, 'target', { value: target })
    this.dispatchEvent(event)
  }

  focusButton() {
    (this.ownerDocument as { activeElement: unknown }).activeElement = this.button
    const event = new Event('focusin', { bubbles: true })
    Object.defineProperty(event, 'target', { value: this.button })
    this.dispatchEvent(event)
  }

  blurButton(relatedTarget: unknown = null) {
    const event = Object.assign(new Event('focusout', { bubbles: true }), { relatedTarget })
    Object.defineProperty(event, 'target', { value: this.button })
    this.dispatchEvent(event)
    ;(this.ownerDocument as { activeElement: unknown }).activeElement = relatedTarget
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

test('registers an inert overlay anchor with a single removable head stylesheet', () => {
  assert.deepEqual(plugin.inject, ['slots', 'sessions', 'conversation'])
  const overlay = mount()
  assert.equal(overlay.head.children.length, 1)
  assert.equal(overlay.style.getAttribute(`data-${id}`), '')
  assert.equal(overlay.style.textContent, '')

  const result = overlay.render({ [queue]: '排队发送' })
  assert.equal(result.type, 'span')
  assert.equal(result.props.hidden, true)
  assert.equal(result.props[`data-${id}`], '')
  assert.equal(result.props.children, undefined)
  assert.equal(result.props.onClick, undefined)

  overlay.attach({ [queue]: '排队发送' })
  assert.equal(overlay.head.children.length, 1)
  assert.match(overlay.style.textContent, /\[data-composer-card\]:has\(> \[data-composer-overlay\] \[data-dsh-composer-queue-indicator\]\)/u)
  assert.match(overlay.style.textContent, /button\[aria-busy="false"\]\[type="button"\]\[aria-label="排队发送"\]:enabled:has\(> svg\[aria-hidden="true"\]\)/u)
  assert.match(overlay.style.textContent, /@supports \(clip-path: path\("M8 1 /u)
  assert.match(overlay.style.textContent, /::after\s*\{[^}]+width: 16px;[^}]+clip-path: path\("M8 1 /u)

  overlay.dispose()
  assert.equal(overlay.head.children.length, 0)
  assert.equal(overlay.render({ [queue]: '排队发送' }), undefined)
  // Stale ref callbacks after dispose do not re-insert head styles or throw.
  result.props.ref(new ComposerFixture(overlay.document).anchor)
  assert.equal(overlay.head.children.length, 0)
})

test('reuses the single head style across session remounts and updates it only when locale selectors change', () => {
  const overlay = mount()
  const styleNode = overlay.style

  const first = overlay.attach({ [queue]: '排队发送', [steer]: '插话发送' }, 'session-1')
  assert.equal(overlay.head.appends, 1)
  assert.equal(styleNode.writes, 1)
  assert.match(styleNode.textContent, /aria-label="排队发送"/u)

  // Unmounting one session and mounting another with the same locale reuses the stylesheet without rewriting it.
  first.detach()
  const second = overlay.attach({ [queue]: '排队发送', [steer]: '插话发送' }, 'session-2')
  const third = overlay.attach({ [queue]: '排队发送', [steer]: '插话发送' }, 'session-3')
  assert.equal(overlay.head.children.length, 1)
  assert.equal(overlay.head.children[0], styleNode)
  assert.equal(overlay.head.appends, 1)
  assert.equal(styleNode.writes, 1)

  // Switching locale updates textContent in place and escapes special characters as CSS strings.
  second.detach()
  third.detach()
  overlay.attach({ [queue]: 'Queue "later"\\next\nline' }, 'session-4')
  assert.equal(overlay.head.children[0], styleNode)
  assert.equal(overlay.head.appends, 1)
  assert.equal(styleNode.writes, 2)
  assert.match(styleNode.textContent, /\[aria-label="Queue \\22 later\\22 \\5c next\\a line"\]/u)
  assert.doesNotMatch(styleNode.textContent, /排队发送/u)
  assert.doesNotMatch(styleNode.textContent, /data-dsh-composer-queue-indicator-tooltip/u)
  overlay.dispose()
  assert.equal(overlay.head.children.length, 0)
})

test('leaves the original icon if the queue label is absent or ambiguous', () => {
  const overlay = mount()
  assert.equal(overlay.render({}), null)
  assert.equal(overlay.render({ [queue]: '' }), null)
  for (const other of ['input.send', 'input.send.steer', 'input.stop', 'input.sending', 'input.continue']) {
    assert.equal(overlay.render({ [queue]: 'Send', [other]: 'Send' }), null)
  }
  assert.equal(overlay.style.writes, 0)
  assert.equal(overlay.render({ [queue]: 'Queue', [steer]: 'Steer' }).type, 'span')
  overlay.attach({ [queue]: 'Queue', [steer]: 'Send', 'input.send': 'Send' })
  assert.doesNotMatch(overlay.style.textContent, /aria-label="Send"/u)
  overlay.dispose()
})

test('shows queue on the native Queue label without Mod and on Steer with Mod', () => {
  const overlay = mount()
  overlay.attach({ [queue]: '排队发送', [steer]: '插话发送' })
  const css = overlay.style.textContent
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

test('updates visible send tooltip to the complementary action while Cmd/Ctrl is held and restores it on release or state change', t => {
  const overlay = mount()
  t.after(overlay.dispose)
  const queueOnly = overlay.attach({ [queue]: '排队发送' }, 'queue-only')
  assert.doesNotMatch(overlay.style.textContent, /data-dsh-composer-queue-indicator-tooltip/u)
  queueOnly.detach()

  const card = overlay.attach({ [queue]: '排队发送', [steer]: '插话发送' })
  assert.match(overlay.style.textContent, /\[role="tooltip"\]\[data-dsh-composer-queue-indicator-tooltip\] > span:first-child \{ display: none; \}/u)
  assert.match(overlay.style.textContent, /content: attr\(data-dsh-composer-queue-indicator-tooltip\);/u)
  card.label = '排队发送'
  const queueTip = new TooltipFixture('排队发送')
  overlay.tooltips.push(queueTip)

  // Hovering queue button, then holding Cmd swaps tooltip immediately to steer.
  card.pointerOver()
  assert.equal(queueTip.getAttribute(tooltipAttr), null)
  key(overlay.window, 'keydown', 'Meta')
  assert.equal(queueTip.getAttribute(tooltipAttr), '插话发送')
  // Moving pointer within button children keeps the alternate tooltip active.
  card.pointerOut({ target: card.button, relatedTarget: card.icon })
  assert.equal(queueTip.getAttribute(tooltipAttr), '插话发送')
  // Releasing Cmd immediately restores the native tooltip text.
  key(overlay.window, 'keyup', 'Meta', { metaKey: true })
  assert.equal(queueTip.getAttribute(tooltipAttr), null)

  // Holding Ctrl on a default-steer button updates tooltip to queue, including tooltips mounted after Ctrl is pressed.
  card.label = '插话发送'
  overlay.tooltips.length = 0
  key(overlay.window, 'keydown', 'Control')
  const prefitSteerTip = new TooltipFixture('插话发送', {
    style: { visibility: 'hidden', left: '193px', top: '100px' },
  })
  overlay.tooltips.push(prefitSteerTip)
  FakeMutationObserver.notify(overlay.body)
  assert.equal(prefitSteerTip.getAttribute(tooltipAttr), '排队发送')

  // When the underlying button leaves queue/steer (e.g. agent finishes -> Send), the override clears immediately.
  card.label = '发送消息'
  FakeMutationObserver.notify(card)
  assert.equal(prefitSteerTip.getAttribute(tooltipAttr), null)

  // Keyboard focus also updates and clears on blur, even while activeElement still points to the leaving button during focusout.
  card.pointerOut()
  card.label = '排队发送'
  overlay.tooltips.length = 0
  const focusTip = new TooltipFixture('排队发送')
  overlay.tooltips.push(focusTip)
  card.focusButton()
  assert.equal(focusTip.getAttribute(tooltipAttr), '插话发送')
  card.blurButton()
  assert.equal(focusTip.getAttribute(tooltipAttr), null)

  // Plugin disposal removes any active tooltip override.
  card.pointerOver()
  assert.equal(focusTip.getAttribute(tooltipAttr), '插话发送')
  overlay.dispose()
  assert.equal(focusTip.getAttribute(tooltipAttr), null)
})

test('does not override unrelated, shortcut, pinned, hidden, touch, or non-plain-editor tooltips', t => {
  const overlay = mount()
  t.after(overlay.dispose)
  const card = overlay.attach(labels)
  card.label = 'Queue'

  const distantTip = new TooltipFixture('Queue', { rect: { left: 10, right: 60, top: 10, bottom: 34, width: 50, height: 24 } })
  const shortcutTip = new TooltipFixture('Queue', { hasShortcut: true })
  const pinnedTip = new TooltipFixture('Queue', { pinned: true })
  const foreignLabelTip = new TooltipFixture('Send')
  const matchingTip = new TooltipFixture('Queue')
  overlay.tooltips.push(distantTip, shortcutTip, pinnedTip, foreignLabelTip)

  // Touch hover must not activate tooltip override.
  card.pointerOver({ pointerType: 'touch' })
  key(overlay.window, 'keydown', 'Meta')
  overlay.tooltips.push(matchingTip)
  FakeMutationObserver.notify(overlay.body)
  assert.equal(matchingTip.getAttribute(tooltipAttr), null)

  // Mouse hover only tags the matching anchor tooltip, never distant, shortcut, pinned, or foreign-label bubbles.
  card.pointerOver()
  assert.equal(matchingTip.getAttribute(tooltipAttr), 'Steer')
  assert.equal(distantTip.getAttribute(tooltipAttr), null)
  assert.equal(shortcutTip.getAttribute(tooltipAttr), null)
  assert.equal(pinnedTip.getAttribute(tooltipAttr), null)
  assert.equal(foreignLabelTip.getAttribute(tooltipAttr), null)

  // Hidden native button (e.g. caesura append mode) clears the override.
  card.button.visibility = 'hidden'
  FakeMutationObserver.notify(card)
  assert.equal(matchingTip.getAttribute(tooltipAttr), null)
  card.button.visibility = 'visible'
  FakeMutationObserver.notify(card)
  assert.equal(matchingTip.getAttribute(tooltipAttr), 'Steer')

  // Non-plain or composing editor clears the override.
  card.plainEditor = false
  FakeMutationObserver.notify(card)
  assert.equal(matchingTip.getAttribute(tooltipAttr), null)
})

test('matches wrapped div.draft editor markup and expanded composer state', t => {
  const overlay = mount()
  t.after(overlay.dispose)
  const card = overlay.attach({ [queue]: 'Queue', [steer]: 'Steer' })
  assert.doesNotMatch(overlay.style.textContent, /:has\(>\s*\[data-input-scroll\]/u)
  assert.match(overlay.style.textContent, /\[data-input-scroll\] \[data-composer-input\]/u)
  card.label = 'Queue'
  key(overlay.window, 'keydown', 'Meta')
  const click = card.click()
  assert.equal(click.canceled, true)
  assert.equal(click.stopped, true)
  assert.deepEqual(overlay.submissions, [['main', 'steer', 'click']])
})
