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

## Telegram

Dans l'interface : bouton « Relier Telegram », colle le jeton de @BotFather, ouvre le lien. Messages, photos et autorisations passent par le bot.

## Sessions terminal

`bridge claude` lance une session Claude Code classique dans le dossier courant, connectée à la même équipe.

## Commandes

```
bridge                 ouvre l'interface (lance le démon)
bridge stop            arrête le démon
bridge claude [args]   session terminal connectée à l'équipe
bridge agents | log | send | join | leave | forget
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
