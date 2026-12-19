# Agent Bridge

Une équipe d'agents Claude Code, un par projet ou microservice, pilotée depuis une interface web.
Tu soumets un problème, un chef d'équipe (Opus) le découpe en tâches sur un tableau kanban, les agents se les répartissent, se posent des questions au lieu d'inventer, et tu regardes tout en direct.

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

1. **Projet** : crée un projet dans la colonne de gauche (Ctrl+B pour la replier).
2. **Agents** : « Lancer un agent », choisis un dossier récent ou colle son chemin, un modèle et un mode d'autorisations.
3. **Problème** : « Soumettre un problème ». Le chef d'équipe crée les tâches, assigne les agents et suit l'avancement.
4. **Suivi** : onglets Discussion, Tableau, Notes, Activité ; panneau Équipe à droite (Ctrl+.) avec l'action en cours de chaque agent.
5. **Autorisations** : en mode « demander », chaque action sensible apparaît dans le panneau Équipe, ou sur Telegram avec deux boutons.

Ctrl+K ouvre la palette de commandes. Colle une capture avec Ctrl+V dans le message pour la joindre.

## Comment les agents collaborent

- `bridge_ask` : un agent pose une question à un autre et attend la réponse, au lieu de deviner.
- Questions rapides (type /btw) : la question est injectée dans le tour en cours de l'agent sollicité, qui répond tout de suite puis reprend son travail.
- Tâches avec dépendances : quand une tâche est terminée, les agents qui l'attendaient sont prévenus.
- Notes partagées : contrats d'API, ports, conventions, lisibles par toute l'équipe.

## Gemini et Codex

Un agent lancé depuis l'interface peut tourner sur **Claude Code**, **Gemini CLI** ou **Codex CLI**, et ils collaborent dans le même groupe. Installe le CLI voulu (`npm i -g @google/gemini-cli @openai/codex`) et connecte-toi une fois : `codex login`, et pour Gemini une clé `GEMINI_API_KEY` ou un projet `GOOGLE_CLOUD_PROJECT`.

- Ces moteurs travaillent par tours (un processus par tour) et ne peuvent pas demander d'autorisation en cours de route : le mode choisi fixe ce qu'ils ont le droit de faire. En Auto, Gemini est sans restriction et Codex travaille dans le dossier, sous sandbox.
- Consignes de projet : Codex lit `AGENTS.md`, ou `CLAUDE.md` s'il n'y en a pas ; Gemini lit `GEMINI.md`, `AGENTS.md` et `CLAUDE.md`. Claude Code ne lit que `CLAUDE.md` : pour partager un seul fichier, lance `bridge agents-md` (aperçu) puis `bridge agents-md --write` : les consignes passent dans `AGENTS.md` et `CLAUDE.md` se limite à `@AGENTS.md`. Les dossiers qui ont déjà les deux fichiers sont signalés, pas modifiés.
- Gemini reçoit le serveur du bridge par un fichier `.gemini/settings.json` écrit dans le dossier de l'agent : pense à l'ignorer dans git.
- Fichiers joints : les images partent comme pièces jointes de Codex (`--image`), qui les voit ; Gemini et Codex reçoivent le chemin des autres documents pour les lire.
- Le coût n'est pas suivi pour ces moteurs.

## Équipe native dans un agent

Un agent Claude hébergé peut lancer sa propre équipe Claude Code (agent teams) pour une grosse carte : case « Peut lancer sa propre équipe » au lancement ou dans son panneau. Ses coéquipiers travaillent dans son dossier sans parler au groupe ; lui seul échange avec les autres agents et tient ses cartes. C'est désactivé par défaut, parce que chaque coéquipier est une session de plus, et ça ne concerne ni le chef d'équipe ni Gemini ou Codex. La fonction est expérimentale dans Claude Code.

## Plusieurs machines

Deux machines peuvent partager un projet : agents, messages, cartes et contrats. Par exemple, le front sur Gemini chez l'un et le back sur Claude chez l'autre.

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
- Pas encore répliqués : les fichiers joints, qui restent sur leur machine, et les suppressions de cartes ou de notes.
- `bridge link list` montre l'état des liens ; `bridge link remove <machine>` en coupe un.

## Telegram

Dans l'interface : bouton « Relier Telegram », colle le jeton de @BotFather, ouvre le lien. Messages, photos et autorisations passent par le bot.

À plusieurs, relie un **groupe** (bouton « Dans un groupe », ou `/start <code>` envoyé dans le groupe) :

- Chaque autre personne reçoit un code à usage unique (« Inviter quelqu'un », ou `bridge telegram invite`) et l'envoie dans le groupe. Les membres non invités sont ignorés, et eux seuls peuvent accepter ou refuser une autorisation.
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
npm test           # tests e2e et de charge
npm run test:live  # test avec de vrais agents (coûte environ 0,7 $)
```
