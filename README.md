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

Each agent works with the tool and account you already have: Claude, ChatGPT, Gemini, Copilot, Cursor, OpenCode… One is enough, and you can mix them. Everything runs on your computer.

**Is it for you?** Yes, if your project is spread over several folders or repos that have to fit together: each agent only keeps its own in mind. If everything lives in one folder, a single session of your usual tool is simpler and uses less.

## Install

You need [Node.js 20 or later](https://nodejs.org) and one coding agent, signed in to your account: [Claude Code](https://claude.com/claude-code), [Codex](https://github.com/openai/codex), [Antigravity](https://antigravity.google) or [one of twenty others](#use-every-plan-you-already-pay-for). Don't have one? The interface gives you the command to install it, and some of them work with a free account.

```bash
npm install -g drah-work
drah
```

The interface opens in your browser, in English or in French. Add a floor for your project, set up one agent per folder, then write to them. The guided tour (the question mark, bottom left) shows the rest in two minutes, on a demo floor.

It then keeps itself up to date: when a new version is out, it waits until nobody is working, installs it and restarts in a few seconds, with every conversation where you left it. It only accepts versions that npm can prove were built from this repository. If it can't replace itself, on some setups, it shows you the command to run instead. To turn this off, set `DRAH_NO_UPDATE=1`.

Just want to look around? `npx drah-work` opens it without installing it, and `npx drah-work stop` closes it.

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
- **Files, photos, voice notes, replies and reactions** go both ways. An agent can also take a picture of the page it's building to show you. Pictures, PDFs, tables, documents and code open full size in the app, with zoom.
- **They ask each other.** The website's agent needs something from the server? It asks the other agent, and a Claude agent answers even in the middle of its work. You read the exchange and copy nothing.
- **You see who does what**: who is writing, which file is open, which command is running, who is asleep.

### Work on the same task, like a real team

Put several agents on one task: `@web @design New checkout page`. The first one leads: it splits the work, gives each one a part, checks the whole and closes it. The others only wake up for their part.

Architect, interface designer, server, interface, tests, security: pick a **job** when you set up an agent and it gets the working rules that go with it, plus a model and an effort to start from. Change any of it.

Two jobs have their own moment in a shared task. The **architect** writes the contract before the work is split: nobody starts without it. The **tester** checks the whole at the end: the task only closes if nothing turns up, otherwise each problem goes to whoever wrote that code and the tester comes back afterwards. After three rounds, it asks you what to do.

**Done means checked.** Give an agent its check command (`npm test`, for example): it runs when the agent closes a task. It fails? The task stays open and the agent gets the error. The result shows on the task, next to what the task cost.

**A notebook per folder.** What an agent learned there, a command, a trap, a convention, is waiting for it in its next conversation. You can read it and correct it in the agent's profile.

**Two agents in the same folder?** The second one gets its own git copy, your uncommitted work included. Finished work travels: an agent starting a task already has what the others completed. Work in progress stays with its author: something half-written doesn't break a teammate's tests. Before closing a task, each one receives what was finished in the meantime and runs the tests again on the whole. Two agents changed the same lines? The last one to finish settles both. Git doesn't track your folder yet? Drah Work offers to set it up. This needs git 2.38 or later.

**Demanding projects.** On for every new floor, and you can turn it off in the floor's settings. A task only closes once Drah Work has checked it, without spending a token on the check: your tests pass, the new ones fail without the change, none was removed or skipped. If the screen changed, the page is opened on a phone and on a computer, light and dark, and measured. Only what the task added is criticized, never what your project already had, and a picture you give wins over every rule. If an agent can't get there, you decide. In our own trials with a small model, the work came out more solid and cost about twice as much: turn it off for a draft.

**Your commits stay yours.** Drah Work commits nothing without you: the changes land in your folder. Happy with a finished task? “Commit to my branch” turns it into one commit, with its changes alone. Prefer a branch per task? Turn it on in the floor's settings: `drah-work/api/checkout-page` is ready for your pull request, and neither your branch nor your files moved. The Branches view, next to the task columns, draws it all like a subway map: your branch in the middle, each task leaving from it in its agent's color, and the finished ones one click away from your commits.

### An office with some life in it

Ask an agent how its day went: it answers seriously, from the work it really did. Then it may let slip a secret about a teammate, who answers back while the others laugh. Once in a while, a scene starts on its own. A small model writes each one in a single call, a fraction of a cent, and your agents' working conversations never see it.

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

This needs a git repository, and a review writes nothing to it. Files ignored by git and common secrets (`.env`, private keys) are never copied.

### Use every plan you already pay for

![The plans in the settings: Claude with seven agents, ChatGPT with one, Gemini with one, and for each the share used over five hours and over the week.](docs/img/en/plans.webp)

Claude for the server, Gemini for the website, ChatGPT for the tests: you choose the plan agent by agent and change it when you like. The share already used is read from the tool when it gives it, and costs nothing to read.

| Plan | Tool to install | Account |
| --- | --- | --- |
| Claude | [Claude Code](https://claude.com/claude-code) | Pro or Max |
| ChatGPT | [Codex](https://github.com/openai/codex) | a ChatGPT account, even a free one |
| Gemini | [Antigravity](https://antigravity.google) 1.6 or later | a Google account, even a free one |
| Gemini for business | [Gemini CLI](https://github.com/google-gemini/gemini-cli) | a business account or a key |
| Another one | GitHub Copilot, Cursor, OpenCode, Qwen Code, Kimi Code, Grok Build, Mistral Vibe, Cline, goose, Kiro, Junie, Factory Droid, Auggie, Kilo, Qoder, Devin, CodeBuddy, IBM Bob, Muse Code | the one you already use there |

Yours isn't there? If it speaks the [Agent Client Protocol](https://agentclientprotocol.com), give its name and the command that starts it: Settings → Plans → Another agent. Each tool keeps your sign-in and your keys: Drah Work doesn't ask for them. GLM, DeepSeek, OpenRouter or a model on your computer (Ollama, LM Studio) work through [OpenCode](https://opencode.ai/docs/providers/), where each agent can have its own model. If you already set one up in Claude Code, all your Claude agents use it.

One of them reaches its limit? Nothing is lost. The agents pick up on their own when it resets, or carry on right away with another plan. Turn on “go on with another” in Settings → Plans and it happens by itself: handy with free accounts, and no Claude plan is needed.

The list of models comes from each tool, older ones included. Each model appears once, and you set its effort on a single scale. Claude Code connected to another provider (GLM, Bedrock, a gateway)? Its models show up too, and “Another model…” takes any name. If your account doesn't have the model you asked for, the agent goes on with another one and tells you.

In Settings → Agents and models you choose where new agents, the team lead and the reviewer start, and which models are allowed. The others are never used, even when a plan runs out, and Claude's helpers inside an agent follow the same rule. Leave a tool on “All of them” and its new models are there as soon as they come out. Tools other than Claude Code keep control of the small models they use on their own.

![An amber card: the Claude plan has reached its limit, api and mobile pick up again at 10:30. Wait, switch to ChatGPT, 41% used, or switch to Gemini, 34% used.](docs/img/en/limit.webp)

### Have a floor for each project

![Three projects stacked in a pixel art building, each with its own mood and agents.](docs/img/en/building.webp)

One project, one floor, one mood: workshop, greenhouse, night, seaside, chalet or station. Every agent has its own face and color. It works at its desk, gets a coffee when it's free, falls asleep when idle, walks over to a colleague, or comes to your desk with a question.

`Alt 0` folds the floor away, and “Motion” in the settings keeps it still. On a calm day it takes 2 to 4% of one processor core, and nothing at all when hidden.

On holidays the floor dresses up and the free agents play along: Christmas, New Year with its countdown and midnight confetti, Valentine's Day, Halloween, and Togo's Independence Day. “Holidays” in the settings shows them right away or turns them off. To add your country's national day, fill in a card in [pays.ts](ui/src/office/pays.ts): a date, a flag, some colors.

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
- **See what a task cost**: its turns, time and tokens, and its price when the tool gives it, written on the task.
- **A new conversation for each topic.** An agent reads its whole conversation again at every step. When a task has nothing to do with the last one, it starts afresh on its own, with its notebook.
- **One agent for a small task.** A team works in parallel and keeps each agent in its own code: that saves time on big tasks, not tokens. For a small change, a single agent costs less.
- **Light profile**, on for new agents: without your plugins, skills and MCP servers, a Claude agent starts with about 20,000 tokens instead of 45,000 on a busy setup. Turn it off for an agent that needs one of your skills.
- **A memory that stays short.** Past 150,000 tokens, an agent sums up its conversation. You can change the limit, but set too low it costs more: every summary is paid for.
- **A check that passes costs nothing**: your computer runs the tests, not the agent. Only an error goes back to it.
- **Few messages.** A message only wakes up those who have something to do. The others read it on their next turn.
- **A budget per agent**: once it's reached, the agent stops and tells you.
- **Doing nothing costs nothing.** An agent only spends while it works. Put it to sleep to free your computer's memory: the next message wakes it up where it left off.
- A task that waits for another one is only handed over at the right time, so nobody is woken up for nothing.

## Across several computers

Two people can share a floor: agents, messages, files, tasks, contracts and votes.

Settings → Other computers: one creates an invitation code, the other pastes it. Both must reach each other: same local network, VPN or Tailscale. In a terminal, it's `drah link offer` and `drah link join`.

The other person sits next to you on the floor, and you can write to each other. Their requests don't reach your agents directly: each one waits for your go-ahead, and you can accept everything from them for an hour, or for good in the settings. This protects the computer where it is installed, so both of you need version 5.1.0 or later. Remove the link on either side and it closes on both.

**Try each other's app.** Your website runs here, the API runs at your friend's? In Settings → Other computers, “Share a port” opens a server of yours to that computer only, inside the encrypted link. They click “Open here” and use it on `localhost`, as if it ran at their place. Share as many as you need, up to 20 each way, and stop whenever you want. An agent can ask for a port too: nothing opens until you approve it.

Everyone keeps their own agents, plans and code. Everything that goes through is encrypted (AES-256-GCM) and signed with the code's secret, even on your home network: send the code privately. Links made with an older version, which didn't encrypt, are refused: make a new code.

## Security and data

- There is no Drah Work server and no telemetry. The interface only listens on your computer, and your data is in `~/.drah-work`.
- You choose what each agent may do without asking: read only, edit files, everything except what's dangerous, or ask you before each sensitive action. ChatGPT and Gemini can't ask along the way: what isn't allowed is refused. The others ask you.
- Drah Work adds its hooks to `~/.claude/settings.json`, after keeping a copy in `settings.json.before-drah-work`. Your other Claude Code sessions don't see it and pay nothing for it: only the folders you put on a floor are linked.

## Good to know

- Drah Work is made and used on Windows, mostly with Claude Code. On macOS and Linux, only the automatic tests have run so far.
- **Antigravity** support is new and has only been used on Windows so far. If you use it, [tell me how it goes](https://github.com/HackermanMe/drah-work/issues). On Windows it can make a console window blink, a known issue of the tool.
- **Codex on Windows** is slow: it rebuilds folder permissions before every command.
- **Copilot, Cursor, OpenCode and the others** go through a common protocol. This is new: the link is tested with a simulated agent, not yet with each of them for real. Yours gets stuck? [Tell me](https://github.com/HackermanMe/drah-work/issues).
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
npm test                       # all the suites side by side, without any real agent
npm run test:live              # with real agents (about $0.70)
```

Issues and pull requests are welcome, in English or in French.

## License

[MIT](LICENSE). Drah Work is not affiliated with Anthropic, OpenAI, Google, Telegram or the maker of any tool named here.

The cat is called Tac. Read it backwards too.
