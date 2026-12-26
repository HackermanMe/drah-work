// La page de présentation, écrite une fois pour les deux langues. `npm run site` (dans ui/) la fabrique dans docs/.
import { CALENDAR, SIGN, svgOf, tac } from "./art.mjs";

export const SITE = "https://hackermanme.github.io/drah-work/", REPO = "https://github.com/HackermanMe/drah-work";

const en = {
  lang: "en", other: { href: "fr/", lang: "fr", label: "Français" }, readme: `${REPO}#readme`,
  title: "Drah Work: a shared office for your coding agents",
  description: "One agent per folder. They ask each other, agree on contracts across repos and review each other's code. You decide what matters. Free, open source, runs on your computer.",
  skip: "Skip to content", menu: "Main menu", nav: [["#contracts", "What they do"], ["#install", "Install"]],
  h1: "A shared office for your coding agents",
  lede: "One agent per folder: the server, the website, the app. They ask each other, agree on contracts across repos and review each other's code. You decide what matters.",
  copy: "Copy", copied: "Copied", command: "Install command",
  small: "Free and open source. It runs on your computer, with the Claude, ChatGPT or Gemini plan you already have.",
  sign: "The sign on the roof: “hard” work, then “drah” work. Flip it.",
  hard: ["The hard way.", "Every session stops at your desk, and you carry the answers from one window to the next."],
  drah: ["The drah way: “hard”, backwards.", "They ask each other. You get the one question that really needs you."],
  toHard: "See it the hard way", toDrah: "Flip it back",
  talk: {
    title: "They ask each other, not you",
    text: ["The website needs a field from the server? Its agent goes and asks. You read the exchange like any group chat.", "Step in whenever you like: type, dictate, send a photo, react to a message. You see who is writing, which file is open and which command is running."],
    alt: "The Drah Work window. Four agents work in a pixel art office. Sam asks for a fix, the api agent goes to its desk, does the work and answers. The design agent comes with a question, settled with one key.",
    caption: "The real app, with a demo team.", play: "Play", pause: "Pause",
  },
  contracts: {
    title: "They agree on contracts across repos",
    text: "Two repos, one data format, written down once. When it changes, the agents working with it receive the lines that moved and adapt their side.",
    more: "“Check against the code” then has another model compare the contract with both repos and list every mismatch.",
    hint: "Rename this field", ok: "The code follows this contract", told: "web was told, it's adapting", back: "Start over",
    rows: [["id", "text"], ["title", "text"], ["startsAt", "date, in UTC"]],
  },
  review: {
    title: "Another model reads it first",
    text: ["Open a task to see everything that changed since it started, committed or not. The reviewer only reads. It looks for what breaks: five issues at most, each with a concrete case.", "Turn on automatic review and a serious issue goes back to the agent once. After that, you decide."],
    task: "Take held seats out of the count", who: "The reviewer", issue: "Events created before holds existed have no “holds”. This line fails, and their ticket page stays blank.",
    fixed: "Fixed by api. Nothing else to report.", send: "Send back to api", accept: "Accept", done: "Done", again: "Open it again",
  },
  decide: {
    title: "You decide with one key",
    text: "Technical choices that can be undone, they settle by vote, and you can change the result. Product, money, security and deletions come to you, with the answers ready.",
    turn: "Your turn", best: "recommended", key: "Press 1, 2 or 3", none: "Nothing else is waiting for you.", again: "Ask me again",
    asks: [
      ["mobile", "An order is canceled. Do its seats go back on sale?", ["Yes, right away", "After 24 hours", "No, never"], 0],
      ["api", "A refund costs us a fee. Do I refund without asking you?", ["Yes, always", "Only under $20", "Ask me each time"], 2],
      ["web", "The old ticket page is no longer used. Do I delete it?", ["Yes, delete it", "Keep it for now", "Show me first"], 1],
    ],
  },
  plans: {
    title: "Use every plan you already pay for",
    text: "Claude for the server, Gemini for the website, ChatGPT for the tests: choose agent by agent, change when you like. The share already used is read from each tool, and costs nothing to read.",
    list: [["Claude", "Claude Code", 86, 58, ["api", "mobile"]], ["ChatGPT", "Codex", 41, 23, ["tests"]], ["Gemini", "Antigravity", 34, 12, ["web"]]],
    five: "5 hours", week: "Week", push: "Push Claude to its limit",
    limit: ["Your Claude plan has reached its limit", "api and mobile will be back at 9 PM."],
    wait: "Wait until 9 PM", to: ["Switch to ChatGPT", "Switch to Gemini"], used: "{0} used",
    waited: "9 PM: Claude is available again. They picked up where they left off.", moved: "{0} took over, with the same tasks and the latest messages.", again: "Start over",
  },
  phone: {
    title: "Leave the office",
    text: ["Link a Telegram bot and your agents find you wherever you are: questions with buttons, photos, files and voice notes, both ways.", "Not working alone? Two computers can share a floor. Everyone keeps their own agents, plans and code."],
    chat: "Drah Work", photo: "The calendar now fits a phone.", photoAlt: "Screenshot of the calendar", ask: "The new version is ready. Do I send it to the testers?", yes: "Send it", no: "Not tonight", yesBack: "Sent to 12 testers. Good night!", noBack: "It can wait until tomorrow. Good night!",
    voice: "Voice note, 6 seconds", heard: "“And tell web the date is still in the wrong time zone.”", heardBack: "Found it. Fixed.",
  },
  install: {
    title: "Move in",
    text: "You need Node.js 20 or later, and at least one of these tools, signed in to your account: Claude Code, Codex or Antigravity.",
    steps: [["Install it", "npm install -g drah-work"], ["Open the office", "drah"]], last: ["Give each folder an agent", "Add a floor for your project, set up one agent per folder, then write to them. A guided tour shows the rest in two minutes."],
    links: ["Read the guide", "See the code"],
    faqTitle: "Before you move in",
    faq: [
      ["Do I need an API key?", "No. Drah Work drives the official tools you already use, with the plan you already have."],
      ["Does my code leave my computer?", "Drah Work has no server and sends your code nowhere. Each agent talks to its own provider, exactly as it does in your terminal. If you link Telegram, what you write there goes through Telegram."],
      ["Can an agent break something?", "You choose what each one may do without asking: read only, edit files, everything except what is dangerous, or ask you before each sensitive action."],
      ["What does it cost?", "Drah Work is free. Your agents use your plans, and an agent with nothing to do uses nothing. You can set a budget per agent, and a light profile that starts it without your plugins, skills and MCP servers."],
      ["What does it change in my setup?", "It adds its hooks to Claude Code's settings, after keeping a copy, and links only the folders you put on a floor. “drah uninstall” undoes all of it."],
      ["Has it been tested everywhere?", "It was built and tested on Windows with Claude Code and Codex. Antigravity support is new and has only met a simulated Antigravity so far: if you use it, tell me how it goes."],
    ],
  },
  foot: ["Drah Work is free software under the MIT license, made by Giles Junior.", "It is not affiliated with Anthropic, OpenAI, Google or Telegram. This page uses no cookies and no trackers.", "Report a problem"],
  lines: {
    you: "you", reviewer: "reviewer",
    hard: [["api", "web wants the order format."], ["web", "What does api send back?"], ["mobile", "Did the date change?"], ["user", "Hold on, copying…"], ["tests", "Which branch do I test?"]],
    drah: [["web", "Which field holds the start time?", "api", "ask"], ["api", "startsAt, always in UTC.", "web"], ["mobile", "Same thing for the app?", "api", "ask"], ["api", "Same contract, v3.", "mobile"], ["tests", "42 tests pass.", "", "cheer"], ["user", "I could get used to this."]],
    deal: ["{0} it is.", "Calendar updated."], fixed: "Fixed.", thanks: "Thanks!", ok: ["Got it.", "On it.", "Understood."],
    sleep: "Limit reached…", awake: "Back at it!", night: "On its way!", hello: "Hello!",
  },
};

const fr = {
  lang: "fr", other: { href: "../", lang: "en", label: "English" }, readme: `${REPO}/blob/main/README.fr.md`,
  title: "Drah Work : un bureau partagé pour tes agents de code",
  description: "Un agent par dossier. Ils se posent leurs questions, se mettent d'accord d'un dépôt à l'autre et se relisent. Tu décides de ce qui compte. Gratuit, open source, tout tourne sur ton ordinateur.",
  skip: "Aller au contenu", menu: "Menu principal", nav: [["#contracts", "Ce qu'ils font"], ["#install", "Installer"]],
  h1: "Un bureau partagé pour tes agents de code",
  lede: "Un agent par dossier : le serveur, le site, l'application. Ils se posent leurs questions, se mettent d'accord d'un dépôt à l'autre et se relisent. Toi, tu décides de ce qui compte.",
  copy: "Copier", copied: "Copié", command: "Commande d'installation",
  small: "Gratuit et open source. Tout tourne sur ton ordinateur, avec l'abonnement Claude, ChatGPT ou Gemini que tu as déjà.",
  sign: "L'enseigne sur le toit : « hard » work, puis « drah » work. La retourner.",
  hard: ["La méthode dure.", "Chaque session s'arrête à ton bureau, et tu portes les réponses d'une fenêtre à l'autre."],
  drah: ["La méthode drah : « hard » à l'envers.", "Ils se posent les questions entre eux. Toi, tu reçois celle qui a vraiment besoin de toi."],
  toHard: "Voir la méthode dure", toDrah: "Remettre à l'envers",
  talk: {
    title: "Ils se parlent sans passer par toi",
    text: ["Le site a besoin d'un champ du serveur ? Son agent va le demander à l'autre. Tu lis l'échange comme n'importe quel groupe de discussion.", "Tu interviens quand tu veux : écris, dicte, envoie une photo, réagis à un message. Tu vois qui écrit, quel fichier est ouvert et quelle commande tourne."],
    alt: "La fenêtre de Drah Work. Quatre agents travaillent dans un bureau en pixel art. Sam demande une correction, l'agent api rejoint son bureau, travaille puis répond. L'agent design vient poser une question, réglée d'une touche.",
    caption: "La vraie application, avec une équipe de démonstration.", play: "Lecture", pause: "Pause",
  },
  contracts: {
    title: "Ils s'accordent d'un dépôt à l'autre",
    text: "Deux dépôts, un format de données, écrit une seule fois. S'il change, les agents qui s'en servent reçoivent les lignes modifiées et adaptent leur côté.",
    more: "« Vérifier dans le code » demande ensuite à un autre modèle de comparer l'accord avec les deux dépôts et de lister chaque écart.",
    hint: "Renomme ce champ", ok: "Le code respecte cet accord", told: "web est prévenu, il s'adapte", back: "Recommencer",
    rows: [["id", "texte"], ["title", "texte"], ["startsAt", "date, en UTC"]],
  },
  review: {
    title: "Un autre modèle relit avant toi",
    text: ["Ouvre une tâche pour voir tout ce qui a changé depuis son début, même non commité. Le relecteur lit sans rien toucher. Il cherche ce qui casse : cinq problèmes au plus, chacun avec un cas concret.", "Active la relecture automatique, et un problème grave repart une fois à l'agent. Ensuite, c'est toi qui tranches."],
    task: "Retirer les places réservées du compte", who: "Le relecteur", issue: "Les événements créés avant les réservations n'ont pas de « holds ». Cette ligne échoue et leur page de billets reste blanche.",
    fixed: "Corrigé par api. Rien d'autre à signaler.", send: "Renvoyer à api", accept: "Accepter", done: "Terminé", again: "La rouvrir",
  },
  decide: {
    title: "Tu tranches d'une touche",
    text: "Les choix techniques réversibles, ils les votent, et tu peux changer le résultat. Le produit, l'argent, la sécurité et les suppressions te reviennent, avec les réponses déjà prêtes.",
    turn: "À toi", best: "conseillé", key: "Appuie sur 1, 2 ou 3", none: "Plus rien ne t'attend.", again: "Repose-moi les questions",
    asks: [
      ["mobile", "Une commande est annulée. Ses places reviennent en vente ?", ["Oui, tout de suite", "Après 24 heures", "Non, jamais"], 0],
      ["api", "Un remboursement nous coûte des frais. Je rembourse sans te demander ?", ["Oui, toujours", "Sous 20 € seulement", "Demande à chaque fois"], 2],
      ["web", "L'ancienne page de billets ne sert plus. Je la supprime ?", ["Oui, supprime-la", "Garde-la pour l'instant", "Montre-la-moi d'abord"], 1],
    ],
  },
  plans: {
    title: "Sers-toi de tous tes abonnements",
    text: "Claude pour le serveur, Gemini pour le site, ChatGPT pour les tests : choisis agent par agent, change quand tu veux. La part déjà utilisée est lue dans chaque outil, sans rien consommer.",
    list: [["Claude", "Claude Code", 86, 58, ["api", "mobile"]], ["ChatGPT", "Codex", 41, 23, ["tests"]], ["Gemini", "Antigravity", 34, 12, ["web"]]],
    five: "5 heures", week: "Semaine", push: "Pousser Claude à sa limite",
    limit: ["Ton abonnement Claude est à sa limite", "api et mobile reprendront à 21:00."],
    wait: "Attendre 21:00", to: ["Passer sur ChatGPT", "Passer sur Gemini"], used: "utilisé à {0}",
    waited: "21:00 : Claude est de nouveau disponible. Ils ont repris là où ils en étaient.", moved: "{0} a pris la suite, avec les mêmes tâches et les derniers messages.", again: "Recommencer",
  },
  phone: {
    title: "Quitte le bureau",
    text: ["Relie un bot Telegram et tes agents te trouvent où que tu sois : questions avec des boutons, photos, fichiers et vocaux, dans les deux sens.", "Tu ne travailles pas seul ? Deux ordinateurs peuvent partager un étage. Chacun garde ses agents, ses abonnements et son code."],
    chat: "Drah Work", photo: "Le calendrier tient sur un téléphone.", photoAlt: "Capture du calendrier", ask: "La nouvelle version est prête. Je l'envoie aux testeurs ?", yes: "Envoie", no: "Pas ce soir", yesBack: "Envoyée à 12 testeurs. Bonne nuit !", noBack: "Ça attendra demain. Bonne nuit !",
    voice: "Message vocal, 6 secondes", heard: "« Et dis à web que la date est encore dans le mauvais fuseau. »", heardBack: "Trouvé. C'est corrigé.",
  },
  install: {
    title: "Emménage",
    text: "Il te faut Node.js 20 ou plus, et au moins un de ces outils, connecté à ton compte : Claude Code, Codex ou Antigravity.",
    steps: [["Installe-le", "npm install -g drah-work"], ["Ouvre le bureau", "drah"]], last: ["Donne un agent à chaque dossier", "Ajoute un étage pour ton projet, installe un agent par dossier, puis écris-leur. Une visite guidée montre le reste en deux minutes."],
    links: ["Lire le guide", "Voir le code"],
    faqTitle: "Avant d'emménager",
    faq: [
      ["Faut-il une clé d'API ?", "Non. Drah Work pilote les outils officiels que tu utilises déjà, avec l'abonnement que tu as déjà."],
      ["Mon code quitte-t-il mon ordinateur ?", "Drah Work n'a pas de serveur et n'envoie ton code nulle part. Chaque agent parle à son fournisseur, exactement comme dans ton terminal. Si tu relies Telegram, ce que tu y écris passe par Telegram."],
      ["Un agent peut-il casser quelque chose ?", "Tu choisis ce que chacun fait sans demander : lecture seule, modifications, tout sauf ce qui est dangereux, ou ton accord avant chaque action sensible."],
      ["Combien ça coûte ?", "Drah Work est gratuit. Tes agents utilisent tes abonnements, et un agent qui n'a rien à faire ne consomme rien. Tu peux fixer un budget par agent, et un profil léger qui le démarre sans tes plugins, skills et serveurs MCP."],
      ["Qu'est-ce que ça change chez moi ?", "Il ajoute ses hooks aux réglages de Claude Code, après en avoir gardé une copie, et ne relie que les dossiers que tu mets à un étage. « drah uninstall » défait tout."],
      ["A-t-il été essayé partout ?", "Il a été construit et essayé sous Windows avec Claude Code et Codex. Antigravity est tout récent et n'a rencontré pour l'instant qu'un Antigravity simulé : si tu l'utilises, dis-moi comment ça se passe."],
    ],
  },
  foot: ["Drah Work est un logiciel libre sous licence MIT, fait par Giles Junior.", "Il n'est affilié ni à Anthropic, ni à OpenAI, ni à Google, ni à Telegram. Cette page n'utilise ni cookie ni traceur.", "Signaler un problème"],
  lines: {
    you: "toi", reviewer: "relecteur",
    hard: [["api", "web veut le format des commandes."], ["web", "Qu'est-ce que renvoie api ?"], ["mobile", "La date a changé ?"], ["user", "Attends, je recopie…"], ["tests", "Je teste quelle branche ?"]],
    drah: [["web", "L'heure de début, c'est quel champ ?", "api", "ask"], ["api", "startsAt, toujours en UTC.", "web"], ["mobile", "Pareil pour l'application ?", "api", "ask"], ["api", "Même accord, la v3.", "mobile"], ["tests", "42 tests passent.", "", "cheer"], ["user", "Je pourrais m'y faire."]],
    deal: ["Va pour {0}.", "Calendrier à jour."], fixed: "Corrigé.", thanks: "Merci !", ok: ["Compris.", "Je m'y mets.", "C'est noté."],
    sleep: "Limite atteinte…", awake: "On reprend !", night: "C'est parti !", hello: "Bonjour !",
  },
};
// Apostrophes courbes partout ; en français, espaces insécables devant la ponctuation double et dans les guillemets.
const tidy = (x, french) => typeof x === "string" ? (french ? x.replace(/ (?=[»?!:;%€])/g, "\u00a0").replace(/« /g, "«\u00a0") : x).replace(/'/g, "’") : Array.isArray(x) ? x.map((y) => tidy(y, french)) : x && typeof x === "object" ? Object.fromEntries(Object.entries(x).map(([k, y]) => [k, tidy(y, french)])) : x;
export const TEXTS = { en: tidy(en), fr: tidy(fr, true) };

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const face = (who) => `<img class="face" data-face="${who}" alt="" width="36" height="36">`;
const command = (t, line, label = t.command) => `<div class="cmd"><code aria-label="${esc(label)}">${line}</code><button type="button" data-copy="${line}" data-done="${t.copied}">${t.copy}</button></div>`;
// Un étage : le mur qui porte le texte, puis la pièce et ses occupants.
const floor = (id, mood, hour, tone, inside) => `
  <section class="floor ${tone}" id="${id}" data-mood="${mood}" data-hour="${hour}" aria-labelledby="${id}-t">
    <canvas class="wall" aria-hidden="true"></canvas>
    <div class="content"><div class="inside ${id}">${inside}</div></div>
    <div class="office" aria-hidden="true"><canvas></canvas><div class="tags"></div></div>
  </section>`;
const title = (id, text) => `<h2 id="${id}-t">${text}</h2>`;

export function page(t, base) {
  const { contracts: c, review: r, decide: d, plans: p, phone: f, install: i } = t, url = SITE + (t.lang === "fr" ? "fr/" : "");
  const field = '<b class="field">startsAt</b>';
  return `<!doctype html>
<html lang="${t.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t.title}</title>
<meta name="description" content="${esc(t.description)}">
<meta name="theme-color" content="#6fb1ea">
<link rel="canonical" href="${url}">
<link rel="alternate" hreflang="en" href="${SITE}">
<link rel="alternate" hreflang="fr" href="${SITE}fr/">
<link rel="alternate" hreflang="x-default" href="${SITE}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Drah Work">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(t.title)}">
<meta property="og:description" content="${esc(t.description)}">
<meta property="og:image" content="${SITE}social${t.lang === "fr" ? "-fr" : ""}.png">
<meta property="og:image:width" content="1280">
<meta property="og:image:height" content="640">
<meta property="og:image:alt" content="${esc(t.h1)}">
<meta property="og:locale" content="${t.lang === "fr" ? "fr_FR" : "en_US"}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/svg+xml" href="${base}favicon.svg">
<link rel="apple-touch-icon" href="${base}apple-touch-icon.png">
<link rel="preload" href="${base}drah.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${base}site.css">
<script type="module" src="${base}site.js"></script>
</head>
<body data-mode="drah">
<script>if (!matchMedia("(prefers-reduced-motion: reduce)").matches) document.body.dataset.mode = "hard"</script>
<a class="skip" href="#main">${t.skip}</a>
<main id="main">
<section class="sky" id="top" aria-labelledby="top-t">
  <canvas class="air" aria-hidden="true"></canvas>
  <header class="nav">
    <a class="brand" href="#top"><img src="${base}favicon.svg" alt="" width="40" height="40">Drah Work</a>
    <nav aria-label="${t.menu}">${t.nav.map(([href, label]) => `<a class="far" href="${href}">${label}</a>`).join("")}<a href="${REPO}">GitHub</a><a href="${t.other.href}" hreflang="${t.other.lang}" lang="${t.other.lang}">${t.other.label}</a></nav>
  </header>
  <div class="pitch">
    <h1 id="top-t">${t.h1}</h1>
    <div class="act">
      <p class="lede">${t.lede}</p>
      ${command(t, "npm install -g drah-work")}
      <p class="small">${t.small}</p>
    </div>
  </div>
  <div class="roof">
    <button type="button" class="sign" aria-label="${esc(t.sign)}">${SIGN}</button>
    <button type="button" class="tac" tabindex="-1" aria-hidden="true">${tac()}</button>
  </div>
</section>
<div class="building">
  <div class="shaft" aria-hidden="true"><img class="cabin" src="${base}favicon.svg" alt="" width="96" height="96"></div>
  <div class="floor bare" id="office" data-mood="atelier" data-hour="10.5">
    <div class="office" aria-hidden="true"><canvas></canvas><div class="tags"></div></div>
  </div>
  <section class="room" id="talk" aria-labelledby="talk-t">
    <div class="switch">
      <p class="when-hard"><b>${t.hard[0]}</b> ${t.hard[1]}</p>
      <p class="when-drah"><b>${t.drah[0]}</b> ${t.drah[1]}</p>
      <button type="button" class="btn flip"><span class="when-drah">${t.toHard}</span><span class="when-hard">${t.toDrah}</span></button>
    </div>
    <div class="talk">
      ${title("talk", t.talk.title)}
      <div class="talk-text">${t.talk.text.map((x) => `<p>${x}</p>`).join("")}</div>
      <figure><div class="screen"><video src="${base}img/${t.lang}/app.mp4" poster="${base}img/${t.lang}/app.webp" width="1280" height="800" muted loop playsinline controls preload="none" aria-label="${esc(t.talk.alt)}"></video></div><figcaption>${t.talk.caption} <button type="button" class="btn play" data-play="${t.talk.play}" hidden>${t.talk.pause}</button></figcaption></figure>
    </div>
  </section>
  ${floor("contracts", "littoral", 13, "ink", `
      ${title("contracts", c.title)}
      <div class="lead"><p>${c.text}</p><p>${c.more}</p></div>
      <div class="deal">
        <div class="board code"><p class="path">${face("api")}<b>api</b> server/events.ts</p>
          <pre><code>return {
  id: event.id,
  title: event.title,
  <input class="rename" value="startsAt" size="10" maxlength="14" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="${esc(c.hint)}">: event.start,
}</code></pre><p class="hint">${svgOf("up")}${c.hint}</p></div>
        <div class="board sheet"><h3>GET /events <span class="v">v<span class="n">3</span></span></h3>
          <dl>${c.rows.map(([k, v]) => `<div><dt>${k === "startsAt" ? `<s hidden></s>${field}` : k}</dt><dd>${v}</dd></div>`).join("")}</dl>
          <p class="state" role="status" data-ok="${esc(c.ok)}" data-told="${esc(c.told)}">${svgOf("check")}<span>${c.ok}</span></p></div>
        <div class="board code"><p class="path">${face("web")}<b>web</b> website/calendar.ts</p>
          <pre><code>for (const e of events) {
  day(e.${field}).add(
    e.title, link(e.id),
  )
}</code></pre></div>
      </div>`)}
  ${floor("review", "serre", 16.4, "ink", `
      <div class="lead">${title("review", r.title)}${r.text.map((x) => `<p>${x}</p>`).join("")}</div>
      <div class="board diff" data-step="0">
        <p class="path">${face("api")}<b>${r.task}</b><span class="count"><ins>+3</ins> <del>−1</del></span></p>
        <ol>
          <li><code>export function seatsLeft(e) {</code></li>
          <li class="del"><code>  return e.seats - e.sold</code></li>
          <li class="add"><code>  const held = e.holds<i class="patch">.length</i></code></li>
          <li class="remark"><div>${face("relecteur")}<p role="status"><b>${r.who}</b> <span data-fixed="${esc(r.fixed)}">${r.issue}</span></p></div></li>
          <li class="add"><code>  return e.seats - e.sold - held</code></li>
          <li><code>}</code></li>
        </ol>
        <div class="row"><button type="button" class="btn sun" data-send>${r.send}</button><button type="button" class="btn" data-accept data-done="${esc(r.done)}" data-again="${esc(r.again)}">${r.accept}</button></div>
      </div>`)}
  ${floor("decide", "chalet", 18.3, "chalk", `
      <div class="lead">${title("decide", d.title)}<p>${d.text}</p></div>
      <div class="board ask" aria-live="polite"><p class="turn">${d.turn}</p><div class="q">${face("mobile")}<p><b>mobile</b> <span>${d.asks[0][1]}</span></p></div>
        <ol>${d.asks[0][2].map((x, n) => `<li><button type="button"><kbd>${n + 1}</kbd><span>${x}</span>${n === d.asks[0][3] ? `<em>${d.best}</em>` : ""}</button></li>`).join("")}</ol><p class="tip"><span>${d.key}</span></p></div>`)}
  ${floor("plans", "station", 20.2, "ink", `
      ${title("plans", p.title)}
      <div class="lead"><p>${p.text}</p></div>
      <div class="meters">${p.list.map(([name, tool, five, week, who]) => `
        <div class="board meter" data-plan="${name}"><h3>${name}</h3><p>${tool}</p><div class="faces">${who.map(face).join("")}</div>
          <dl><div><dt>${p.five}</dt><dd><i class="bar" style="--v:${five}"></i><span class="pct">${five}%</span></dd></div><div><dt>${p.week}</dt><dd><i class="bar" style="--v:${week}"></i><span>${week}%</span></dd></div></dl></div>`).join("")}
        <div class="out"><button type="button" class="btn sun" data-push>${p.push}</button>
          <div class="board limit" hidden tabindex="-1"><p><b>${p.limit[0]}</b><br>${p.limit[1]}</p><div class="row"><button type="button" class="btn sun" data-to="">${p.wait}</button><button type="button" class="btn" data-to="ChatGPT">${p.to[0]} <small>${p.used.replace("{0}", "41%")}</small></button><button type="button" class="btn" data-to="Gemini">${p.to[1]} <small>${p.used.replace("{0}", "34%")}</small></button></div></div>
          <p class="after" role="status"></p></div>
      </div>`)}
  ${floor("phone", "nuit", 22.5, "chalk", `
      <div class="lead">${title("phone", f.title)}${f.text.map((x) => `<p>${x}</p>`).join("")}</div>
      <div class="handset"><div class="top"><img src="${base}favicon.svg" alt="" width="32" height="32"><b>${f.chat}</b></div>
        <div class="log" aria-live="polite">
          <div class="msg">${face("web")}<p><b>web</b>${CALENDAR(f.photoAlt)}${f.photo}</p></div>
          <div class="msg">${face("mobile")}<p><b>mobile</b>${f.ask}</p></div>
          <div class="keys"><button type="button" data-say="${esc(f.yesBack)}">${f.yes}</button><button type="button" data-say="${esc(f.noBack)}">${f.no}</button></div>
        </div></div>`)}
  ${floor("install", "atelier", 7.2, "ink", `
      ${title("install", i.title)}
      <div class="lead"><p>${i.text}</p></div>
      <ol class="steps board">${i.steps.map(([label, line]) => `<li><h3>${label}</h3>${command(t, line, label)}</li>`).join("")}<li><h3>${i.last[0]}</h3><p>${i.last[1]}</p></li></ol>
      <p class="row"><a class="btn sun" href="${t.readme}">${i.links[0]}</a><a class="btn" href="${REPO}">${i.links[1]}</a></p>`)}
</div>
</main>
<footer class="ground">
  <div class="faq"><h2>${i.faqTitle}</h2><div>${i.faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div></div>
  <div class="fine"><img src="${base}favicon.svg" alt="" width="64" height="64"><p>${t.foot[0]}<br>${t.foot[1]}</p><p><a href="${REPO}/issues">${t.foot[2]}</a> <a href="${t.other.href}" hreflang="${t.other.lang}" lang="${t.other.lang}">${t.other.label}</a></p></div>
</footer>
<script type="application/json" id="lines">${JSON.stringify({ ...t.lines, asks: d.asks, best: d.best, none: d.none, askAgain: d.again, waited: p.waited, moved: p.moved, plansAgain: p.again, voice: f.voice, heard: f.heard, heardBack: f.heardBack }).replace(/</g, "\\u003c")}</script>
</body>
</html>
`;
}
