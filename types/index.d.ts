/** Une fenêtre de limite d'utilisation telle que l'API la rapporte. */
export type Limite = { kind: string; percentUsed: number; resetsAt?: string }

/** Instantané des mesures lues par la barre (copie de session.measure). */
export type Mesures = {
  /** Jetons d'entrée de la dernière réponse (absent avant la 1re réponse). */
  tokens?: number
  /** Taille de la fenêtre de contexte du modèle, en jetons. */
  window: number
  /** tokens / window en %, entier. */
  percent?: number
  limites: Limite[]
  /** Absent avant la première réponse. */
  cache?: { isWarm: boolean; expiresAt?: number; ttl: '5m' | '1h' }
}

declare module 'claude-code' {
  interface PluginState {
    'barre-saisie': {
      mesures: Shaped<Mesures | null>
      /** Incrémenté chaque seconde tant que le cache est actif, pour redessiner. */
      tick: number
      enCours: boolean
      /** Le texte d'origine, pour pouvoir annuler la réécriture. */
      brouillonAvant: string | null
    }
  }
}
