// Applique le thème mémorisé (clair/sombre) avant l'affichage, pour éviter un flash.
try {
  var t = localStorage.getItem('theme');
  if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
} catch (e) {}
