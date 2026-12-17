# barre-saisie

Mod pour **Claude Code** (terminal, application de bureau, VS Code, web) : une barre fixe au-dessus de la zone de saisie.

| Élément | Source de la donnée | Fiabilité |
| --- | --- | --- |
| Contexte (jetons / fenêtre, %) | `session.measure` / `$.session.usage().context` | Exact pour la **dernière réponse** ; ne compte ni la réponse en cours ni ce que tu tapes |
| Limites 5 h et 7 j (% + réinitialisation) | en-têtes de limite renvoyés par l'API à chaque réponse | Exact à la dernière réponse ; vide sans abonnement Pro/Max ou avant la 1re réponse |
| Cache de prompts (actif / expiré + compte à rebours) | `promptCache.expiresAt` = dernière requête + durée de vie (5 min ou 1 h) | **Estimation côté client** : le serveur peut libérer le cache plus tôt |
| Bouton Master Prompt | `$.prompt.read` → `$.model.complete` (Sonnet) → `$.prompt.fill` | Ne soumet jamais rien ; consomme un peu de ton quota |

Une seule ligne compacte : une jauge horizontale par indicateur, qui se remplit avec le %, « – » sans donnée, « cache chaud m:ss » ou « cache froid », bouton « Master prompt » à droite. Couleurs : vert < 60 %, orange 60–85 %, rouge ≥ 85 % (constantes `SEUIL_ORANGE` / `SEUIL_ROUGE`).

## Fichiers

- `.claude-plugin/plugin.json` : carte d'identité du mod (nom, version, description, chemin du contrat de types).
- `hooks/hooks.json` : indique à Claude Code quel module charger (`register.tsx`).
- `hooks/register.tsx` : le code : lecture des mesures, minuteur du compte à rebours, dessin de la barre, Master Prompt et Annuler.
- `types/index.d.ts` : contrat de types de l'état partagé (`$.state`) que le mod conserve.
- `hooks/barre.test.tsx` : tests automatiques (`claude plugin test`).

## Installation (dans toutes tes nouvelles conversations)

Dans un terminal, à l'invite de Claude Code :

```
/plugin install barre-saisie --marketplace dorianjofroix-crypto/barre-de-contexte-et-master-prompt-pour-claude
```

Réponds `y` pour ajouter le marketplace, puis choisis la portée **user** (Entrée) : la barre se charge alors dans chaque nouvelle session de ton ordinateur, y compris l'onglet Code de l'application de bureau.

Depuis un shell :

```bash
claude plugin install barre-saisie --marketplace dorianjofroix-crypto/barre-de-contexte-et-master-prompt-pour-claude
```

Dans l'application de bureau, si `/plugin` ne marche pas : bouton **+** à côté de la zone de saisie → Plugins → Add marketplace avec `dorianjofroix-crypto/barre-de-contexte-et-master-prompt-pour-claude`, puis Add plugin.

Dépôt privé : ton ordinateur doit déjà avoir un accès git à github.com (clé SSH, ou `gh auth login` puis `gh auth setup-git`), l'installation ne demande pas d'identifiants.

Mise à jour après une modification du dépôt :

```bash
claude plugin marketplace update barre-de-contexte
```

## Développement

Charger le mod depuis un dossier local :

```bash
claude --plugin-dir /chemin/vers/barre-de-contexte-et-master-prompt-pour-claude
```

Tests et validation :

```bash
claude plugin validate /chemin/vers/barre-de-contexte-et-master-prompt-pour-claude
```

```bash
claude plugin test /chemin/vers/barre-de-contexte-et-master-prompt-pour-claude
```
