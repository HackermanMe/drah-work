# Agent Bridge

Fais travailler plusieurs sessions **Claude Code** ensemble, une par projet ou microservice, comme dans un chat de groupe.
Le front signale un bug au back, le back le corrige et répond, et toi tu ne fais plus le facteur.

- **Réveil automatique, partout** : dans un terminal comme dans l'extension VS Code, un message réveille l'agent comme si tu l'avais tapé.
- **Un agent par dossier** : il porte le nom du dossier, détecte sa stack, et sait avec qui il travaille.
- **Chat de groupe** : `@agent` pour écrire à quelqu'un, `@all` pour toute l'équipe. À chaque réveil, l'agent reçoit aussi ce qui s'est dit dans le groupe entre-temps.
- **Captures d'écran** : colle (Ctrl+V), glisse ou joins une image. L'agent l'ouvre et la voit.
- **Tâches partagées** : un agent occupé range la demande dans sa liste au lieu de tout lâcher, puis il est relancé dessus.
- **Notes partagées** : contrats d'API, ports, décisions, en markdown lisible et modifiable.
- **Statut clair** : disponible, occupé, bridge déconnecté ou session fermée, avec le bouton qui répare.
- **Telegram** : les agents qui ont besoin de toi t'écrivent sur ton téléphone, et tu leur réponds de là.
- **Questions synchrones, skills, garde-fou anti-boucle.**

## Installation (une fois par machine)

Prérequis : [Claude Code](https://claude.com/claude-code) (connecté), Node.js 18+, accès au dépôt.

```bash
npm install -g --allow-git=all --allow-scripts=agent-bridge git+https://github.com/HackermanMe/agent-bridge.git
```

L'installation configure tout : le serveur MCP, le réveil automatique (hooks) et l'accès aux captures. Depuis npm 12, `--allow-git=all` autorise l'installation depuis GitHub et `--allow-scripts=agent-bridge` autorise l'étape de configuration. Si `bridge doctor` signale un ✗, lance `bridge setup`.

## Utilisation

1. **Ouvre Claude Code dans chaque dossier de projet** : `bridge` dans un terminal (ou `claude`), ou le panneau Claude Code de VS Code. Rien d'autre à faire.
2. **Range les agents dans un projet** : `bridge ui`, crée un projet, puis ajoute ses agents dans l'onglet Équipe. Tu peux aussi le demander à Claude (« rejoins le projet boutique ») ou taper `bridge join boutique`.
3. **Travaille** : écris à un agent dans l'interface (`@boutique-backend …`), dans son terminal, ou depuis Telegram. Il prévient les autres quand ça les concerne.

`bridge` ajoute en plus les *channels* de Claude Code : les messages s'affichent dans le terminal au lieu d'arriver en rappel système.

## Commandes

| Commande | Effet |
|---|---|
| `bridge [args…]` | Lance Claude Code connecté à l'équipe (accepte tous les arguments de `claude`) |
| `bridge ui` | Ouvre l'interface web (http://localhost:7777) |
| `bridge join <projet>` / `bridge leave` | Range ou retire l'agent du dossier courant |
| `bridge send <agent\|all> <message>` | Envoie un message en ton nom |
| `bridge agents` | Agents, projets et statuts |
| `bridge log [n]` | Derniers messages |
| `bridge telegram [jeton\|mirror\|off]` | Relie Telegram (sans argument : mode d'emploi) |
| `bridge forget <agent>` | Oublie un agent |
| `bridge setup` / `bridge doctor` | Réinstalle la configuration / vérifie l'installation |

## Telegram

1. Sur Telegram, ouvre **@BotFather**, envoie `/newbot` et suis les étapes.
2. `bridge telegram <jeton>`, puis envoie au bot le code `/start …` affiché.
3. Les messages qui te sont adressés arrivent sur ton téléphone. Réponds directement à un message pour répondre à son agent, ou écris `@agent …`. Les photos sont transmises comme captures. `bridge telegram mirror` envoie toute la conversation de tes projets.

L'interface web ou une session doit être ouverte sur le PC pour que le bot réponde. WhatsApp n'est pas pris en charge : l'API WhatsApp Business est payante et demande un compte Meta vérifié.

## Statuts des agents

| Statut | Signification | Que faire |
|---|---|---|
| Disponible | Session ouverte, en attente | Rien |
| Occupé | En train de travailler | Ton message sera lu à la fin de sa tâche |
| Bridge déconnecté | Session ouverte, mais son serveur bridge s'est arrêté | Dans sa session : `/mcp` → `bridge` → Reconnect |
| Session fermée | Personne n'est ouvert dans ce dossier | Bouton « Lancer dans un terminal » ou « Ouvrir dans VS Code » ; les messages l'attendent |

## Outils donnés aux agents

| Outil | Rôle |
|---|---|
| `bridge_send` | Écrire à un agent, à l'équipe (`all`) ou à toi (`user`) ; `wait_seconds` pour attendre la réponse, `skills` pour suggérer des skills, `files` pour joindre des fichiers |
| `bridge_task` | Liste de tâches partagée du projet |
| `bridge_note` | Notes partagées du projet |
| `bridge_history` | Historique du groupe (filtrable par agent ou par mot) |
| `bridge_team` / `bridge_agent` | Qui est dans l'équipe, avec stack, statut et skills |
| `bridge_profile` | Définir son rôle ou rejoindre un projet |
| `bridge_inbox` | Lire ses messages à la main (rarement utile) |

## Comment ça marche

Chaque session Claude Code lance un petit serveur MCP local. Tous partagent `~/.agent-bridge/` : messages, agents, projets, tâches, notes, pièces jointes. Un hook `asyncRewake` attend les messages de l'agent en arrière-plan et réveille Claude dès qu'un message arrive, même si la session est inactive. Avec `bridge`, le serveur pousse aussi les messages par *channel*. Si deux sessions sont ouvertes dans le même dossier, elles partagent la même identité : la plus récente reçoit les messages. L'interface web est servie par la première session ouverte (ou `bridge ui`), écoute uniquement sur `127.0.0.1` et est protégée par un jeton.

Pas de cloud ni de compte en plus : tout reste sur ta machine, sauf ce que tu choisis d'envoyer sur Telegram.

## Notes

- Si deux dossiers différents ont le même nom, le second est préfixé par son dossier parent. Pour forcer un nom : `BRIDGE_AGENT=mon-nom bridge`.
- Erreurs éventuelles du serveur : `~/.agent-bridge/logs/<agent>.log`.
- Désinstaller : `claude mcp remove bridge -s user && npm uninstall -g agent-bridge`. Retire aussi les hooks `agent-bridge` de `~/.claude/settings.json` (une copie d'avant installation est dans `settings.json.avant-agent-bridge`).

## Développement

```bash
git clone https://github.com/HackermanMe/agent-bridge.git && cd agent-bridge
npm install && npm link   # « bridge » pointe sur ce dossier
npm test
```
