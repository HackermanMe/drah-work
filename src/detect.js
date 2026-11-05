// Détection automatique du profil d'un projet : stack technique et skills disponibles.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const exists = (...p) => fs.existsSync(path.join(...p));
const read = (...p) => { try { return fs.readFileSync(path.join(...p), "utf8"); } catch { return ""; } };
const readJson = (...p) => { try { return JSON.parse(read(...p)); } catch { return null; } };

export function detectStack(cwd) {
  const out = [];
  const pkg = readJson(cwd, "package.json");
  if (pkg) {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const known = [["nuxt", "Nuxt"], ["next", "Next.js"], ["@angular/core", "Angular"], ["react-native", "React Native"],
      ["expo", "Expo"], ["vue", "Vue"], ["react", "React"], ["svelte", "Svelte"], ["@nestjs/core", "NestJS"],
      ["express", "Express"], ["fastify", "Fastify"], ["hono", "Hono"], ["electron", "Electron"], ["prisma", "Prisma"],
      ["typescript", "TypeScript"]];
    let hits = known.filter(([d]) => deps[d]).map(([, n]) => n);
    // Ne garder que le framework le plus spécifique (Nuxt implique Vue, Next implique React).
    if (hits.includes("Nuxt")) hits = hits.filter((h) => h !== "Vue");
    if (hits.includes("Next.js") || hits.includes("React Native")) hits = hits.filter((h) => h !== "React");
    out.push(...(hits.length ? hits : ["Node.js"]));
  }
  const pom = read(cwd, "pom.xml");
  if (pom) out.push(pom.includes("spring-boot") ? "Spring Boot (Maven)" : pom.includes("quarkus") ? "Quarkus (Maven)" : "Java (Maven)");
  const gradle = read(cwd, "build.gradle") + read(cwd, "build.gradle.kts");
  if (gradle) out.push(gradle.includes("spring") ? "Spring Boot (Gradle)" : gradle.includes("android") ? "Android" : "Gradle");
  if (exists(cwd, "go.mod")) out.push("Go");
  if (exists(cwd, "Cargo.toml")) out.push("Rust");
  const py = read(cwd, "pyproject.toml") + read(cwd, "requirements.txt");
  if (py) out.push(/fastapi/i.test(py) ? "Python/FastAPI" : /django/i.test(py) ? "Python/Django" : /flask/i.test(py) ? "Python/Flask" : "Python");
  if (exists(cwd, "composer.json")) out.push(read(cwd, "composer.json").includes("laravel") ? "PHP/Laravel" : "PHP");
  if (exists(cwd, "pubspec.yaml")) out.push("Flutter/Dart");
  try { if (fs.readdirSync(cwd).some((f) => f.endsWith(".csproj") || f.endsWith(".sln"))) out.push(".NET"); } catch { /* dossier illisible */ }
  if (exists(cwd, "docker-compose.yml") || exists(cwd, "compose.yaml")) out.push("Docker Compose");
  return [...new Set(out)].join(", ");
}

// Description courte : description du package, sinon première phrase du README.
export function detectRole(cwd) {
  const pkg = readJson(cwd, "package.json");
  if (pkg?.description) return pkg.description.slice(0, 160);
  const readme = read(cwd, "README.md");
  const line = readme.split("\n").map((l) => l.trim()).find((l) => l && !/^[#!<\[|>`-]/.test(l));
  return line ? line.slice(0, 160) : "";
}

function frontmatter(file) {
  const m = read(file).match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const get = (k) => (m[1].match(new RegExp(`^${k}:\\s*(.+)$`, "m")) || [])[1]?.replace(/^["']|["']$/g, "").trim();
  return { name: get("name"), description: get("description") };
}

function scanSkillsDir(dir, prefix = "") {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, "SKILL.md")))
    .map((d) => {
      const fm = frontmatter(path.join(dir, d.name, "SKILL.md"));
      return { name: prefix + (fm.name || d.name), description: (fm.description || "").slice(0, 140) };
    });
}

// Skills propres au projet (.claude/skills du dossier) : ce qui différencie les agents entre eux.
export const projectSkills = (cwd) => scanSkillsDir(path.join(cwd, ".claude", "skills"));

// Skills communs à la machine : utilisateur + plugins activés (dernière version en cache).
export function globalSkills() {
  const home = path.join(os.homedir(), ".claude");
  const out = scanSkillsDir(path.join(home, "skills"));
  const enabled = Object.entries(readJson(home, "settings.json")?.enabledPlugins || {}).filter(([, v]) => v).map(([k]) => k);
  for (const id of enabled) {
    const [plugin, market] = id.split("@");
    const base = path.join(home, "plugins", "cache", market || "", plugin);
    if (!fs.existsSync(base)) continue;
    const latest = fs.readdirSync(base).map((v) => ({ v, t: fs.statSync(path.join(base, v)).mtimeMs })).sort((a, b) => b.t - a.t)[0];
    if (latest) out.push(...scanSkillsDir(path.join(base, latest.v, "skills"), `${plugin}:`));
  }
  return out;
}
