import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { bySel, chatNode, composer, fixtureText, pointerAway, sendDraft, typeDraft, type Pilot } from '@miorin/dsh-plugin-shots'

const marker = 'data-dsh-composer-queue-indicator'
const card = bySel(`[data-composer-card]:has([${marker}])`)
const queueAndComposerFor = (queued: string) => `(() => {
  for (let el = (${card}); el && el.clientHeight < 300; el = el.parentElement) {
    if (el.innerText.split('\\n').some(line => line.trim() === ${JSON.stringify(queued)})) return el
  }
  return null
})()`
const queuedBoxFor = (queued: string) => `(() => {
  const scope = (${queueAndComposerFor(queued)})
  const composerCard = (${card})
  if (!scope || !composerCard) return null
  const maxWidth = composerCard.getBoundingClientRect().width + 2
  const matches = [...scope.querySelectorAll('*')].filter(el => !el.contains(composerCard)
    && el.innerText?.split('\\n').some(line => line.trim() === ${JSON.stringify(queued)}))
  const leaf = matches.at(-1)
  if (!leaf) return null
  let best = leaf
  for (let el = leaf; el && el !== scope && !el.contains(composerCard); el = el.parentElement) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.width <= maxWidth) best = el
  }
  return best
})()`
const queueButtonFor = (label: string) => `(${card})?.querySelector('button[aria-label*="${label}"][aria-busy="false"]:enabled') ?? null`
const indicatorFor = (label: string) => `(() => {
  const button = ${queueButtonFor(label)}
  if (!button) return false
  const arrow = getComputedStyle(button, '::after')
  const nativeIcon = button.querySelector('svg')
  return { label: button.getAttribute('aria-label'), glyph: arrow.clipPath.startsWith('path(') && arrow.width === '16px',
    nativeIconHidden: nativeIcon !== null && getComputedStyle(nativeIcon).display === 'none' }
})()`

const pilot: Pilot = {
  locales: ['zh', 'en'],
  model: { replyDelayMs: 12_000 },
  async seed({ home }, { pick }) {
    const patch = join(home, 'profiles/web/cordis.patch.yml')
    await writeFile(patch, (await readFile(patch, 'utf8')).replace('name: Fixture model', `name: ${pick('演示模型', 'Demo model')}`))
  },
  scenes: [{
    id: 'main',
    async capture(page, { locale, pick }) {
      const current = pick('先检查桌面版的界面与截图。', 'Check the desktop interface and screenshots first.')
      const queued = pick('稍后整理无障碍检查项。', 'List the accessibility checks later.')
      const draft = pick('然后起草简短的发布说明。', 'Then draft short release notes.')
      const queueAndComposer = queueAndComposerFor(queued)
      const queuedBox = queuedBoxFor(queued)
      const indicator = indicatorFor(pick('排队', 'ueue'))
      await sendDraft(page, current)
      await page.waitFor(`Boolean(${chatNode(fixtureText(locale).reply)})`)
      await typeDraft(page, queued)
      await page.waitFor(`(${indicator})?.glyph === true`)
      await page.key('Enter')
      await page.waitFor(`!document.querySelector(${JSON.stringify(composer)})?.innerText.includes(${JSON.stringify(queued)})`)
      await typeDraft(page, draft)
      await page.waitFor(`(${indicator})?.glyph === true`)
      // Verify the modifier preview really shows the complementary (native) action.
      await page.session.send('Input.dispatchKeyEvent', {
        type: 'rawKeyDown', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, modifiers: 2,
      })
      let modifierPreview: unknown
      try {
        modifierPreview = await page.waitFor(`(() => {
          const state = ${indicator}
          return document.documentElement.hasAttribute('${marker}-accelerated') && state && !state.glyph && !state.nativeIconHidden
            ? state : false
        })()`)
      } finally {
        await page.session.send('Input.dispatchKeyEvent', {
          type: 'keyUp', key: 'Control', code: 'ControlLeft', windowsVirtualKeyCode: 17, modifiers: 0,
        })
      }
      await pointerAway(page)
      const witness = await page.waitFor(`(() => {
        const state = ${indicator}
        const outer = ${card}
        const shownDraft = outer?.querySelector(${JSON.stringify(composer)})?.innerText.trim()
        const queuedText = document.body.innerText.split('\\n').find(line => line.trim() === ${JSON.stringify(queued)})
        if (!(${queueAndComposer}) || !state || !state.glyph || !state.nativeIconHidden
          || !queuedText || shownDraft !== ${JSON.stringify(draft)}) return false
        return { state, shownDraft, queuedText }
      })()`)
      assert.ok(modifierPreview)
      return { finder: queueAndComposer, frame: [queuedBox, card], padding: 16, witness: { rendered: witness, modifierPreview } }
    },
  }],
}

export default pilot
