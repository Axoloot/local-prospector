// Fake small-business websites used by the tests.
export const SITES = {
  '/old': `<html><head><title>Boulangerie Martin</title>
    <script src="/js/jquery-1.8.3.min.js"></script></head>
    <body bgcolor="#fff"><table><tr><td><font face="Arial">Bienvenue à la Boulangerie Martin</font></td></tr></table>
    <table><tr><td>Pains, viennoiseries et gâteaux faits maison depuis 1987. Ouvert du mardi au dimanche.</td></tr></table>
    <table><tr><td><marquee>Nouveau : galettes des rois !</marquee></td></tr></table>
    <p>Copyright © 2014 Boulangerie Martin - Tous droits réservés</p></body></html>`,
  '/modern': `<!doctype html><html lang="fr"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Atelier Velo Lyon</title>
    <meta name="description" content="Réparation et vente de vélos à Lyon 3e, entretien rapide sur rendez-vous.">
    <meta property="og:title" content="Atelier Vélo Lyon">
    <script type="application/ld+json">{"@type":"LocalBusiness","dateModified":"${new Date().toISOString().slice(0, 10)}"}</script>
    </head><body><header><nav>Accueil</nav></header><main><section><h1>Atelier Vélo</h1>
    <img srcset="/a.webp 1x, /a@2x.webp 2x" src="/a.webp" alt="">
    <p>Réparation de vélos classiques et électriques. Devis gratuit, atelier ouvert du lundi au samedi, 12 rue Paul Bert.</p></section></main>
    <footer>© ${new Date().getFullYear()} Atelier Vélo</footer></body></html>`,
  '/vibe': `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Glow Studio</title><script type="module" src="/assets/index-a1b2c3.js"></script>
    <meta name="generator" content="lovable-tagger"></head><body>
    <div class="min-h-screen bg-gradient-to-br from-purple-500 px-4 py-8 rounded-2xl tracking-tight">
    <h1>✨ Elevate your beauty ✨</h1><h2>🌸 Une expérience unique 🌸</h2><h3>💅 Nos soins 💅</h3>
    <p>Unlock the potential of your skin with our cutting-edge treatments. Lorem ipsum dolor sit amet.</p>
    <p>Contact: example@email.com · (555) 123-4567</p><a href="https://lovable.dev">Edit with Lovable</a></div></body></html>`,
  '/parked': `<html><head><title>garage-dupont.fr</title></head><body><h1>Ce domaine est à vendre</h1><p>Contactez-nous.</p></body></html>`,
};
