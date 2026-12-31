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

Chaque agent travaille avec l'outil et le compte que tu as déjà : Claude, ChatGPT, Gemini, Copilot, Cursor, OpenCode… Un seul suffit, et tu peux les mélanger. Tout tourne sur ton ordinateur.

**C'est pour toi ?** Oui, si ton projet est réparti dans plusieurs dossiers ou dépôts qui doivent s'accorder : chaque agent ne garde en tête que le sien. Si tout tient dans un seul dossier, une session de ton outil habituel suffit : c'est plus simple et ça consomme moins.

## Installation

Il te faut [Node.js 20 ou plus](https://nodejs.org) et un agent de code connecté à ton compte : [Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex), [Antigravity](https://antigravity.google) ou [l'un des vingt autres](#te-servir-de-tous-tes-abonnements). Tu n'en as pas ? L'interface te donne la commande qui l'installe, et certains marchent avec un compte gratuit.

```bash
npm install -g drah-work
drah
```

L'interface s'ouvre dans ton navigateur, en français ou en anglais. Ajoute un étage pour ton projet, installe un agent par dossier, puis écris-leur. La visite guidée (le point d'interrogation, en bas à gauche) montre le reste en deux minutes, sur un étage de démonstration.

Il se met ensuite à jour tout seul : quand une nouvelle version sort, il attend que personne ne travaille, l'installe et redémarre en quelques secondes, avec toutes tes conversations là où tu les as laissées. Il n'accepte que les versions dont npm peut prouver qu'elles ont été fabriquées depuis ce dépôt. S'il ne peut pas se remplacer lui-même, selon l'installation, il t'affiche la commande à lancer. Pour couper tout ça : `DRAH_NO_UPDATE=1`.

Juste envie de jeter un œil ? `npx drah-work` l'ouvre sans l'installer, et `npx drah-work stop` le ferme.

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
- **Fichiers, photos, vocaux, réponses et réactions** passent dans les deux sens. Un agent peut aussi photographier la page qu'il construit pour te la montrer. Images, PDF, tableaux, documents et code s'ouvrent en grand dans l'appli, avec zoom.
- **Ils se parlent entre eux.** L'agent du site a besoin d'une info du serveur ? Il la demande à l'autre, et un agent Claude répond même en plein travail. Tu lis l'échange, tu n'as rien à recopier.
- **Tu vois qui fait quoi** : qui écrit, quel fichier est ouvert, quelle commande tourne, qui dort.

### Travailler sur la même tâche, comme une vraie équipe

Mets plusieurs agents sur une tâche : `@web @design Nouvelle page de paiement`. Le premier la mène : il découpe, donne une partie à chacun, vérifie l'ensemble et la termine. Les autres ne se réveillent que pour leur partie.

Architecte, designer d'interface, serveur, interface, tests, sécurité : choisis un **métier** en installant un agent, il reçoit les règles de travail qui vont avec, un modèle et un effort de départ. Tu peux tout modifier.

Deux métiers ont leur moment dans une tâche à plusieurs. L'**architecte** écrit l'accord avant que le travail soit partagé : personne ne commence sans lui. Le **testeur** vérifie l'ensemble à la fin : la tâche ne se termine que s'il ne trouve rien, sinon chaque problème part chez l'auteur du code et il repasse après. Au bout de trois passages, il te demande quoi faire.

**Terminé veut dire vérifié.** Donne à un agent sa commande de vérification (`npm test`, par exemple) : elle tourne quand il ferme une tâche. Elle échoue ? La tâche reste ouverte et l'agent reçoit l'erreur. Le résultat s'affiche sur la tâche, avec ce qu'elle a coûté.

**Un carnet par dossier.** Ce qu'un agent y a appris, une commande, un piège, une convention, l'attend dans sa prochaine conversation. Tu peux le lire et le corriger dans sa fiche.

**Deux agents dans le même dossier ?** Le second reçoit sa propre copie git, ton travail pas encore commité compris. Ce qui est fini circule : un agent qui commence une tâche a déjà ce que les autres ont terminé. Ce qui s'écrit reste chez son auteur : un travail à moitié fait ne casse pas les tests des autres. Avant de rendre sa tâche, chacun reçoit ce qui a été fini entre-temps et relance les tests sur l'ensemble. Deux agents ont changé les mêmes lignes ? Le dernier à finir accorde les deux. Git ne suit pas encore ton dossier ? Drah Work te propose de s'en charger. Il faut git 2.38 ou plus récent.

**Projets exigeants.** Activé pour chaque nouvel étage, et désactivable dans ses réglages. Une tâche ne se ferme qu'une fois contrôlée par Drah Work, sans dépenser un token pour ce contrôle : tes tests passent, les nouveaux échouent sans le changement, aucun n'a été supprimé ni mis de côté. Si l'écran a changé, la page est ouverte sur téléphone et sur ordinateur, en clair et en sombre, et mesurée. Seul ce que la tâche a ajouté est critiqué, jamais ce que ton projet avait déjà, et une image que tu donnes passe avant toutes les règles. Si l'agent n'y arrive pas, c'est toi qui décides. Dans nos propres essais avec un petit modèle, le travail était plus solide et coûtait environ deux fois plus : désactive-le pour un brouillon.

**Tes commits restent les tiens.** Drah Work ne commite rien sans toi : les changements arrivent dans ton dossier. Une tâche terminée te convient ? « Commiter sur ma branche » en fait un commit, avec ses seuls changements. Tu préfères une branche par tâche ? Allume-le dans les réglages de l'étage : `drah-work/api/page-de-paiement` attend ta pull request, et ni ta branche ni tes fichiers n'ont bougé. La vue Branches, à côté des colonnes de tâches, dessine le tout comme un plan de métro : ta branche au milieu, chaque tâche qui en part à la couleur de son agent, et les tâches prêtes à un clic de tes commits.

### Un bureau où il se passe des choses

Demande à un agent comment s'est passée sa journée : il répond sérieusement, d'après le travail qu'il a vraiment fait. Puis il laisse parfois échapper un secret sur un collègue, qui réplique pendant que les autres rient. De temps en temps, une scène part toute seule. Un petit modèle l'écrit en un seul appel, pour une fraction de centime, et les conversations de travail de tes agents n'en voient rien.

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

Il faut un dépôt git, et la relecture n'y écrit rien. Les fichiers ignorés par git et les secrets courants (`.env`, clés privées) ne sont jamais copiés.

### Te servir de tous tes abonnements

![Les abonnements dans les réglages : Claude avec sept agents, ChatGPT avec un, Gemini avec un, et pour chacun la part utilisée sur cinq heures et sur la semaine.](docs/img/fr/plans.webp)

Claude pour le serveur, Gemini pour le site, ChatGPT pour les tests : l'abonnement se choisit agent par agent et se change quand tu veux. La part déjà utilisée est lue dans l'outil quand il la donne, sans rien consommer.

| Abonnement | Outil à installer | Compte |
| --- | --- | --- |
| Claude | [Claude Code](https://claude.com/claude-code) | Pro ou Max |
| ChatGPT | [Codex](https://github.com/openai/codex) | un compte ChatGPT, même gratuit |
| Gemini | [Antigravity](https://antigravity.google) 1.6 ou plus | un compte Google, même gratuit |
| Gemini entreprise | [Gemini CLI](https://github.com/google-gemini/gemini-cli) | un compte professionnel ou une clé |
| Un autre | GitHub Copilot, Cursor, OpenCode, Qwen Code, Kimi Code, Grok Build, Mistral Vibe, Cline, goose, Kiro, Junie, Factory Droid, Auggie, Kilo, Qoder, Devin, CodeBuddy, IBM Bob, Muse Code | celui que tu y utilises déjà |

Le tien n'y est pas ? S'il parle l'[Agent Client Protocol](https://agentclientprotocol.com), donne son nom et la commande qui le lance : Réglages → Abonnements → Un autre agent. Chaque outil garde ta connexion et tes clés : Drah Work ne te les demande pas. GLM, DeepSeek, OpenRouter ou un modèle sur ton ordinateur (Ollama, LM Studio) passent par [OpenCode](https://opencode.ai/docs/providers/), où chaque agent peut avoir son propre modèle. Si tu en as déjà branché un dans Claude Code, tous tes agents Claude s'en servent.

L'un d'eux atteint sa limite ? Rien n'est perdu. Les agents reprennent tout seuls quand elle repart, ou continuent tout de suite sur un autre. Active « continuer avec un autre » dans Réglages → Abonnements et ça se fait tout seul : pratique avec des comptes gratuits, et sans abonnement Claude.

La liste des modèles vient de chaque outil, anciens compris. Chaque modèle n'apparaît qu'une fois, et son effort se règle sur une seule barre. Claude Code est branché sur un autre fournisseur (GLM, Bedrock, une passerelle) ? Ses modèles y sont aussi, et « Un autre modèle… » accepte n'importe quel nom. Si ton compte n'a pas le modèle demandé, l'agent continue avec un autre et te le dit.

Dans Réglages → Agents et modèles, tu choisis le modèle de départ des nouveaux agents, du chef et du relecteur, et les modèles autorisés. Les autres ne servent jamais, même quand un abonnement est épuisé, et les aides que Claude lance dans un agent suivent la même règle. Laisse un outil sur « Tous » et ses nouveaux modèles sont là dès leur sortie. Les outils autres que Claude Code gèrent eux-mêmes les petits modèles qu'ils utilisent de leur côté.

![Une carte ambre : l'abonnement Claude est à sa limite, api et mobile reprendront à 10:30. Attendre, passer sur ChatGPT, utilisé à 41 %, ou passer sur Gemini, utilisé à 34 %.](docs/img/fr/limit.webp)

### Avoir un étage par projet

![Trois projets empilés dans un immeuble en pixel art, chacun avec son ambiance et ses agents.](docs/img/fr/building.webp)

Un projet, un étage, une ambiance : atelier, serre, nuit, littoral, chalet ou station. Chaque agent a son visage et sa couleur. Il travaille à son bureau, prend un café quand il est libre, s'endort quand il est inactif, va voir un collègue ou vient à ton bureau avec sa question.

`Alt 0` replie l'étage, et « Mouvement » dans les réglages le rend immobile. Au calme, il prend 2 à 4 % d'un cœur du processeur ; caché, rien du tout.

Les jours de fête, l'étage se décore et les agents libres jouent le jeu : Noël, le Nouvel An avec son compte à rebours et ses confettis à minuit, la Saint-Valentin, Halloween, et la fête de l'indépendance du Togo. « Fêtes », dans les réglages, les montre tout de suite ou les coupe. Pour ajouter la fête nationale de ton pays, remplis une fiche dans [pays.ts](ui/src/office/pays.ts) : une date, un drapeau, des couleurs.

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
- **Regarde ce qu'une tâche a coûté** : ses tours, son temps, ses tokens, et son prix quand l'outil le donne, écrits sur la tâche.
- **Une conversation neuve par sujet.** Un agent relit toute sa conversation à chaque étape. Quand une tâche n'a rien à voir avec la précédente, il repart à neuf tout seul, avec son carnet.
- **Un seul agent pour une petite tâche.** Une équipe travaille en parallèle et chacun reste dans son code : ça fait gagner du temps sur les grosses tâches, pas des tokens. Pour un petit changement, un seul agent coûte moins cher.
- **Profil léger**, actif pour les nouveaux agents : sans tes plugins, skills et serveurs MCP, un agent Claude démarre avec environ 20 000 tokens au lieu de 45 000 sur une configuration chargée. Coupe-le pour un agent qui a besoin d'un de tes skills.
- **Une mémoire qui reste courte.** Au-delà de 150 000 tokens, un agent résume sa conversation. La limite se change, mais trop basse elle coûte plus cher : chaque résumé se paie.
- **La vérification ne coûte rien quand elle réussit** : c'est ton ordinateur qui lance les tests, pas l'agent. Seule une erreur lui revient.
- **Peu de messages.** Un message ne réveille que ceux qui ont quelque chose à faire. Les autres le lisent à leur prochain tour.
- **Budget par agent** : une fois atteint, l'agent s'arrête et te prévient.
- **Ne rien faire ne coûte rien.** Un agent ne dépense que quand il travaille. Endors-le pour libérer la mémoire de l'ordinateur : le prochain message le réveille là où il en était.
- Une tâche qui en attend une autre n'est confiée qu'au bon moment : personne n'est réveillé pour rien.

## À plusieurs ordinateurs

Deux personnes peuvent partager un étage : agents, messages, fichiers, tâches, accords et votes.

Réglages → Autres machines : l'un crée un code d'invitation, l'autre le colle. Les deux doivent pouvoir se joindre : même réseau local, VPN ou Tailscale. Dans un terminal, c'est `drah link offer` et `drah link join`.

L'autre personne est assise à côté de toi à l'étage, et vous pouvez vous écrire. Ses demandes n'arrivent pas directement à tes agents : chacune attend ton accord, et tu peux tout accepter de sa part pendant une heure, ou pour de bon dans les réglages. Cette protection vaut pour l'ordinateur où elle est installée : il vous faut donc à tous les deux la version 5.1.0 ou une plus récente. Retire la liaison d'un côté, elle se ferme des deux.

**Essayer l'appli de l'autre.** Ton site tourne ici, l'API tourne chez ton ami ? Dans Réglages → Autres machines, « Partager un port » ouvre un de tes serveurs à cette seule machine, dans la liaison chiffrée. L'autre clique sur « Ouvrir ici » et s'en sert sur `localhost`, comme si tout tournait chez lui. Partage autant de ports qu'il t'en faut, jusqu'à 20 dans chaque sens, et arrête quand tu veux. Un agent peut aussi demander un port : rien ne s'ouvre sans ton accord.

Chacun garde ses agents, ses abonnements et son code. Tous les échanges sont chiffrés (AES-256-GCM) et signés avec le secret du code, même sur ton réseau local : envoie-le en privé. Les liaisons faites avec une ancienne version, qui ne chiffrait pas, sont refusées : refais un code.

## Sécurité et données

- Il n'y a ni serveur Drah Work, ni télémétrie. L'interface n'écoute que sur ton ordinateur, et tes données sont dans `~/.drah-work`.
- Tu choisis ce que chaque agent fait sans demander : lecture seule, modifications, tout sauf ce qui est dangereux, ou ton accord avant chaque action sensible. ChatGPT et Gemini ne savent pas demander en cours de route : ce qui n'est pas permis leur est refusé. Les autres te demandent.
- Drah Work ajoute ses hooks à `~/.claude/settings.json`, après en avoir gardé une copie dans `settings.json.before-drah-work`. Tes autres sessions Claude Code ne le voient pas et ne paient rien pour lui : seuls les dossiers d'un étage y sont reliés.

## Bon à savoir

- Drah Work est fait et utilisé sous Windows, surtout avec Claude Code. Sous macOS et Linux, seuls les tests automatiques sont passés pour l'instant.
- **Antigravity** est tout récent ici, et n'a servi pour l'instant que sous Windows. Si tu l'utilises, [dis-moi comment ça se passe](https://github.com/HackermanMe/drah-work/issues). Sous Windows, il peut faire clignoter une console, un défaut connu de l'outil.
- **Codex sous Windows** est lent : il refait les droits des dossiers avant chaque commande.
- **Copilot, Cursor, OpenCode et les autres** passent par un protocole commun. C'est neuf : la liaison est testée avec un agent simulé, pas encore avec chacun d'eux en vrai. Le tien coince ? [Dis-le-moi](https://github.com/HackermanMe/drah-work/issues).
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
npm test                       # toutes les suites côte à côte, sans aucun vrai agent
npm run test:live              # avec de vrais agents (environ 0,70 $)
```

Les tickets et les contributions sont bienvenus, en français comme en anglais.

## Licence

[MIT](LICENSE). Drah Work n'est affilié ni à Anthropic, ni à OpenAI, ni à Google, ni à Telegram, ni à aucun éditeur des outils cités.

Le chat s'appelle Tac. À l'envers, « Tac » donne « cat ».
