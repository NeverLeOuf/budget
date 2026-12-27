"""BoursoBank : épargne, placements et prêts, lus dans la liste des comptes de la page.

Structure repérée grâce au projet Picsou Finance et à azerpas/bourso-api."""
from sources.banques.navigateur import SiteBancaire

SCRIPT = r"""(async () => {
  if (location.origin !== ORIGINE) return null;
  const SECTIONS = {savings: 'epargne', trading: 'placement', insurance: 'placement', assurance: 'placement', loan: 'pret'};
  const choix = ['bank', ...Object.keys(SECTIONS)].map(s => `[data-summary-${s}]`).join();
  let doc = document;
  if (!doc.querySelector(choix)) {
    // Connecté, mais sur une autre page : demander la liste, une seule fois par page.
    if (/^\/(connexion|securisation)/.test(location.pathname) || document.querySelector('input[type=password]')
        || document.readyState !== 'complete') return null;
    if (window.__budget !== undefined) return window.__budget;
    window.__budget = null;
    const r = await fetch('/dashboard/liste-comptes?rumroute=dashboard.new_accounts&_hinclude=1');
    if (!r.ok || r.redirected) return null;
    doc = new DOMParser().parseFromString(await r.text(), 'text/html');
    if (!doc.querySelector(choix)) return window.__budget = {etat: 'liste des comptes introuvable', change: true};
  }
  const texte = n => (n ? n.textContent : '').replace(/\s+/g, ' ').trim();
  const comptes = [];
  for (const [s, type] of Object.entries(SECTIONS))
    for (const a of doc.querySelectorAll(`[data-summary-${s}] a.c-info-box__link-wrapper`)) {
      const l = a.querySelector('.c-info-box__account-label');
      comptes.push({type, nom: texte(l), solde: texte(a.querySelector('.c-info-box__account-balance')),
        banque: texte(a.querySelector('.c-info-box__account-sub-label')), id: l ? l.dataset.accountLabel || '' : ''});
    }
  if (doc !== document) window.__budget = comptes;
  return comptes;
})()"""

BOURSOBANK = SiteBancaire(
    cle="bourso", nom="BoursoBank", origine="https://clients.boursobank.com", depart="/connexion/",
    siens=("BOURSOBANK", "BOURSORAMA", "BOURSORAMA BANQUE", ""),
    script=SCRIPT)
