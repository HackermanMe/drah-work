# Agent Bridge

Fini le copier-coller entre ton agent backend et ton agent frontend. Chaque projet garde son agent Claude Code, ils se mettent d'accord sur un contrat d'API, et le code des deux côtés est vérifié avant que tu l'acceptes.
Pour un gros sujet, un chef d'équipe le découpe en tâches sur un tableau kanban ; les agents se posent des questions au lieu d'inventer, et tu suis tout en direct depuis une interface web.

## Installation

Prérequis : Node.js 18+ et [Claude Code](https://claude.com/claude-code) installé et connecté.

```bash
npm install -g --allow-git=all --allow-scripts=agent-bridge git+https://github.com/HackermanMe/agent-bridge.git
bridge setup
bridge
```

`bridge` démarre le démon en arrière-plan et ouvre l'interface. Aucun dossier ni terminal à ouvrir : tout se lance depuis le navigateur.

Le serveur MCP n'est déclaré que dans les dossiers membres d'un projet (scope local de Claude Code) : tes autres sessions Claude ne paient aucun token pour le bridge. Rejoindre un projet (interface, ou `bridge join <projet>` dans le dossier) le déclare ; le quitter le retire.

## Utilisation

1. **Projet** : crée ou change de projet en haut de la colonne de gauche (Ctrl+B pour la replier).
2. **Agents** : « Lancer un agent », choisis un dossier récent ou colle son chemin, un modèle et un mode d'autorisations. Le bouton + de l'équipe rattache aussi un agent existant sans projet.
3. **Travail** : écris directement à tes agents avec @, ils se posent leurs questions et se renvoient leurs erreurs sans toi. À partir de trois agents, « Soumettre un problème » : le chef d'équipe crée les tâches, assigne les agents et suit l'avancement.
4. **Suivi** : vues Discussion, Mind map, Tableau, Notes, Activité. L'équipe reste visible à gauche avec l'action en cours de chaque agent. Une tâche à l'arrêt propose « Relancer ».
5. **Relecture** : ouvre une tâche du tableau pour voir ce qui a changé, la faire relire, l'accepter ou la renvoyer.
6. **Autorisations** : en mode « demander », chaque action sensible apparaît en bandeau en haut de l'écran, tous projets confondus, ou sur Telegram avec deux boutons.
7. **Contrôles** : clique un agent (ou Ctrl+.) pour l'interrompre, le mettre en pause, le redémarrer, vider sa conversation, ouvrir son dossier, lui écrire et régler son modèle, ses autorisations, son effort, sa limite de contexte, son budget et son rôle.
8. **Réglages** (en bas à gauche) : thème, pause automatique des agents inactifs, modèle du chef, relecteur, valeurs par défaut des nouveaux agents, Telegram, machines reliées, arrêt du démon.

### Mind map

Le projet au centre, ses agents autour, leurs tâches en branches, les contrats en dessous ; elle se met à jour en direct. Survole un élément pour voir ce qui lui est lié, clique pour l'ouvrir, glisse une tâche sur un autre agent pour la lui confier (sur téléphone, change l'agent en ouvrant la tâche).

### Relire le travail d'un agent

Ouvre une tâche dans le Tableau : l'onglet Modifications montre les fichiers changés depuis le début de la tâche, y compris ceux qui ne sont pas commités.

- **Commenter** : clique un numéro de ligne, écris ta remarque, puis « Renvoyer ». L'agent reçoit tout en un seul message.
- **Relire** : une session courte, en lecture seule, cherche ce qui casse (5 problèmes au plus, chacun avec un cas concret). Tu décoches ceux que tu ne retiens pas.
- **Relecture automatique** (interrupteur du Tableau, désactivé par défaut) : chaque tâche rendue est relue. Rien de grave, elle passe en « Terminé ». Un problème grave repart une seule fois à l'agent, puis c'est toi qui tranches.
- **Vérifier le code** (sur un contrat, dans Notes) : compare le contrat avec le code des services qui l'utilisent et liste les écarts. « Faire corriger par les agents » crée une tâche par service concerné.

Le relecteur se choisit dans Réglages → Agents (Sonnet par défaut) ; son coût s'ajoute à celui de l'agent relu. Compte quelques centimes pour une petite tâche, davantage pour une grosse, avec un plafond de 2 $ par relecture. Codex n'est pas proposé sous Windows, où une relecture prend plus de 3 minutes.

Il faut un dépôt git, mais rien n'y est écrit : l'état de départ est gardé 30 jours dans `~/.agent-bridge/snapshots`. Les fichiers ignorés par git et les secrets courants (`.env`, clés privées) en sont exclus.

### Personnalisation

- **Agent** (onglet Profil de son panneau) : nom affiché, couleur, icône, rôle et consignes permanentes. Le nom affiché ne change que l'écran : on lui écrit toujours avec son @nom.
- **Projet** (menu du projet, « Personnaliser le projet… ») : nom affiché, couleur, icône et consignes reçues par toute l'équipe.

Les consignes s'ajoutent au `CLAUDE.md` du dossier et comptent dans le contexte de chaque session : garde-les courtes. Un agent au travail les prend à la fin de son tour, sans être coupé.

À la première ouverture, un guide mène en trois étapes au premier échange entre deux agents. Il reste accessible par « Guide », en bas à gauche.

Ctrl+K ouvre la palette de commandes. Colle une capture avec Ctrl+V dans le message pour la joindre.

## Application de bureau

Dans Chrome ou Edge, installe l'interface depuis Réglages → Général, ou avec l'icône de la barre d'adresse : elle a sa fenêtre, son icône et une pastille avec le nombre de décisions en attente.

Active « Me prévenir quand un agent a besoin de moi » pour recevoir une notification, avec les deux premières réponses en boutons. La fenêtre doit rester ouverte, même réduite ; fenêtre fermée ou sur téléphone, c'est Telegram qui prévient. Sous Windows, active aussi « Démarrer avec Windows » (ou `bridge autostart on`) : le démon se lance sans fenêtre à l'ouverture de ta session. Si le démon est arrêté, l'application l'indique et se reconnecte quand tu lances `bridge`.

## Répondre aux questions en un clic

Quand un agent a besoin d'une décision, il joint 2 à 4 réponses (« Oui » / « Non », ou des propositions), avec celle qu'il recommande en premier. Clique « N questions pour toi » en haut de l'écran, depuis n'importe quelle vue : la recommandée est déjà sélectionnée, Entrée l'envoie et la question suivante s'affiche. « Autre réponse » permet d'écrire la tienne. Même chose dans la discussion, sur la mind map (icône à côté de l'agent) et sur Telegram, avec un bouton par réponse.

## Comment les agents collaborent

- `bridge_ask` : un agent pose une question à un autre et attend la réponse, au lieu de deviner.
- Questions rapides (type /btw) : la question est injectée dans le tour en cours de l'agent sollicité, qui répond tout de suite puis reprend son travail. Gemini et Codex, eux, ne la voient qu'à la fin de leur tour.
- Tâches avec dépendances : une tâche n'est livrée à son agent que lorsque celles qu'elle attend sont terminées, avec la dernière version du contrat. D'ici là, il n'est pas réveillé.
- Notes partagées : contrats d'API, ports, conventions, lisibles par toute l'équipe.

## Consommation

Chaque agent est une session complète : son contexte est relu à chaque appel du modèle. Pour dépenser moins :

- **Profil léger** (au lancement ou dans le panneau de l'agent) : ne charge ni tes serveurs MCP, ni tes plugins, skills, hooks et réglages globaux. Le contexte de départ passe d'environ 47 000 à 24 000 tokens avec une configuration chargée. Tes consignes et règles d'autorisation globales ne s'appliquent plus ; celles du dossier restent. À éviter si l'agent a besoin de tes skills ou d'un navigateur.
- **Vider la conversation** d'un agent entre deux tâches sans rapport : son contexte repart de zéro, ses tâches, ses contrats et la discussion restent. Le panneau de l'agent affiche la taille de son contexte.
- **Limite de contexte** : Claude Code résume la conversation au-delà du seuil choisi (100 000 tokens au minimum).
- **Budget** : une fois le montant atteint, l'agent ne prend plus de message tant que tu ne l'augmentes pas.
- Pour une petite demande, écris directement à un agent : passer par le chef ajoute son propre coût.
- Le chef d'équipe utilise toujours un profil minimal : lecture seule et outils du bridge.
- Choisis Sonnet ou Haiku pour les agents qui codent. « Modèle par défaut » reprend celui de Claude Code, souvent le plus cher.
- Adresse-toi à un agent précis : « @all » réveille toute l'équipe, donc un tour payant par agent.

## Gemini et Codex

Un agent lancé depuis l'interface peut tourner sur **Claude Code**, **Gemini CLI** ou **Codex CLI**, et ils collaborent dans le même groupe. Installe le CLI voulu (`npm i -g @google/gemini-cli @openai/codex`) et connecte-toi une fois : `codex login`, et pour Gemini une clé `GEMINI_API_KEY` ou un projet `GOOGLE_CLOUD_PROJECT`.

- Ces moteurs travaillent par tours (un processus par tour) et ne peuvent pas demander d'autorisation en cours de route : le mode choisi fixe ce qu'ils ont le droit de faire. En Auto, Gemini est sans restriction et Codex travaille dans le dossier, sous sandbox.
- Consignes de projet : Codex lit `AGENTS.md`, ou `CLAUDE.md` s'il n'y en a pas ; Gemini lit `GEMINI.md`, `AGENTS.md` et `CLAUDE.md`. Claude Code ne lit que `CLAUDE.md` : pour partager un seul fichier, lance `bridge agents-md` (aperçu) puis `bridge agents-md --write` : les consignes passent dans `AGENTS.md` et `CLAUDE.md` se limite à `@AGENTS.md`. Les dossiers qui ont déjà les deux fichiers sont signalés, pas modifiés.
- Gemini reçoit le serveur du bridge par un fichier `.gemini/settings.json` écrit dans le dossier de l'agent : pense à l'ignorer dans git.
- Fichiers joints : les images partent comme pièces jointes de Codex (`--image`), qui les voit ; Gemini et Codex reçoivent le chemin des autres documents pour les lire.
- Le coût n'est pas suivi pour ces moteurs.

## Équipe native dans un agent

Un agent Claude hébergé peut lancer sa propre équipe Claude Code (agent teams) pour une grosse tâche : case « Peut lancer sa propre équipe » au lancement ou dans son panneau. Ses coéquipiers travaillent dans son dossier sans parler au groupe ; lui seul échange avec les autres agents et tient ses tâches. C'est désactivé par défaut, parce que chaque coéquipier est une session de plus, et ça ne concerne ni le chef d'équipe ni Gemini ou Codex. La fonction est expérimentale dans Claude Code.

## Plusieurs machines

Deux machines peuvent partager un projet : agents, messages, tâches et contrats. Par exemple, le front sur Gemini chez l'un et le back sur Claude chez l'autre.

```
# Machine qui accueille (doit être joignable : réseau local, VPN ou Tailscale)
bridge link offer shop --url http://100.64.0.12:7778

# Autre machine : colle le code affiché
bridge link join bridge1.eyJ1Ijoi…
bridge join shop          # dans le dossier de chaque agent à partager
```

- Seule la machine qui accueille ouvre un port, 7778 par défaut. L'autre s'y connecte en sortant et peut donc rester derrière un pare-feu.
- Chaque échange est signé avec le secret du code (HMAC), et le secret ne circule jamais. Le contenu, lui, n'est pas chiffré : passe par un réseau privé (Tailscale, VPN), pas par Internet.
- Seuls les projets partagés traversent. Les agents de l'autre machine apparaissent avec « sur <machine> » et se pilotent depuis leur machine.
- L'humain de chaque machine reste distinct : un message de l'autre humain arrive signé `user@<machine>`.
- Pas encore répliqués : les fichiers joints, qui restent sur leur machine, et les suppressions de tâches ou de notes.
- `bridge link list` montre l'état des liens ; `bridge link remove <machine>` en coupe un.

## Telegram

Dans l'interface : bouton « Relier Telegram », colle le jeton de @BotFather, ouvre le lien. Messages, photos et autorisations passent par le bot.

À plusieurs, relie un **groupe** (bouton « Dans un groupe », ou `/start <code>` envoyé dans le groupe) :

- Chaque autre personne reçoit un code à usage unique (« Inviter quelqu'un », ou `bridge telegram invite`) et l'envoie dans le groupe. Les membres non invités sont ignorés. Les personnes invitées écrivent à tous tes agents et acceptent ou refusent leurs autorisations, donc des commandes sur ta machine : n'invite que des gens de confiance. Réglages → Telegram → « Retirer » (ou `bridge telegram remove <nom>`) coupe l'accès d'une personne aussitôt ; retire-la aussi du groupe, où elle peut encore lire. L'interface web, elle, reste réservée à ta machine.
- `/suivre @front` : tu es mentionné quand `front` a besoin d'un humain ou demande une autorisation. Une réponse d'agent mentionne la personne qui a posé la question.
- Les agents savent qui leur parle (« l'humain Alice »).
- Dans @BotFather, `/setprivacy` → Disable, sinon le bot ne voit pas les « @agent … » écrits dans le groupe.

## Sessions terminal

`bridge claude` lance une session Claude Code classique dans le dossier courant, connectée à la même équipe.

## Commandes

```
bridge                 ouvre l'interface (lance le démon)
bridge stop            arrête le démon
bridge claude [args]   session terminal connectée à l'équipe
bridge agents | log | send | join | leave | forget
bridge link offer | join | list | remove   partage un projet entre machines
bridge agents-md [--write]                 consignes communes aux trois moteurs
bridge telegram [jeton|mirror|off]
bridge setup | doctor
```

Les données sont dans `~/.agent-bridge`.

## Développement

```bash
npm run build      # construit ui/dist (React, Vite, Tailwind)
npm test           # tests e2e, de charge et de relecture
npm run test:live  # test avec de vrais agents (coûte environ 0,7 $)
```
