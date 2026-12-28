// Une fiche par pays : son jour, son drapeau en lettres, ses couleurs. Pour en ajouter un : sa fiche dans cette liste, et son titre en français dans lib/fr.ts.
import { tr } from "@/lib/i18n";

export interface Pays {
  id: string;
  titre: string; // annoncé à l'arrivée sur l'étage
  jour: number; // mois puis jour : 427 = 27 avril
  mot: string; // ce qu'on dit ce jour-là, sur la banderole
  couleurs: Record<string, string>; guirlande: string[];
  drapeau: string[]; // une lettre = une couleur
}

export const PAYS: Pays[] = [{
  id: "togo",
  titre: tr("Togo's Independence Day"),
  jour: 427,
  mot: "Ablodé !", // « indépendance », en éwé
  couleurs: { v: "#006a4e", j: "#ffce00", u: "#d21034", x: "#ffffff" },
  guirlande: ["v", "j", "u"],
  drapeau: [
    "uuuuuuuuuvvvvvvvvvvvvvvv",
    "uuuuxuuuuvvvvvvvvvvvvvvv",
    "uuuuxuuuuvvvvvvvvvvvvvvv",
    "uxxxxxxxujjjjjjjjjjjjjjj",
    "uuxxxxxuujjjjjjjjjjjjjjj",
    "uuuxxxuuujjjjjjjjjjjjjjj",
    "uuxxuxxuuvvvvvvvvvvvvvvv",
    "uuxuuuxuuvvvvvvvvvvvvvvv",
    "uuuuuuuuuvvvvvvvvvvvvvvv",
    "jjjjjjjjjjjjjjjjjjjjjjjj",
    "jjjjjjjjjjjjjjjjjjjjjjjj",
    "jjjjjjjjjjjjjjjjjjjjjjjj",
    "vvvvvvvvvvvvvvvvvvvvvvvv",
    "vvvvvvvvvvvvvvvvvvvvvvvv",
    "vvvvvvvvvvvvvvvvvvvvvvvv",
  ],
}];
