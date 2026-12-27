// Lu avant l'affichage de la page : elle s'ouvre directement avec le thème choisi, sans éclair blanc. Ce n'est pas un module.
(() => {
  const {theme, preset} = localStorage;
  if (['clair', 'sombre'].includes(theme)) document.documentElement.dataset.theme = theme;
  if (/^[a-z]+$/.test(preset || '')) document.documentElement.dataset.preset = preset;
})();
