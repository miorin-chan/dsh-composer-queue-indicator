import { createElement } from 'react'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-session-controller/client'
import type { SessionInput } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'

const ID = 'dsh-composer-queue-indicator'
const SLOT = 'conversation.input.overlay'
const LOCALE = 'conversation'
const MARKER = 'data-dsh-composer-queue-indicator'
const ACCELERATED = `${MARKER}-accelerated`
const TOOLTIP_LABEL = `${MARKER}-tooltip`
const CARD = '[data-composer-card]'
const EDITOR = '> [data-input-scroll] [data-composer-input][contenteditable="true"][data-phase="plain"]:not([data-composer-composing])'
const ICON = '> svg[aria-hidden="true"]'
const GLYPH = 'path("M8 1 L12 5 L10.75 6.25 L8.875 4.375 V8.5 H7.125 V4.375 L5.25 6.25 L4 5 Z M2 10 H14 V11.75 H2 Z M4 13 H12 V14.75 H4 Z")'

type ResolveInput = () => SessionInput | undefined
type SubscribeAccelerated = (listener: (active: boolean) => void) => () => void
type SyncStyles = (queueButton: string, steerButton: string | null) => void

export const inject = ['slots', 'sessions', 'conversation']

export function apply(ctx: Context): void {
  const listeners = new Set<(active: boolean) => void>()
  const subscribeAccelerated: SubscribeAccelerated = listener => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  let styleElement: HTMLStyleElement | null = null
  let styleQueue: string | null = null
  let styleSteer: string | null = null
  const syncStyles: SyncStyles = (queueButton, steerButton) => {
    if (styleElement === null || (queueButton === styleQueue && steerButton === styleSteer)) return
    styleQueue = queueButton
    styleSteer = steerButton
    styleElement.textContent = queueStyles(queueButton, steerButton)
  }
  ctx.effect(() => {
    if (typeof document === 'undefined' || !document.head) return () => {}
    const style = document.createElement('style')
    style.setAttribute(MARKER, '')
    document.head.appendChild(style)
    styleElement = style
    return () => {
      style.remove()
      if (styleElement === style) {
        styleElement = null
        styleQueue = null
        styleSteer = null
      }
    }
  }, `${ID}: styles`)
  ctx.effect(() => observeAcceleratedEnter(active => {
    for (const listener of listeners) listener(active)
  }), `${ID}: keyboard modifier`)
  ctx.effect(() => ctx.slots.inject(SLOT, () => ctx.slots.register({
    name: SLOT, id: ID, locale: LOCALE,
    inject: (sessionId: Parameters<Context['sessions']['binding']>[0]) => ({
      resolveInput: (): SessionInput | undefined => {
        const binding = ctx.sessions.binding(sessionId)
        return binding === undefined ? undefined : ctx.conversation.input.for(binding.ctx)
      },
      subscribeAccelerated,
      syncStyles,
    }),
  }, QueueGlyph)), `${ID}: composer overlay`)
}

type ModifierEvent = Pick<MouseEvent | KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & {
  readonly type?: string
  readonly key?: string
  getModifierState?(keyArg: string): boolean
}

function observeAcceleratedEnter(onChange: (active: boolean) => void): () => void {
  let active = false
  const root = document.documentElement
  const set = (next: boolean) => {
    if (active === next) return
    active = next
    root.toggleAttribute(ACCELERATED, next)
    onChange(next)
  }
  // Match the native composer keymap (0.2.2-rc.5, input/editor/keymap.ts):
  // either Ctrl or Meta, but no Shift, Alt, AltGraph, or Ctrl+Meta chord.
  const onKey = (event: KeyboardEvent) => set(isAccelerated(event))
  // Reconcile stuck modifier state (e.g. OS hotkey swallowed keyup without blurring) on pointer input.
  const onPointer = (event: MouseEvent) => {
    if (active && !isAccelerated(event)) set(false)
  }
  const reset = () => set(false)
  const controller = new AbortController()
  const { signal } = controller
  window.addEventListener('keydown', onKey, { capture: true, passive: true, signal })
  window.addEventListener('keyup', onKey, { capture: true, passive: true, signal })
  window.addEventListener('pointermove', onPointer, { capture: true, passive: true, signal })
  window.addEventListener('pointerdown', onPointer, { capture: true, passive: true, signal })
  window.addEventListener('mousedown', onPointer, { capture: true, passive: true, signal })
  window.addEventListener('blur', reset, { signal })
  window.addEventListener('focus', reset, { signal })
  document.addEventListener('visibilitychange', reset, { signal })
  return () => {
    controller.abort()
    set(false)
    root.removeAttribute(ACCELERATED)
  }
}

function isAccelerated(event: ModifierEvent): boolean {
  // A modifier key's own keydown can omit its flag, and keyup can retain it on some inputs.
  const keyState = (key: string, flag: boolean) => (event.key === key ? event.type === 'keydown' : flag)
  const control = keyState('Control', event.ctrlKey)
  const meta = keyState('Meta', event.metaKey)
  const alt = keyState('Alt', event.altKey)
  const shift = keyState('Shift', event.shiftKey)
  const altGraph = event.key === 'AltGraph' ? event.type === 'keydown' : event.getModifierState?.('AltGraph') === true
  return control !== meta && !alt && !shift && !altGraph
}

function QueueGlyph({ t, resolveInput, subscribeAccelerated, syncStyles }: PropsLocale<typeof LOCALE> & {
  resolveInput: ResolveInput
  subscribeAccelerated: SubscribeAccelerated
  syncStyles: SyncStyles
}) {
  const plainLabels = [t('input.send'), t('input.stop'), t('input.sending'), t('input.continue')]
  const queue = t('input.send.queue')
  const steer = t('input.send.steer')
  if (!queue || queue === 'input.send.queue' || queue === steer || plainLabels.includes(queue)) return null
  const queueButton = primaryButton(queue)
  const steerButton = steer && steer !== 'input.send.steer' && !plainLabels.includes(steer) ? primaryButton(steer) : null
  let dispose: (() => void) | undefined
  return createElement('span', {
    hidden: true,
    [MARKER]: '',
    ref(anchor: HTMLSpanElement | null) {
      dispose?.()
      dispose = undefined
      if (anchor === null) return
      syncStyles(queueButton, steerButton)
      if (steerButton !== null) {
        const selectors = { queue: `${queueButton}:has(${ICON})`, steer: `${steerButton}:has(${ICON})` }
        dispose = bindAlternateAction(anchor, selectors, { queue, steer }, resolveInput, subscribeAccelerated)
      }
    },
  })
}

function primaryButton(label: string): string {
  // @deepseek-ai/dsh-client-ui-conversation 0.2.2-rc.5, src/client/skeleton/
  // InputBar.tsx (primaryLabel / primary button). The localized name already
  // reflects the delivery policy, upload gates, commands, and permissions.
  const escaped = label.replace(/["\\\u0000-\u001f\u007f]/gu, char => `\\${char.charCodeAt(0).toString(16)} `)
  // Browsers index a rule by its first attribute. Few elements have aria-busy, while every button has a type.
  return `> div > div > button[aria-busy="false"][type="button"][aria-label="${escaped}"]:enabled`
}

interface AlternateSelectors {
  readonly queue: string
  readonly steer: string
}

interface AlternateLabels {
  readonly queue: string
  readonly steer: string
}

interface AlternateTarget {
  readonly button: HTMLButtonElement
  readonly currentLabel: string
  readonly alternateLabel: string
  readonly mode: 'queue' | 'steer'
}

function safeMatches(element: Element, selector: string): boolean {
  try {
    return typeof element.matches === 'function' && element.matches(selector)
  } catch {
    return false
  }
}

function isButtonVisible(button: Element): boolean {
  const view = button.ownerDocument?.defaultView
  if (view === null || view === undefined || typeof view.getComputedStyle !== 'function') return true
  const style = view.getComputedStyle(button)
  return style.visibility !== 'hidden' && style.display !== 'none'
}

function matchesTooltipAnchor(tip: HTMLElement, anchor: DOMRect): boolean {
  if (tip.style?.visibility === 'hidden') {
    const left = Number.parseFloat(tip.style.left)
    const top = Number.parseFloat(tip.style.top)
    return Number.isFinite(left) && Number.isFinite(top)
      && Math.abs(left - anchor.left) <= 2 && Math.abs(top - anchor.top) <= 2
  }
  if (typeof tip.getBoundingClientRect !== 'function') return true
  const rect = tip.getBoundingClientRect()
  if (rect.width === 0 && rect.height === 0) return false
  return rect.right >= anchor.left - 24 && rect.left <= anchor.right + 24
    && rect.bottom >= anchor.top - 24 && rect.top <= anchor.bottom + 24
}

function findNativeTooltip(doc: Document, button: Element, expectedLabel: string): HTMLElement | null {
  const body = doc.body
  if (body === null || body === undefined || typeof body.querySelectorAll !== 'function') return null
  const tooltips = body.querySelectorAll<HTMLElement>(
    ':scope > [role="tooltip"][data-portal]:not([data-has-shortcut]):not([data-pinned])',
  )
  const anchor = typeof button.getBoundingClientRect === 'function' ? button.getBoundingClientRect() : null
  const hasAnchorRect = anchor !== null && (anchor.width > 0 || anchor.height > 0)
  for (const tip of tooltips) {
    if (tip.children.length !== 1) continue
    if (tip.firstElementChild?.textContent !== expectedLabel) continue
    if (!hasAnchorRect || matchesTooltipAnchor(tip, anchor)) return tip
  }
  return null
}

function bindAlternateAction(
  anchor: HTMLElement,
  selectors: AlternateSelectors,
  labels: AlternateLabels,
  resolveInput: ResolveInput,
  subscribeAccelerated: SubscribeAccelerated,
) {
  const card = anchor.closest<HTMLDivElement>(CARD)
  const doc = anchor.ownerDocument
  const { documentElement } = doc
  if (card === null || !CSS.supports('clip-path', GLYPH)) return

  let hoveredButton: Element | null = null
  let focusedButton: Element | null = null
  let taggedTooltip: HTMLElement | null = null
  let bodyObserver: MutationObserver | null = null
  let cardObserver: MutationObserver | null = null

  const clearTaggedTooltip = () => {
    if (taggedTooltip === null) return
    taggedTooltip.removeAttribute(TOOLTIP_LABEL)
    taggedTooltip = null
  }

  const resolveTarget = (candidate?: Element | null): AlternateTarget | null => {
    if (card.closest('[inert]') !== null || card.querySelector(`:scope ${EDITOR}`) === null) return null
    const steerBtn = card.querySelector<HTMLButtonElement>(`:scope ${selectors.steer}`)
    if (steerBtn !== null && (candidate === undefined || steerBtn === candidate)
      && steerBtn.closest('[inert]') === null && isButtonVisible(steerBtn)) {
      return { button: steerBtn, currentLabel: labels.steer, alternateLabel: labels.queue, mode: 'queue' }
    }
    const queueBtn = card.querySelector<HTMLButtonElement>(`:scope ${selectors.queue}`)
    if (queueBtn !== null && (candidate === undefined || queueBtn === candidate)
      && queueBtn.closest('[inert]') === null && isButtonVisible(queueBtn)) {
      return { button: queueBtn, currentLabel: labels.queue, alternateLabel: labels.steer, mode: 'steer' }
    }
    return null
  }

  const isButtonActive = (button: Element, leavingHover?: Element, leavingFocus?: Element): boolean =>
    (button !== leavingHover && (hoveredButton === button || safeMatches(button, ':hover')))
    || (button !== leavingFocus && (focusedButton === button || doc.activeElement === button))

  const syncTooltip = (leavingHover?: Element, leavingFocus?: Element) => {
    if (!documentElement.hasAttribute(ACCELERATED)) {
      clearTaggedTooltip()
      return
    }
    const target = resolveTarget()
    if (target === null || !isButtonActive(target.button, leavingHover, leavingFocus)) {
      clearTaggedTooltip()
      return
    }
    const tip = findNativeTooltip(doc, target.button, target.currentLabel)
    if (tip === null) {
      clearTaggedTooltip()
      return
    }
    if (taggedTooltip !== null && taggedTooltip !== tip) clearTaggedTooltip()
    if (tip.getAttribute(TOOLTIP_LABEL) !== target.alternateLabel) {
      tip.setAttribute(TOOLTIP_LABEL, target.alternateLabel)
    }
    taggedTooltip = tip
  }

  const disconnectObservers = () => {
    bodyObserver?.disconnect()
    bodyObserver = null
    cardObserver?.disconnect()
    cardObserver = null
  }

  const updateObservers = (active: boolean) => {
    if (!active) {
      disconnectObservers()
      return
    }
    if (typeof MutationObserver !== 'function') return
    if (bodyObserver === null && doc.body !== null && doc.body !== undefined) {
      bodyObserver = new MutationObserver(() => syncTooltip())
      bodyObserver.observe(doc.body, { childList: true })
    }
    if (cardObserver === null) {
      cardObserver = new MutationObserver(() => syncTooltip())
      cardObserver.observe(card, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-label', 'disabled', 'aria-busy', 'data-phase', 'data-composer-composing', 'inert'],
      })
    }
  }

  const onClick = (event: MouseEvent) => {
    // Leave ordinary clicks, context menus, and non-pointer activation to DSH.
    if (event.defaultPrevented || event.button !== 0 || event.detail === 0
      || !documentElement.hasAttribute(ACCELERATED) || !isAccelerated(event)) return
    const button = event.target instanceof Element ? event.target.closest('button') : null
    if (button === null || button.closest(CARD) !== card) return
    const target = resolveTarget(button)
    if (target === null) return
    const input = resolveInput()
    if (input === undefined) return

    // Capture precedes React's native button handler. Submit through the same
    // session input machine with the explicit mode, exactly once and as a click.
    event.preventDefault()
    event.stopPropagation()
    input.submit(target.mode, 'click')
  }

  const onPointerOver = (event: PointerEvent) => {
    if (event.pointerType === 'touch') return
    const button = event.target instanceof Element ? event.target.closest('button') : null
    hoveredButton = button !== null && button.closest(CARD) === card ? button : null
    if (documentElement.hasAttribute(ACCELERATED)) syncTooltip()
  }

  const onPointerOut = (event: PointerEvent) => {
    if (hoveredButton === null) return
    const related = event.relatedTarget
    if (related instanceof Element && typeof hoveredButton.contains === 'function' && hoveredButton.contains(related)) return
    const leaving = hoveredButton
    hoveredButton = null
    syncTooltip(leaving, undefined)
  }

  const onFocusIn = (event: FocusEvent) => {
    const button = event.target instanceof Element ? event.target.closest('button') : null
    focusedButton = button !== null && button.closest(CARD) === card ? button : null
    if (documentElement.hasAttribute(ACCELERATED)) syncTooltip()
  }

  const onFocusOut = (event: FocusEvent) => {
    const target = event.target instanceof Element ? event.target.closest('button') : null
    const leaving = focusedButton ?? (target !== null && target.closest(CARD) === card ? target : null)
    if (leaving === null) return
    const related = event.relatedTarget
    if (related instanceof Element && typeof leaving.contains === 'function' && leaving.contains(related)) return
    focusedButton = null
    syncTooltip(undefined, leaving)
  }

  const lifetime = new AbortController()
  const { signal } = lifetime
  card.addEventListener('click', onClick, { capture: true, signal })
  card.addEventListener('pointerover', onPointerOver as EventListener, { capture: true, passive: true, signal })
  card.addEventListener('pointerout', onPointerOut as EventListener, { capture: true, passive: true, signal })
  card.addEventListener('focusin', onFocusIn as EventListener, { capture: true, passive: true, signal })
  card.addEventListener('focusout', onFocusOut as EventListener, { capture: true, passive: true, signal })

  const unsubscribe = subscribeAccelerated(active => {
    updateObservers(active)
    syncTooltip()
  })
  if (documentElement.hasAttribute(ACCELERATED)) {
    updateObservers(true)
    syncTooltip()
  }

  return () => {
    unsubscribe()
    lifetime.abort()
    disconnectObservers()
    clearTaggedTooltip()
    hoveredButton = null
    focusedButton = null
  }
}

function queueStyles(queue: string, steer: string | null): string {
  const card = `${CARD}:has(> [data-composer-overlay] [${MARKER}]):has(${EDITOR})`
  const primary = `${steer === null ? `${card} ${queue}` : `:is(
    :root:not([${ACCELERATED}]) ${card} ${queue},
    :root[${ACCELERATED}] ${card} ${steer}
  )`}:has(${ICON})`
  const icon = [queue, ...(steer === null ? [] : [steer])].map(button => `${CARD} ${button} ${ICON}`).join(', ')
  const tooltipSwap = steer === null ? '' : `
  [role="tooltip"][${TOOLTIP_LABEL}] > span:first-child { display: none; }
  [role="tooltip"][${TOOLTIP_LABEL}]::after {
    content: attr(${TOOLTIP_LABEL});
    min-width: 0;
  }`
  // Compact arrow over two stacked lines. A CSS path needs no image load.
  // `primary` contains `:has()`. Continuing it to the icon would restyle every icon on the page with each change in
  // the composer, so the button passes the icon's `display` down. `inline` is what an icon has without this rule.
  return `
@supports (clip-path: ${GLYPH}) {
  ${primary} { --dsh-composer-queue-icon: none; }
  ${icon} { display: var(--dsh-composer-queue-icon, inline); }
  ${primary}::after {
    content: "";
    display: block;
    width: 16px;
    height: 16px;
    background: currentColor;
    clip-path: ${GLYPH};
    pointer-events: none;
  }${tooltipSwap}
  @media (forced-colors: active) {
    ${primary}::after { forced-color-adjust: none; background: ButtonText; }
  }
}`
}
