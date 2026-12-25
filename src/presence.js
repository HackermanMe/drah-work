// L'utilisateur est-il devant l'interface ? Sert à ne pas doubler sur Telegram ce qu'il a déjà sous les yeux.
let seen = 0;
export const here = () => { seen = Date.now(); };
export const gone = () => { seen = 0; };
export const away = (now = Date.now()) => now - seen > 150_000; // l'interface donne un signe toutes les minutes tant qu'elle est utilisée
