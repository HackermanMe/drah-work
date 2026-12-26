// Dossiers partagés par tous les processus. Une équipe créée avant le changement de nom garde le sien :
// ses messages citent des fichiers par leur chemin complet, et ses sessions encore ouvertes y écrivent.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const before = path.join(os.homedir(), ".agent-bridge");
export const DIR = process.env.DRAH_DIR || (fs.existsSync(path.join(before, "agents")) ? before : path.join(os.homedir(), ".drah-work"));

// Configuration de Claude Code, déplaçable par l'utilisateur.
const moved = process.env.CLAUDE_CONFIG_DIR;
export const CLAUDE_DIR = moved || path.join(os.homedir(), ".claude");
export const CLAUDE_JSON = path.join(moved || os.homedir(), ".claude.json");
