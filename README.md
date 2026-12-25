# Agent Bridge

**Un bureau partagé pour tes agents de code.** Un agent par dossier : le serveur, le site, l'application. Ils se parlent, se mettent d'accord et se relisent. Toi, tu suis la discussion et tu tranches ce qui compte. Fini le copier-coller d'une session à l'autre.

![Sam demande une correction à l'agent api, qui rejoint son bureau, travaille puis répond. L'agent design vient poser une question, réglée d'une touche.](docs/scene.webp)

Chaque agent travaille avec l'abonnement que tu lui donnes : Claude, ChatGPT ou Gemini. Tout tourne sur ton ordinateur.

[Installation](#installation) · [Ce qu'ils savent faire](#ce-quils-savent-faire) · [Aller vite](#aller-vite) · [Telegram](#depuis-ton-téléphone) · [Dépenser moins](#dépenser-moins) · [Plusieurs machines](#à-plusieurs-machines) · [Sécurité](#sécurité-et-données)

## Installation

Il te faut [Node.js 18 ou plus](https://nodejs.org) et au moins un de ces outils, connecté à ton compte : [Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex) ou [Antigravity](https://antigravity.google).

```bash
npm install -g --allow-git=all --allow-scripts=agent-bridge git+https://github.com/HackermanMe/agent-bridge.git
bridge
```

Les deux mêmes lignes servent aussi à mettre à jour.

L'interface s'ouvre dans ton navigateur. Ajoute un étage pour ton projet, installe un agent par dossier, puis écris-leur. La visite guidée (le point d'interrogation en bas à gauche) montre le reste en deux minutes, sur un étage de démonstration.

## Ce qu'ils savent faire

### Discuter comme un vrai groupe

![Un vote terminé, un message vocal avec sa transcription, et une capture d'écran envoyée par un agent, avec une réaction.](docs/discussion.webp)

- **Écris ou dicte.** `@api` s'adresse à un agent ; sans `@`, ton message part au dernier avec qui tu parlais.
- **Fichiers, photos, vocaux, réponses et réactions** passent dans les deux sens. Un agent peut aussi photographier la page qu'il construit pour te la montrer.
- **Ils se parlent entre eux.** L'agent du site a besoin d'une info du serveur ? Il la demande à l'autre ; un agent Claude répond même en plein travail. Tu lis l'échange, tu n'as rien à recopier.
- **Tu vois qui fait quoi** : qui écrit, quel fichier est ouvert, quelle commande tourne, qui dort.

### Voter sur la technique, te laisser le reste

Deux bonnes solutions techniques ? Les agents concernés votent et appliquent le résultat ; tu peux le changer d'un clic. Le produit, l'argent, la sécurité et les suppressions te reviennent toujours : la question arrive avec des réponses prêtes, et les touches `1` à `4` y répondent.

Tu préfères garder la main ? Dans les réglages de l'étage, ils peuvent seulement te conseiller, ou tout te demander.

### S'en tenir à un accord

![Un accord entre deux services, avec les lignes changées entre la version 2 et la version 3.](docs/accords.webp)

Le format des données échangées entre deux dossiers s'écrit dans un **accord**. S'il change, ceux qui s'en servent sont prévenus et s'adaptent. « Vérifier le code » compare l'accord avec le code des deux côtés et liste les écarts.

### Se faire relire

![Les modifications d'une tâche, avec deux problèmes trouvés par le relecteur et placés sur les lignes concernées.](docs/relecture.webp)

Ouvre une tâche pour voir tout ce qui a changé depuis son début, même non commité. Clique un numéro de ligne pour laisser une remarque, puis accepte ou renvoie.

Le **relecteur** est un autre modèle, en lecture seule : il cherche ce qui casse, cinq problèmes au plus, chacun avec un cas concret. Lance-le à la demande, ou active « Relecture automatique » dans les tâches : un problème grave repart alors une fois à l'agent, puis c'est toi qui tranches. Compte quelques centimes pour une petite tâche.

Il faut un dépôt git, mais rien n'y est écrit. Les fichiers ignorés par git et les secrets courants (`.env`, clés privées) ne sont jamais copiés.

### Mélanger tes abonnements

![Réglages des abonnements : Claude avec sept agents, ChatGPT avec un, Gemini avec un, et pour chacun la part utilisée sur cinq heures et sur la semaine.](docs/abonnements.webp)

Claude pour le serveur, Gemini pour le site, ChatGPT pour les tests : l'abonnement se choisit agent par agent et se change quand tu veux. La part déjà utilisée de chacun est lue dans son outil, sans rien consommer.

| Abonnement | Outil à installer | Compte |
| --- | --- | --- |
| Claude | [Claude Code](https://claude.com/claude-code) | Pro ou Max |
| ChatGPT | [Codex](https://github.com/openai/codex) | un abonnement ChatGPT |
| Gemini | [Antigravity](https://antigravity.google) 1.6 ou plus | un compte Google, même gratuit |
| Gemini entreprise | [Gemini CLI](https://github.com/google-gemini/gemini-cli) | un compte professionnel ou une clé |

L'un d'eux atteint sa limite ? Rien n'est perdu : les agents reprennent tout seuls à l'heure dite, ou continuent tout de suite sur un autre.

![Carte ambre : l'abonnement Claude est à sa limite, api et mobile reprendront à 21:00. Attendre, passer sur ChatGPT, utilisé à 41 %, ou passer sur Gemini, utilisé à 34 %.](docs/limite.webp)

### Avoir chacun son étage

![Trois projets empilés dans un immeuble en pixel art, chacun avec son ambiance et ses agents.](docs/immeuble.webp)

Un projet, un étage, une ambiance : atelier, serre, nuit, littoral, chalet ou station. Chaque agent a son visage et sa couleur. Il travaille à son bureau, prend un café quand il est libre, s'endort quand il est inactif, va voir un collègue ou vient à ton bureau avec sa question.

L'étage se replie avec `Alt 0`, et « Mouvement » dans les réglages le rend immobile. Au calme, il prend 2 à 4 % d'un cœur du processeur ; caché, rien du tout.

![La même discussion en thème sombre, avec la fiche de l'agent api ouverte à droite.](docs/sombre.webp)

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
| `Ctrl K` | chercher et tout faire au clavier |
| `?` | tous les raccourcis |

Dans Chrome ou Edge, installe l'application depuis Réglages → Toi et l'écran : elle a sa fenêtre, une pastille avec ce qui t'attend, et des notifications avec les réponses en boutons.

## Depuis ton téléphone

Réglages → Téléphone, colle le jeton donné par [@BotFather](https://t.me/BotFather), ouvre le lien : tes agents sont dans Telegram.

- Les messages arrivent mis en forme : listes, code, tableaux, citations.
- Photos, fichiers, vocaux, réponses et réactions passent dans les deux sens. Telegram limite à 20 Mo ce qu'un bot reçoit.
- Questions et autorisations ont leurs boutons. « Seulement quand je suis loin de l'écran » évite que le téléphone sonne pendant que tu es devant.
- À plusieurs, relie un groupe. Seules les personnes que tu invites sont écoutées : elles peuvent écrire à tes agents et accepter leurs actions sur ta machine, alors n'invite que des gens de confiance.

Un vocal est écrit par ton navigateur, sans envoi à un service si ta version de Chrome le permet, sinon seulement avec ton accord. Aucune fenêtre ouverte ? Le bot te demande le texte.

## Dépenser moins

- **Écris directement à la bonne personne.** Le chef d'équipe découpe un gros sujet et le répartit : utile à partir de trois agents, trop cher pour une petite demande.
- **Vide la mémoire entre deux sujets.** Un agent relit toute sa conversation à chaque étape.
- **Profil léger** : sans tes plugins, skills et serveurs MCP, un agent Claude démarre avec environ 24 000 tokens au lieu de 47 000 sur une configuration chargée.
- **Budget par agent** : une fois atteint, il s'arrête et te prévient.
- **Au repos, rien ne coûte.** Un agent ne dépense que quand il travaille. Endors-le pour libérer la mémoire de l'ordinateur : le prochain message le réveille là où il en était.
- Une tâche qui en attend une autre n'est livrée qu'au bon moment : personne n'est réveillé pour rien.

## À plusieurs machines

Deux personnes peuvent partager un étage : agents, messages, fichiers, tâches, accords et votes.

```bash
# Celui qui accueille, joignable par l'autre : réseau local, VPN ou Tailscale
bridge link offer boutique --url http://100.64.0.12:7778

# L'autre, avec le code affiché
bridge link join bridge1.eyJ1Ijoi…
```

Chacun garde ses agents, ses abonnements et son code. Les échanges sont signés avec le secret du code, mais **pas chiffrés** : passe par un réseau privé, jamais par Internet. Réglages → Autres machines montre l'état du lien.

## Sécurité et données

- L'interface n'écoute que sur ton ordinateur. Les données sont dans `~/.agent-bridge`.
- Tu choisis ce que chaque agent fait sans demander : lecture seule, modifications, tout sauf ce qui est dangereux, ou chaque action sensible soumise à ton accord. ChatGPT et Gemini ne savent pas demander en cours de route : ce qui n'est pas permis leur est refusé.
- Tes autres sessions Claude Code ne voient pas Agent Bridge et ne paient rien pour lui : seuls les dossiers d'un étage y sont reliés.

## Bon à savoir

- **Codex sous Windows** est lent : il refait les droits des dossiers avant chaque commande.
- **Antigravity sous Windows** peut faire clignoter une console, un défaut connu de l'outil.
- Les suppressions de tâches et d'accords ne traversent pas encore d'une machine à l'autre.

## Commandes

```text
bridge                   ouvre l'interface
bridge claude            Claude Code dans ce dossier, relié à l'équipe
bridge join <projet>     ajoute ce dossier à un étage
bridge agents-md         un seul fichier de consignes pour tous les outils (aperçu, --write pour écrire)
bridge autostart on      démarre avec Windows
bridge doctor            vérifie l'installation
bridge stop              arrête tout
bridge help              la liste complète
```

Dans VS Code, rien à faire : ouvre Claude Code dans un dossier de l'équipe.

## Développement

```bash
npm run build      # construit ui/dist (React, Vite, Tailwind)
npm test           # neuf suites en parallèle, sans aucun vrai agent
npm run test:live  # avec de vrais agents (environ 0,7 $)
```
