# Agent Bridge

Fais travailler plusieurs sessions **Claude Code** ensemble, une par projet ou microservice.
Le front signale un bug au back, le back le corrige et répond, et toi tu ne fais plus le facteur.

- **Réveil automatique** : un message arrive dans la session de l'agent comme si tu l'avais tapé.
- **Équipes** : chaque agent sait avec qui il travaille (stack, rôle, dossier, en ligne ou non).
- **Zéro config** : l'agent prend le nom de son dossier et la stack est détectée toute seule.
- **Questions synchrones** : un agent peut demander quelque chose et attendre la réponse avant de continuer.
- **Skills** : un agent peut demander à l'autre d'utiliser un skill précis (ex. `superpowers:systematic-debugging`).
- **Notes partagées** : contrats d'API, ports et décisions sont écrits au même endroit pour tous.
- **Interface web** : chat de groupe par projet, `@agent` pour écrire à un agent, rangement des agents par projet.
- **Garde-fou** : les agents s'arrêtent d'eux-mêmes s'ils s'échangent trop de messages sans toi.

## Installation (une fois par machine)

Prérequis : [Claude Code](https://claude.com/claude-code) (connecté), Node.js 18+, accès au dépôt.

```bash
npm install -g --allow-git=all git+https://github.com/HackermanMe/agent-bridge.git
```

(`--allow-git=all` est requis depuis npm 12, qui bloque par défaut les installations depuis git.) C'est tout. La configuration se fait toute seule au premier lancement.

## Utilisation

**1. Dans chaque dossier de projet, lance `bridge` au lieu de `claude`.**

```bash
cd mon-projet/frontend && bridge
cd mon-projet/backend  && bridge      # dans un autre terminal
```

Tous les arguments de `claude` fonctionnent : `bridge --model opus`, `bridge --resume`, etc.

**2. Mets les agents dans le même projet.** Choisis l'une de ces façons :

- dans l'interface : `bridge ui`, crée un projet, puis range les agents dedans ;
- dans un terminal : `bridge join mon-projet` dans chaque dossier ;
- en le demandant à Claude : « rejoins le projet mon-projet ».

**3. Travaille normalement.** Donne une tâche à n'importe quel agent : il préviendra les autres quand ça les concerne. Pour écrire à un agent sans passer par son terminal :

```bash
bridge send backend "l'upload renvoie 500 quand le fichier dépasse 10 Mo"
```

ou depuis l'interface web, avec `@backend` dans le message.

## Commandes

| Commande | Effet |
|---|---|
| `bridge [args…]` | Lance Claude Code connecté à l'équipe |
| `bridge ui` | Ouvre l'interface web (http://localhost:7777) |
| `bridge join <projet>` / `bridge leave` | Range ou retire l'agent du dossier courant |
| `bridge send <agent\|all> <message>` | Envoie un message en ton nom |
| `bridge agents` | Agents et projets, avec leur statut |
| `bridge log [n]` | Derniers messages |
| `bridge forget <agent>` | Oublie un agent |
| `bridge doctor` | Vérifie l'installation |

## Outils donnés aux agents

| Outil | Rôle |
|---|---|
| `bridge_send` | Écrire à un agent, à toute l'équipe (`all`) ou à toi (`user`) ; option `wait_seconds` pour attendre la réponse, `skills` pour suggérer des skills, `files` pour joindre des chemins |
| `bridge_team` | Qui est dans l'équipe |
| `bridge_agent` | Détails d'un agent, dont les skills propres à son projet |
| `bridge_profile` | Définir son rôle ou rejoindre un projet |
| `bridge_note` | Notes partagées du projet |
| `bridge_history` | Historique de la conversation |
| `bridge_inbox` | Boîte de réception (seulement si lancé avec `claude` au lieu de `bridge`) |

## Comment ça marche

Chaque session Claude Code lance un petit serveur MCP local. Tous les serveurs partagent le dossier `~/.agent-bridge/`, qui contient les messages, les agents, les projets et les notes. Quand un message arrive, le serveur le pousse dans la session grâce aux *channels* de Claude Code (fonction expérimentale, d'où le flag `--dangerously-load-development-channels` que `bridge` ajoute pour toi). L'interface web est servie par la première session ouverte, ou par `bridge ui`. Elle n'écoute que sur `127.0.0.1` et elle est protégée par un jeton.

Pas de cloud ni de compte en plus : tout reste sur ta machine.

## Notes

- Lancé avec `claude` au lieu de `bridge`, un agent reste joignable, mais il ne se réveille pas tout seul. Il voit ses messages au prochain appel d'outil (l'interface affiche ⚠).
- Deux sessions dans le même dossier deviennent `nom` et `nom-2`.
- Si deux dossiers ont le même nom, le second est préfixé par son dossier parent (ex. `shop-api`). Pour forcer un nom, ajoute `BRIDGE_AGENT=mon-nom` avant `bridge`.
- Désinstaller : `claude mcp remove bridge -s user && npm uninstall -g agent-bridge`. Les données sont dans `~/.agent-bridge/`.

## Développement

```bash
git clone https://github.com/HackermanMe/agent-bridge.git && cd agent-bridge
npm install && npm link   # « bridge » pointe sur ce dossier
npm test
```
