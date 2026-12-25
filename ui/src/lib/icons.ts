// Icônes proposées pour personnaliser un agent ou un projet.
import { Bot, Box, Bug, Cloud, Code, Cpu, CreditCard, Database, FlaskConical, Gamepad2, Globe, Layers, LayoutTemplate, Lock, Mail, Palette, Rocket, Search, Server, ShoppingCart, Smartphone, Sparkles, Terminal, Wrench, type LucideIcon } from "lucide-react";

export const ICONS: Record<string, [LucideIcon, string]> = {
  server: [Server, "Serveur"], database: [Database, "Base de données"], layout: [LayoutTemplate, "Écran"], globe: [Globe, "Web"], smartphone: [Smartphone, "Mobile"], code: [Code, "Code"],
  terminal: [Terminal, "Terminal"], cloud: [Cloud, "Cloud"], cpu: [Cpu, "Processeur"], lock: [Lock, "Sécurité"], card: [CreditCard, "Paiement"], cart: [ShoppingCart, "Boutique"],
  mail: [Mail, "Courrier"], search: [Search, "Recherche"], flask: [FlaskConical, "Tests"], bug: [Bug, "Bugs"], palette: [Palette, "Design"], layers: [Layers, "Couches"],
  box: [Box, "Paquet"], wrench: [Wrench, "Outils"], rocket: [Rocket, "Lancement"], sparkles: [Sparkles, "IA"], game: [Gamepad2, "Jeu"], bot: [Bot, "Robot"],
};
