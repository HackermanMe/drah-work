<p align="center"><img src="docs/logo.png" width="112" height="112" alt="The Drah Work logo: Tac, a black cat hanging upside down"></p>

<h1 align="center">Drah Work</h1>

<p align="center"><b>A shared office for your coding agents.</b><br>“Drah” is “hard”, backwards.</p>

<p align="center">
  <a href="https://hackermanme.github.io/drah-work/">Website</a> ·
  <a href="#install">Install</a> ·
  <a href="#what-they-can-do">What they can do</a> ·
  <a href="#from-your-phone">Telegram</a> ·
  <a href="#spend-less">Spend less</a> ·
  <a href="#security-and-data">Security</a> ·
  <a href="README.fr.md">Français</a>
</p>

![Sam asks the api agent for a fix. It walks to its desk, does the work and answers. The design agent comes over with a question, settled with one key.](docs/img/en/scene.webp)

One agent per folder: the server, the website, the app. They ask each other questions, agree on contracts across repos and review each other's code. You follow along like in any group chat and decide what matters. No more carrying answers from one session to the next.

Each agent works with the plan you give it: Claude, ChatGPT or Gemini. Everything runs on your computer.

**Is it for you?** Yes, if your project is spread over several folders or repos that have to fit together. If everything lives in one folder, a single Claude Code session is simpler and uses less.

## Install

You need [Node.js 20 or later](https://nodejs.org) and at least one of these tools, signed in to your account: [Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex) or [Antigravity](https://antigravity.google).

```bash
npm install -g drah-work
drah
```

The interface opens in your browser, in English or in French. Add a floor for your project, set up one agent per folder, then write to them. The guided tour (the question mark, bottom left) shows the rest in two minutes, on a demo floor.

To update, run the same two lines again. Just want to look around? `npx drah-work` opens it without installing it, and `npx drah-work stop` closes it.

<details>
<summary><b>You used agent-bridge, the old name</b></summary>

Install Drah Work the same way and run `drah`: it takes over your floors, your conversations and your settings. Then remove the old version with `npm uninstall -g agent-bridge`. Your data stays where it was, in `~/.agent-bridge`.

</details>

<details>
<summary><b>Uninstall</b></summary>

```bash
drah uninstall
npm uninstall -g drah-work
```

The first line unlinks Claude Code and your folders. Your conversations stay in `~/.drah-work` until you delete that folder.

</details>

## What they can do

### Talk like a real group

![A vote that has just closed, a voice note with its transcript, and a screenshot sent by an agent, with a reaction.](docs/img/en/chat.webp)

- **Type or dictate.** `@api` writes to one agent. Without an `@`, your message goes to the last one you talked to.
- **Files, photos, voice notes, replies and reactions** go both ways. An agent can also take a picture of the page it's building to show you.
- **They ask each other.** The website's agent needs something from the server? It asks the other agent, and a Claude agent answers even in the middle of its work. You read the exchange and copy nothing.
- **You see who does what**: who is writing, which file is open, which command is running, who is asleep.

### Vote on technical choices, leave you the rest

Two good technical options? The agents concerned vote and apply the result, and you can change it in one click. Product, money, security and deletions always come to you: the question arrives with its answers ready, and the keys `1` to `4` pick one.

Want a tighter grip? In the floor's settings, they can just advise you, or ask you everything.

### Stick to a contract

![A contract between two services, with the lines that changed between version 2 and version 3.](docs/img/en/contracts.webp)

The format of the data two folders exchange is written down in a **contract**. When it changes, the agents working with it are told and adapt. “Check against the code” compares the contract with the code on both sides and lists every mismatch.

### Get a second opinion

![The changes of a task, with two issues found by the reviewer and placed on the lines concerned.](docs/img/en/review.webp)

Open a task to see everything that changed since it started, committed or not. Click a line number to leave a remark, then accept the work or send it back.

The **reviewer** is another model, and it can only read. It looks for what breaks: five issues at most, each with a concrete case. Run it when you like, or turn on “Automatic review” in the tasks: a serious issue then goes back to the agent once, and after that you decide. A small task costs a few cents.

This needs a git repository, and writes nothing to it. Files ignored by git and common secrets (`.env`, private keys) are never copied.

### Use every plan you already pay for

![The plans in the settings: Claude with seven agents, ChatGPT with one, Gemini with one, and for each the share used over five hours and over the week.](docs/img/en/plans.webp)

Claude for the server, Gemini for the website, ChatGPT for the tests: you choose the plan agent by agent and change it when you like. The share already used is read from each tool, and costs nothing to read.

| Plan | Tool to install | Account |
| --- | --- | --- |
| Claude | [Claude Code](https://claude.com/claude-code) | Pro or Max |
| ChatGPT | [Codex](https://github.com/openai/codex) | a ChatGPT plan |
| Gemini | [Antigravity](https://antigravity.google) 1.6 or later | a Google account, even a free one |
| Gemini for business | [Gemini CLI](https://github.com/google-gemini/gemini-cli) | a business account or a key |

One of them reaches its limit? Nothing is lost. The agents pick up on their own when it resets, or carry on right away with another plan.

![An amber card: the Claude plan has reached its limit, api and mobile pick up again at 10:30. Wait, switch to ChatGPT, 41% used, or switch to Gemini, 34% used.](docs/img/en/limit.webp)

### Have a floor for each project

![Three projects stacked in a pixel art building, each with its own mood and agents.](docs/img/en/building.webp)

One project, one floor, one mood: workshop, greenhouse, night, seaside, chalet or station. Every agent has its own face and color. It works at its desk, gets a coffee when it's free, falls asleep when idle, walks over to a colleague, or comes to your desk with a question.

`Alt 0` folds the floor away, and “Motion” in the settings keeps it still. On a calm day it takes 2 to 4% of one processor core, and nothing at all when hidden.

![The same chat in the dark theme, with the profile of the api agent open on the right.](docs/img/en/dark.webp)

## Go faster

Right-click anything to act on it. Drag a task or a file onto someone to hand it over.

| Key | Action |
| --- | --- |
| `1` to `4` | answer the question on screen |
| `C` | write a message |
| `T` | new task |
| `A` | everything that's waiting for you |
| `F` | the agent's profile |
| `I` | the whole building |
| `Alt 1` to `Alt 4` | chat, tasks, contracts, activity |
| `Ctrl K` | search, or do anything from the keyboard |
| `?` | all the shortcuts |

In Chrome or Edge, install the app from Settings → You and the screen: it gets its own window, a badge with what's waiting for you, and notifications with the answers as buttons.

## From your phone

Settings → Phone, paste the token [@BotFather](https://t.me/BotFather) gives you, open the link: your agents are in Telegram.

- Messages arrive formatted: lists, code, tables, quotes.
- Photos, files, voice notes, replies and reactions go both ways. Telegram limits what a bot can receive to 20 MB.
- Questions and permissions come with their buttons. “Only when I'm away from the screen” keeps your phone quiet while you're at your desk.
- Several people? Link a group. Only the people you invite are listened to. They can write to your agents and approve their actions on your computer, so invite only people you trust.

Your browser writes out your voice notes. It does it without sending them anywhere if your version of Chrome can, and otherwise asks you first. No window open? The bot asks you for the text.

## Spend less

- **Write straight to the right agent.** The team lead splits a big topic and hands it out: useful from three agents up, too expensive for a small request.
- **Clear an agent's memory between two topics.** An agent reads its whole conversation again at every step.
- **Light profile**: without your plugins, skills and MCP servers, a Claude agent starts with about 24,000 tokens instead of 47,000 on a busy setup.
- **A budget per agent**: once it's reached, the agent stops and tells you.
- **Doing nothing costs nothing.** An agent only spends while it works. Put it to sleep to free your computer's memory: the next message wakes it up where it left off.
- A task that waits for another one is only handed over at the right time, so nobody is woken up for nothing.

## Across several computers

Two people can share a floor: agents, messages, files, tasks, contracts and votes.

```bash
# The host, reachable by the other one: local network, VPN or Tailscale
drah link offer shop --url http://100.64.0.12:7778

# The guest, with the code shown on the host
drah link join drah1.eyJ1Ijoi…
```

Everyone keeps their own agents, plans and code. What goes through is signed with the code's secret but **not encrypted**: use a private network, never the open Internet. Settings → Other computers shows the state of the link.

## Security and data

- There is no Drah Work server and no telemetry. The interface only listens on your computer, and your data is in `~/.drah-work`.
- You choose what each agent may do without asking: read only, edit files, everything except what's dangerous, or ask you before each sensitive action. ChatGPT and Gemini can't ask along the way: what isn't allowed is refused.
- Drah Work adds its hooks to `~/.claude/settings.json`, after keeping a copy in `settings.json.before-drah-work`. Your other Claude Code sessions don't see it and pay nothing for it: only the folders you put on a floor are linked.

## Good to know

- Drah Work is made and used on Windows, mostly with Claude Code. On macOS and Linux, only the automatic tests have run so far.
- **Antigravity** support is new and has only met a simulated Antigravity so far. If you use it, [tell me how it goes](https://github.com/HackermanMe/drah-work/issues). On Windows it can make a console window blink, a known issue of the tool.
- **Codex on Windows** is slow: it rebuilds folder permissions before every command.
- Deleting a task or a contract doesn't carry over to the other computer yet.

## Commands

```text
drah                   open the interface
drah claude            Claude Code in this folder, linked to the team
drah join <project>    put this folder on a floor
drah agents-md         one instructions file for every tool (preview, --write to apply)
drah autostart on      start with Windows
drah doctor            check the installation
drah stop              stop everything
drah help              the full list
```

In VS Code there is nothing to do: open Claude Code in one of the team's folders.

## Development

```bash
npm install && npm run build   # builds ui/dist (React, Vite, Tailwind)
npm test                       # eleven suites side by side, without any real agent
npm run test:live              # with real agents (about $0.70)
```

Issues and pull requests are welcome, in English or in French.

## License

[MIT](LICENSE). Drah Work is not affiliated with Anthropic, OpenAI, Google or Telegram.

The cat is called Tac. Read it backwards too.
