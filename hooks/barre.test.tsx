import { expect, mock, test } from 'claude-code/testing'

const BANDE = {
  plugin: 'barre-saisie',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10 },
} as const

const USAGE = {
  startedAt: 0,
  context: { tokens: 152_000, window: 200_000, percent: 76 },
  rateLimits: [
    { kind: 'five_hour', percentUsed: 42, resetsAt: '2026-12-17T18:30:00Z' },
    { kind: 'seven_day', percentUsed: 91.5, resetsAt: '2026-12-21T09:00:00Z' },
  ],
  promptCache: { isWarm: true, expiresAt: 10_000_000_000_000, ttl: '5m' as const },
}

test('la barre affiche contexte, limites et cache, sur chaque surface', async ($, on) => {
  mock.clock(on)
  on('session.usage', () => ({ value: USAGE }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BANDE, surface })
    expect((await ui.find({ type: 'Text', text: /^76 %$/ }))?.text).toBe('76 %')
    expect(await ui.find({ type: 'Text', text: /152 k\/200 k/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^42 %$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^91.5 %$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^cache chaud$/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', key: 'master' })).toBeDefined()
    await ui.unmount()
  }
})

test('avant la première réponse, rien n’est inventé', async ($, on) => {
  mock.clock(on)
  on('session.usage', () => ({
    value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] },
  }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...BANDE, surface: 'desktop' })
  // Contexte, 5 h et 7 j : un tiret chacun, aucun pourcentage
  expect(await ui.findAll({ type: 'Text', text: /^–$/ })).toHaveLength(3)
  expect(await ui.find({ type: 'Text', text: /%/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^cache froid$/ })).toBeDefined()
  await ui.unmount()
})

test('Master Prompt remplace le brouillon sans l’envoyer, puis Annuler le remet', async ($, on) => {
  mock.clock(on)
  let box = 'aide moi a choisir un scanner 3d pour latelier'
  const envoyes: string[] = []
  on('prompt.read', () => ({ value: { text: box, cursor: box.length } }))
  on('prompt.fill', (_, e) => {
    box = e.text
    return { isFilled: true, text: e.text, cursor: e.text.length }
  })
  on('prompt.submit', (_, e) => {
    envoyes.push(e.text)
    return { isSubmitted: true }
  })
  on('model.complete', () => ({ value: {
    isAnswered: true,
    text: '## Objectif\nChoisir un scanner 3D.\n## Contexte\n[à préciser]\n## Contraintes\n- …\n## Format de sortie attendu\nTableau.',
    usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  } }))

  const ui = await $.ui.mount({ ...BANDE, surface: 'desktop' })
  await ui.press({ plugin: 'barre-saisie', key: 'master' })
  expect(box.startsWith('## Objectif')).toBe(true)
  expect(envoyes).toEqual([])

  await ui.press({ plugin: 'barre-saisie', key: 'annuler' })
  expect(box).toBe('aide moi a choisir un scanner 3d pour latelier')
  await ui.unmount()
})
