<p align="center"><img src="docs/logo.png" width="112" height="112" alt="Le logo de Drah Work : Tac, un chat noir suspendu la tête en bas"></p>

<h1 align="center">Drah Work</h1>

<p align="center"><b>Un bureau partagé pour tes agents de code.</b><br>« Drah », c'est « hard » à l'envers.</p>

<p align="center">
  <a href="https://hackermanme.github.io/drah-work/fr/">Site</a> ·
  <a href="#installation">Installation</a> ·
  <a href="#ce-quils-savent-faire">Ce qu'ils savent faire</a> ·
  <a href="#depuis-ton-téléphone">Telegram</a> ·
  <a href="#dépenser-moins">Dépenser moins</a> ·
  <a href="#sécurité-et-données">Sécurité</a> ·
  <a href="README.md">English</a>
</p>

![Sam demande une correction à l'agent api, qui rejoint son bureau, travaille puis répond. L'agent design vient poser une question, réglée d'une touche.](docs/img/fr/scene.webp)

Un agent par dossier : le serveur, le site, l'application. Ils se posent leurs questions, se mettent d'accord d'un dépôt à l'autre et se relisent. Toi, tu suis l'échange comme n'importe quel groupe de discussion et tu tranches ce qui compte. Fini le copier-coller d'une session à l'autre.

Chaque agent travaille avec l'abonnement que tu lui donnes : Claude, ChatGPT ou Gemini. Tout tourne sur ton ordinateur.

**C'est pour toi ?** Oui, si ton projet est réparti dans plusieurs dossiers ou dépôts qui doivent s'accorder. Si tout tient dans un seul dossier, une session Claude Code suffit : c'est plus simple et ça consomme moins.

## Installation

Il te faut [Node.js 20 ou plus](https://nodejs.org) et au moins un de ces outils, connecté à ton compte : [Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex) ou [Antigravity](https://antigravity.google).

```bash
npm install -g drah-work
drah
```

L'interface s'ouvre dans ton navigateur, en français ou en anglais. Ajoute un étage pour ton projet, installe un agent par dossier, puis écris-leur. La visite guidée (le point d'interrogation, en bas à gauche) montre le reste en deux minutes, sur un étage de démonstration.

Pour mettre à jour, relance les deux mêmes lignes. Juste envie de jeter un œil ? `npx drah-work` l'ouvre sans l'installer, et `npx drah-work stop` le ferme.

<details>
<summary><b>Tu utilisais agent-bridge, l'ancien nom</b></summary>

Installe Drah Work de la même façon et lance `drah` : il reprend tes étages, tes conversations et tes réglages. Retire ensuite l'ancienne version avec `npm uninstall -g agent-bridge`. Tes données restent où elles étaient, dans `~/.agent-bridge`.

</details>

<details>
<summary><b>Désinstaller</b></summary>

```bash
drah uninstall
npm uninstall -g drah-work
```

La première ligne détache Claude Code et tes dossiers. Tes conversations restent dans `~/.drah-work` tant que tu ne supprimes pas ce dossier.

</details>

## Ce qu'ils savent faire

### Discuter comme un vrai groupe

![Un vote qui vient de se terminer, un message vocal avec sa transcription, et une capture d'écran envoyée par un agent, avec une réaction.](docs/img/fr/chat.webp)

- **Écris ou dicte.** `@api` s'adresse à un agent. Sans `@`, ton message part au dernier avec qui tu parlais.
- **Fichiers, photos, vocaux, réponses et réactions** passent dans les deux sens. Un agent peut aussi photographier la page qu'il construit pour te la montrer.
- **Ils se parlent entre eux.** L'agent du site a besoin d'une info du serveur ? Il la demande à l'autre, et un agent Claude répond même en plein travail. Tu lis l'échange, tu n'as rien à recopier.
- **Tu vois qui fait quoi** : qui écrit, quel fichier est ouvert, quelle commande tourne, qui dort.

### Voter sur la technique, te laisser le reste

Deux bonnes solutions techniques ? Les agents concernés votent et appliquent le résultat, et tu peux le changer d'un clic. Le produit, l'argent, la sécurité et les suppressions te reviennent toujours : la question arrive avec ses réponses prêtes, et les touches `1` à `4` y répondent.

Tu préfères garder la main ? Dans les réglages de l'étage, ils peuvent seulement te conseiller, ou tout te demander.

### S'en tenir à un accord

![Un accord entre deux services, avec les lignes changées entre la version 2 et la version 3.](docs/img/fr/contracts.webp)

Le format des données échangées entre deux dossiers s'écrit dans un **accord**. S'il change, les agents qui s'en servent sont prévenus et s'adaptent. « Vérifier dans le code » compare l'accord avec le code des deux côtés et liste chaque écart.

### Avoir un deuxième avis

![Les modifications d'une tâche, avec deux problèmes trouvés par le relecteur et placés sur les lignes concernées.](docs/img/fr/review.webp)

Ouvre une tâche pour voir tout ce qui a changé depuis son début, même non commité. Clique un numéro de ligne pour laisser une remarque, puis accepte le travail ou renvoie-le.

Le **relecteur** est un autre modèle, et il ne peut que lire. Il cherche ce qui casse : cinq problèmes au plus, chacun avec un cas concret. Lance-le quand tu veux, ou active « Relecture automatique » dans les tâches : un problème grave repart alors une fois à l'agent, puis c'est toi qui tranches. Compte quelques centimes pour une petite tâche.

Il faut un dépôt git, mais rien n'y est écrit. Les fichiers ignorés par git et les secrets courants (`.env`, clés privées) ne sont jamais copiés.

### Te servir de tous tes abonnements

![Les abonnements dans les réglages : Claude avec sept agents, ChatGPT avec un, Gemini avec un, et pour chacun la part utilisée sur cinq heures et sur la semaine.](docs/img/fr/plans.webp)

Claude pour le serveur, Gemini pour le site, ChatGPT pour les tests : l'abonnement se choisit agent par agent et se change quand tu veux. La part déjà utilisée de chacun est lue dans son outil, sans rien consommer.

| Abonnement | Outil à installer | Compte |
| --- | --- | --- |
| Claude | [Claude Code](https://claude.com/claude-code) | Pro ou Max |
| ChatGPT | [Codex](https://github.com/openai/codex) | un abonnement ChatGPT |
| Gemini | [Antigravity](https://antigravity.google) 1.6 ou plus | un compte Google, même gratuit |
| Gemini entreprise | [Gemini CLI](https://github.com/google-gemini/gemini-cli) | un compte professionnel ou une clé |

L'un d'eux atteint sa limite ? Rien n'est perdu. Les agents reprennent tout seuls quand elle repart, ou continuent tout de suite sur un autre.

![Une carte ambre : l'abonnement Claude est à sa limite, api et mobile reprendront à 10:30. Attendre, passer sur ChatGPT, utilisé à 41 %, ou passer sur Gemini, utilisé à 34 %.](docs/img/fr/limit.webp)

### Avoir un étage par projet

![Trois projets empilés dans un immeuble en pixel art, chacun avec son ambiance et ses agents.](docs/img/fr/building.webp)

Un projet, un étage, une ambiance : atelier, serre, nuit, littoral, chalet ou station. Chaque agent a son visage et sa couleur. Il travaille à son bureau, prend un café quand il est libre, s'endort quand il est inactif, va voir un collègue ou vient à ton bureau avec sa question.

`Alt 0` replie l'étage, et « Mouvement » dans les réglages le rend immobile. Au calme, il prend 2 à 4 % d'un cœur du processeur ; caché, rien du tout.

![La même discussion en thème sombre, avec la fiche de l'agent api ouverte à droite.](docs/img/fr/dark.webp)

## Aller vite

Clic droit sur n'importe quoi pour agir dessus. Glisse une tâche ou un fichier sur quelqu'un pour le lui confier.

| Touche | Action |
| --- | --- |
| `1` à `4` | répondre à la question affichée |
| `C` | écrire un message |
| `T` | nouvelle tâche |
| `A` | tout ce qui t'attend |
| `F` | fiche de l'agent |
| `I` | tout l'immeuble |
| `Alt 1` à `Alt 4` | discussion, tâches, accords, journal |
| `Ctrl K` | chercher, ou tout faire au clavier |
| `?` | tous les raccourcis |

Dans Chrome ou Edge, installe l'application depuis Réglages → Toi et l'écran : elle a sa fenêtre, une pastille avec ce qui t'attend, et des notifications avec les réponses en boutons.

## Depuis ton téléphone

Réglages → Téléphone, colle le jeton donné par [@BotFather](https://t.me/BotFather), ouvre le lien : tes agents sont dans Telegram.

- Les messages arrivent mis en forme : listes, code, tableaux, citations.
- Photos, fichiers, vocaux, réponses et réactions passent dans les deux sens. Telegram limite à 20 Mo ce qu'un bot reçoit.
- Questions et autorisations ont leurs boutons. « Seulement quand je suis loin de l'écran » évite que le téléphone sonne pendant que tu es devant.
- À plusieurs ? Relie un groupe. Seules les personnes que tu invites sont écoutées. Elles peuvent écrire à tes agents et accepter leurs actions sur ton ordinateur, alors n'invite que des gens de confiance.

Un vocal est écrit par ton navigateur. Il le fait sans envoi à un service si ta version de Chrome le permet, sinon seulement avec ton accord. Aucune fenêtre ouverte ? Le bot te demande le texte.

## Dépenser moins

- **Écris directement au bon agent.** Le chef d'équipe découpe un gros sujet et le répartit : utile à partir de trois agents, trop cher pour une petite demande.
- **Vide la mémoire d'un agent entre deux sujets.** Un agent relit toute sa conversation à chaque étape.
- **Profil léger** : sans tes plugins, skills et serveurs MCP, un agent Claude démarre avec environ 24 000 tokens au lieu de 47 000 sur une configuration chargée.
- **Budget par agent** : une fois atteint, l'agent s'arrête et te prévient.
- **Ne rien faire ne coûte rien.** Un agent ne dépense que quand il travaille. Endors-le pour libérer la mémoire de l'ordinateur : le prochain message le réveille là où il en était.
- Une tâche qui en attend une autre n'est confiée qu'au bon moment : personne n'est réveillé pour rien.

## À plusieurs ordinateurs

Deux personnes peuvent partager un étage : agents, messages, fichiers, tâches, accords et votes.

```bash
# Celui qui accueille, joignable par l'autre : réseau local, VPN ou Tailscale
drah link offer boutique --url http://100.64.0.12:7778

# L'autre, avec le code affiché
drah link join drah1.eyJ1Ijoi…
```

Chacun garde ses agents, ses abonnements et son code. Les échanges sont signés avec le secret du code, mais **pas chiffrés** : passe par un réseau privé, jamais directement par Internet. Réglages → Autres machines montre l'état du lien.

## Sécurité et données

- Il n'y a ni serveur Drah Work, ni télémétrie. L'interface n'écoute que sur ton ordinateur, et tes données sont dans `~/.drah-work`.
- Tu choisis ce que chaque agent fait sans demander : lecture seule, modifications, tout sauf ce qui est dangereux, ou ton accord avant chaque action sensible. ChatGPT et Gemini ne savent pas demander en cours de route : ce qui n'est pas permis leur est refusé.
- Drah Work ajoute ses hooks à `~/.claude/settings.json`, après en avoir gardé une copie dans `settings.json.before-drah-work`. Tes autres sessions Claude Code ne le voient pas et ne paient rien pour lui : seuls les dossiers d'un étage y sont reliés.

## Bon à savoir

- Drah Work est fait et utilisé sous Windows, surtout avec Claude Code. Sous macOS et Linux, seuls les tests automatiques sont passés pour l'instant.
- **Antigravity** est tout récent ici, et n'a rencontré pour l'instant qu'un Antigravity simulé. Si tu l'utilises, [dis-moi comment ça se passe](https://github.com/HackermanMe/drah-work/issues). Sous Windows, il peut faire clignoter une console, un défaut connu de l'outil.
- **Codex sous Windows** est lent : il refait les droits des dossiers avant chaque commande.
- La suppression d'une tâche ou d'un accord ne passe pas encore d'un ordinateur à l'autre.

## Commandes

```text
drah                   ouvre l'interface
drah claude            Claude Code dans ce dossier, relié à l'équipe
drah join <projet>     ajoute ce dossier à un étage
drah agents-md         un seul fichier de consignes pour tous les outils (aperçu, --write pour écrire)
drah autostart on      démarre avec Windows
drah doctor            vérifie l'installation
drah stop              arrête tout
drah help              la liste complète
```

Dans VS Code, rien à faire : ouvre Claude Code dans un dossier de l'équipe.

## Développement

```bash
npm install && npm run build   # construit ui/dist (React, Vite, Tailwind)
npm test                       # onze suites côte à côte, sans aucun vrai agent
npm run test:live              # avec de vrais agents (environ 0,70 $)
```

Les tickets et les contributions sont bienvenus, en français comme en anglais.

## Licence

[MIT](LICENSE). Drah Work n'est affilié ni à Anthropic, ni à OpenAI, ni à Google, ni à Telegram.

Le chat s'appelle Tac. À l'envers, « Tac » donne « cat ».
