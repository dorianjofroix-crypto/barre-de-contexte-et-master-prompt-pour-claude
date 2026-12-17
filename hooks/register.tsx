import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, Timer } from 'claude-code'

import type { Limite, Mesures } from '../types'

// ---------------------------------------------------------------------------
// Réglages
// ---------------------------------------------------------------------------

/** Modèle utilisé pour réécrire le prompt (alias résolu comme --model). */
const MODELE_REECRITURE = 'sonnet'

/** Seuils de couleur des jauges, en %. */
const SEUIL_ORANGE = 60
const SEUIL_ROUGE = 85

const CONSIGNES_REECRITURE = `Tu réécris le brouillon d'un utilisateur en un prompt d'ingénieur clair, destiné à un assistant IA.

Règles :
- Ne réponds PAS à la demande : réécris-la seulement.
- N'invente aucun fait, chiffre, nom ou contrainte. Si une information utile manque, écris [à préciser : ...] à l'endroit voulu.
- Garde la langue du brouillon (français par défaut) et tous les détails techniques qu'il contient, mot pour mot quand ce sont des données.
- Sois concis : pas de phrase d'introduction, pas de conclusion, pas de commentaire sur ton travail.

Structure exacte de ta réponse (Markdown) :
## Objectif
(ce qui est attendu, en une ou deux phrases)
## Contexte
(ce que l'assistant doit savoir : situation, données fournies, niveau de l'utilisateur)
## Contraintes
(liste : limites, exigences de rigueur, ce qu'il faut éviter)
## Format de sortie attendu
(forme, longueur, structure de la réponse)

Renvoie uniquement le prompt réécrit.`

// ---------------------------------------------------------------------------
// État partagé (survit aux rechargements du mod)
// ---------------------------------------------------------------------------

const mesures = atom({ plugin: 'barre-saisie', key: 'mesures' } as const, null, { shape: 'mesures-1' })
const tick = atom({ plugin: 'barre-saisie', key: 'tick' } as const, 0)
const enCours = atom({ plugin: 'barre-saisie', key: 'enCours' } as const, false)
const brouillonAvant = atom({ plugin: 'barre-saisie', key: 'brouillonAvant' } as const, null)

// ---------------------------------------------------------------------------
// Mise en forme
// ---------------------------------------------------------------------------

type Ton = 'success' | 'warning' | 'error'

const ton = (pct: number): Ton =>
  pct >= SEUIL_ROUGE ? 'error' : pct >= SEUIL_ORANGE ? 'warning' : 'success'

/** 152340 → « 152 k » ; 1000000 → « 1 M ». */
const jetons = (n: number): string =>
  n >= 1_000_000
    ? `${(n / 1_000_000).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M`
    : n >= 1000
      ? `${Math.round(n / 1000)} k`
      : `${n}`

const deux = (n: number) => String(n).padStart(2, '0')
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']

/** Heure de réinitialisation, à l'heure locale de la machine qui fait tourner Claude Code. */
const heureReset = (iso: string | undefined, avecJour: boolean): string => {
  if (!iso) return 'heure inconnue'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return 'heure inconnue'
  const h = `${deux(d.getHours())}h${deux(d.getMinutes())}`
  return avecJour ? `${JOURS[d.getDay()]} ${deux(d.getDate())}/${deux(d.getMonth() + 1)} ${h}` : h
}

const compteARebours = (ms: number): string => {
  const s = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(s / 60)}:${deux(s % 60)}`
}

const NOMS: Record<string, string> = {
  five_hour: '5 h',
  seven_day: '7 j',
  spend_limit: 'Plafond',
}

// ---------------------------------------------------------------------------
// Le mod
// ---------------------------------------------------------------------------

let minuteur: Timer | undefined

/** Recopie les mesures de l'engine dans l'état de la barre. */
async function enregistrer(
  $: EngineInterface,
  m: {
    context: { tokens?: number; window: number; percent?: number }
    rateLimits: Limite[]
    promptCache?: { isWarm: boolean; expiresAt?: number; ttl: '5m' | '1h' }
  },
) {
  const snap: Mesures = {
    tokens: m.context.tokens,
    window: m.context.window,
    percent: m.context.percent,
    limites: m.rateLimits.map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt })),
    cache: m.promptCache && {
      isWarm: m.promptCache.isWarm,
      expiresAt: m.promptCache.expiresAt,
      ttl: m.promptCache.ttl,
    },
  }
  await update($, mesures, () => snap)
}

// ----- Master Prompt -----------------------------------------------------

async function masterPrompt($: EngineInterface) {
  if (await read($, enCours)) return
  const { text } = await $.prompt.read()
  const brouillon = text.trim()
  if (!brouillon) {
    $.ui.toast('Master Prompt : tape d’abord ta demande dans la zone de saisie.')
    return
  }

  await update($, enCours, () => true)
  try {
    const r = await $.model.complete({
      model: MODELE_REECRITURE,
      system: CONSIGNES_REECRITURE,
      prompt: `Brouillon à réécrire :\n"""\n${brouillon}\n"""`,
      maxTokens: 2048,
      effort: 'low',
    })

    if (!r.isAnswered) {
      $.ui.toast(`Master Prompt : échec (${r.reason}). Ton texte n’a pas été modifié.`)
      return
    }
    const reecrit = r.text.trim()
    if (!reecrit) {
      $.ui.toast('Master Prompt : réponse vide. Ton texte n’a pas été modifié.')
      return
    }

    // Si le texte a changé pendant la réécriture, on ne l'écrase pas.
    const maintenant = (await $.prompt.read()).text.trim()
    if (maintenant !== brouillon) {
      $.ui.toast('Master Prompt : tu as modifié ton texte entre-temps, réécriture abandonnée.')
      return
    }

    const f = await $.prompt.fill({ text: reecrit, mode: 'replace' })
    if (f.isFilled) {
      await update($, brouillonAvant, () => text)
      $.ui.toast('Prompt réécrit : relis-le, puis envoie-le toi-même.')
    } else {
      $.ui.toast('Master Prompt : la zone de saisie n’a pas accepté le texte.')
    }
  } finally {
    await update($, enCours, () => false)
  }
}

/** Fait avancer le compte à rebours, seulement tant que le cache n'a pas expiré. */
async function battre($: EngineInterface) {
  const fin = (await read($, mesures))?.cache?.expiresAt
  if (fin !== undefined && fin + 1000 > (await $.clock.now())) {
    await update($, tick, n => n + 1)
  }
}

async function annuler($: EngineInterface) {
  const avant = await read($, brouillonAvant)
  if (avant === null) return
  await $.prompt.fill({ text: avant, mode: 'replace' })
  await update($, brouillonAvant, () => null)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    await enregistrer($, await $.session.usage())

    // Une seconde = un redessin, seulement tant que le cache est actif.
    minuteur?.cancel()
    minuteur = $.clock.every(1000, () => void battre($))

    return r
  })

  // Chaque fois que le contexte, une limite ou le cache bouge.
  on('session.measure', async ($, e, next) => {
    await enregistrer($, e)
    return next(e)
  })

  // Une fois le message envoyé, le bouton « Annuler » n'a plus de sens.
  on('prompt.submit', async ($, e, next) => {
    await update($, brouillonAvant, () => null)
    return next(e)
  })

  // ----- La barre ------------------------------------------------------------
  // Une seule ligne compacte : « Contexte ▬▬▬░ 76 % - 5 h ▬▬░░ 42 % - 7 j ▬▬▬▬ 91 % - cache chaud 3:12   [Master prompt] »

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const { Box, Text, Button } = $.ui.resolve(e)
    const m = await read($, mesures)
    await read($, tick) // abonne la barre au minuteur
    const occupe = await read($, enCours)
    const peutAnnuler = (await read($, brouillonAvant)) !== null
    const now = await $.clock.now()

    const terminal = e.surface === 'terminal'

    /** Jauge horizontale : fond gris, remplissage coloré selon le %. Vide sans donnée. */
    const jauge = (pct: number | undefined) => (
      <Box
        width={terminal ? 8 : 52}
        height={terminal ? 1 : 0.5}
        backgroundColor={terminal ? 'userMessageBackground' : 'promptBorder'}
      >
        {pct !== undefined && (
          <Box
            width={`${Math.min(100, Math.max(0, Math.round(pct)))}%`}
            height="100%"
            backgroundColor={ton(pct)}
          />
        )}
      </Box>
    )

    /** Un indicateur : libellé + jauge + valeur (ou « – ») + détail discret. */
    const item = (cle: string, libelle: string, pct: number | undefined, detail?: string) => (
      <Box key={cle} gap="xs" alignItems="center">
        <Text size="footnote">{libelle}</Text>
        {jauge(pct)}
        {pct === undefined ? (
          <Text size="footnote" dimColor>–</Text>
        ) : (
          <Text size="footnote" tabular color={ton(pct)}>{pct} %</Text>
        )}
        {detail !== undefined && pct !== undefined && (
          <Text size="footnote" tabular dimColor>{detail}</Text>
        )}
      </Box>
    )

    // 1. Contexte
    const ctx = item(
      'ctx',
      'Contexte',
      m?.tokens !== undefined ? m.percent : undefined,
      m?.tokens !== undefined ? `${jetons(m.tokens)}/${jetons(m.window)}` : undefined,
    )

    // 2. Limites : toujours 5 h et 7 j, même sans mesure (affichés « – »)
    const trouve = (kind: string) => m?.limites.find(l => l.kind === kind)
    const l5 = trouve('five_hour')
    const l7 = trouve('seven_day')
    const autres = (m?.limites ?? []).filter(l => l.kind !== 'five_hour' && l.kind !== 'seven_day')
    const limites = [
      item('l5', '5 h', l5?.percentUsed, l5 && `↻ ${heureReset(l5.resetsAt, false)}`),
      item('l7', '7 j', l7?.percentUsed, l7 && `↻ ${heureReset(l7.resetsAt, true)}`),
      ...autres.map(l => item(l.kind, NOMS[l.kind] ?? l.kind, l.percentUsed)),
    ]

    // 3. Cache
    const c = m?.cache
    const reste = c?.expiresAt !== undefined ? c.expiresAt - now : 0
    const chaud = c !== undefined && c.isWarm && reste > 0
    const cache = chaud ? (
      <Box key="cache" gap="xs" alignItems="center">
        <Text size="footnote">cache chaud</Text>
        <Text size="footnote" tabular color={reste < 60_000 ? 'warning' : 'success'}>
          {compteARebours(reste)}
        </Text>
      </Box>
    ) : (
      <Box key="cache" gap="xs" alignItems="center">
        <Text size="footnote">cache froid</Text>
      </Box>
    )

    const tiret = (cle: string) => (
      <Text key={cle} size="footnote" dimColor>-</Text>
    )

    return (
      <Box gap="sm" alignItems="center" justifyContent="space-between">
        <Box gap="sm" alignItems="center" flexWrap="wrap" flexShrink={1}>
          {ctx}
          {tiret('t1')}
          {limites[0]}
          {tiret('t2')}
          {limites[1]}
          {limites.slice(2).flatMap((x, i) => [tiret(`t${i + 3}`), x])}
          {tiret('tc')}
          {cache}
        </Box>
        <Box gap="xs" alignItems="center">
          {peutAnnuler && !occupe && (
            <Button key="annuler" onPress={() => annuler($)}>
              Annuler
            </Button>
          )}
          <Button key="master" onPress={() => masterPrompt($)}>
            {occupe ? 'Réécriture…' : 'Master prompt'}
          </Button>
        </Box>
      </Box>
    )
  })
}
