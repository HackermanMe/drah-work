// Les textes sont en anglais dans le code et en français dans fr.ts. La langue est celle de la page : le moteur l'écrit d'après les réglages.
import { createElement, Fragment, type ReactNode } from "react";
import FR from "./fr";

export const LANG = (document.documentElement.lang || navigator.language).startsWith("fr") ? "fr" : "en";
export const LOCALE = LANG === "fr" ? "fr-FR" : navigator.language.startsWith("en") ? navigator.language : "en-US";

type Value = string | number | null | undefined;
const find = (text: string) => (LANG === "fr" && FR[text]) || text;
export const tr = (text: string, ...args: Value[]) => find(text).replace(/\{(\d)\}/g, (_, i) => String(args[i] ?? ""));
export const trn = (n: number, one: string, many: string, ...args: Value[]) => tr((LANG === "fr" ? n > 1 : n !== 1) ? many : one, n, ...args);
// Une phrase qui contient des éléments : trx("{0} is installed", <b>…</b>).
export const trx = (text: string, ...nodes: ReactNode[]) => find(text).split(/\{(\d)\}/).map((part, i) => (i % 2 ? createElement(Fragment, { key: i }, nodes[Number(part)]) : part));
export const quoted = (text: string) => (LANG === "fr" ? `« ${text} »` : `“${text}”`);
