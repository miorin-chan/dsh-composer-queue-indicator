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
const CARD = '[data-composer-card]'
const EDITOR = '> [data-input-scroll] [data-composer-input][contenteditable="true"][data-phase="plain"]:not([data-composer-composing])'
const GLYPH = 'path("M8 1 L12 5 L10.75 6.25 L8.875 4.375 V8.5 H7.125 V4.375 L5.25 6.25 L4 5 Z M2 10 H14 V11.75 H2 Z M4 13 H12 V14.75 H4 Z")'

type ResolveInput = () => SessionInput | undefined

export const inject = ['slots', 'sessions', 'conversation']

export function apply(ctx: Context): void {
  ctx.effect(observeAcceleratedEnter, `${ID}: keyboard modifier`)
  ctx.effect(() => ctx.slots.inject(SLOT, () => ctx.slots.register({
    name: SLOT, id: ID, locale: LOCALE,
    inject: (sessionId: Parameters<Context['sessions']['binding']>[0]) => ({
      resolveInput: (): SessionInput | undefined => {
        const binding = ctx.sessions.binding(sessionId)
        return binding === undefined ? undefined : ctx.conversation.input.for(binding.ctx)
      },
    }),
  }, QueueGlyph)), `${ID}: composer overlay`)
}

type ModifierEvent = Pick<MouseEvent | KeyboardEvent, 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'> & {
  readonly type?: string
  readonly key?: string
  getModifierState?(keyArg: string): boolean
}

function observeAcceleratedEnter(): () => void {
  let active = false
  const root = document.documentElement
  const set = (next: boolean) => {
    if (active === next) return
    active = next
    root.toggleAttribute(ACCELERATED, next)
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
    active = false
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

function QueueGlyph({ t, resolveInput }: PropsLocale<typeof LOCALE> & { resolveInput: ResolveInput }) {
  const plainLabels = [t('input.send'), t('input.stop'), t('input.sending'), t('input.continue')]
  const queue = t('input.send.queue')
  const steer = t('input.send.steer')
  if (!queue || queue === 'input.send.queue' || queue === steer || plainLabels.includes(queue)) return null
  const queueButton = primaryButton(queue)
  const steerButton = steer && steer !== 'input.send.steer' && !plainLabels.includes(steer) ? primaryButton(steer) : null
  let dispose: (() => void) | undefined
  return createElement('style', {
    [MARKER]: '',
    ref(style: HTMLStyleElement | null) {
      dispose?.()
      dispose = style === null || steerButton === null
        ? undefined : bindAlternateClick(style, queueButton, steerButton, resolveInput)
    },
    children: queueStyles(queueButton, steerButton),
  })
}

function primaryButton(label: string): string {
  // @deepseek-ai/dsh-client-ui-conversation 0.2.2-rc.5, src/client/skeleton/
  // InputBar.tsx (primaryLabel / primary button). The localized name already
  // reflects the delivery policy, upload gates, commands, and permissions.
  const escaped = label.replace(/["\\\u0000-\u001f\u007f]/gu, char => `\\${char.charCodeAt(0).toString(16)} `)
  return `> div > div > button[type="button"][aria-busy="false"][aria-label="${escaped}"]:enabled:has(> svg[aria-hidden="true"])`
}

function bindAlternateClick(style: HTMLStyleElement, queue: string, steer: string, resolveInput: ResolveInput) {
  const card = style.closest<HTMLDivElement>(CARD)
  const { documentElement } = style.ownerDocument
  if (card === null || !CSS.supports('clip-path', GLYPH)) return

  const onClick = (event: MouseEvent) => {
    // Leave ordinary clicks, context menus, and non-pointer activation to DSH.
    if (event.defaultPrevented || event.button !== 0 || event.detail === 0
      || !documentElement.hasAttribute(ACCELERATED) || !isAccelerated(event)) return
    const button = event.target instanceof Element ? event.target.closest('button') : null
    if (button === null || button.closest(CARD) !== card || button.closest('[inert]') !== null) return
    const mode = button === card.querySelector(`:scope ${steer}`) ? 'queue'
      : button === card.querySelector(`:scope ${queue}`) ? 'steer' : null
    if (mode === null || card.querySelector(`:scope ${EDITOR}`) === null) return
    const input = resolveInput()
    if (input === undefined) return

    // Capture precedes React's native button handler. Submit through the same
    // session input machine with the explicit mode, exactly once and as a click.
    event.preventDefault()
    event.stopPropagation()
    input.submit(mode, 'click')
  }
  const lifetime = new AbortController()
  card.addEventListener('click', onClick, { capture: true, signal: lifetime.signal })
  return () => { lifetime.abort() }
}

function queueStyles(queue: string, steer: string | null): string {
  const card = `${CARD}:has(> [data-composer-overlay] [${MARKER}]):has(${EDITOR})`
  const primary = steer === null ? `${card} ${queue}` : `:is(
    :root:not([${ACCELERATED}]) ${card} ${queue},
    :root[${ACCELERATED}] ${card} ${steer}
  )`
  // Compact arrow over two stacked lines. A CSS path needs no image load.
  return `
@supports (clip-path: ${GLYPH}) {
  ${primary} > svg { display: none; }
  ${primary}::after {
    content: "";
    display: block;
    width: 16px;
    height: 16px;
    background: currentColor;
    clip-path: ${GLYPH};
    pointer-events: none;
  }
  @media (forced-colors: active) {
    ${primary}::after { forced-color-adjust: none; background: ButtonText; }
  }
}`
}
