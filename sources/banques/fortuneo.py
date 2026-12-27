"""Fortuneo : une fois l'écran de connexion passé, la page demande la liste de tes comptes comme elle le fait pour son propre affichage.

Seuls le type et le solde sortent de la page : ni nom, ni numéro, ni jeton."""
from sources.banques.navigateur import SiteBancaire

SCRIPT = r"""(async () => {
  if (location.origin !== ORIGINE || document.readyState !== 'complete') return null;
  const env = window.ENV_CONFIG;
  if (!env?.apigeeUrl || !env.apigeeApiKey) return null;
  if ([...document.querySelectorAll('input[type=password], input[autocomplete=one-time-code]')].some(e => e.getClientRects().length)) return {etat: 'connexion pas terminée'};
  if (window.__mbRes) return window.__mbRes;
  if (Date.now() - (window.__mbLu || 0) < 8000) return {etat: window.__mbEtat || 'lecture en cours', change: !!window.__mbChange};
  window.__mbLu = Date.now();
  const fin = (e, change = false) => { window.__mbEtat = e; window.__mbChange = change; return {etat: e, change}; };
  const TYPES = {'financialPortfolio.shareSavingsPlan': 'placement', 'financialPortfolio.ordinarySecurities': 'placement', 'financialPortfolio.lifeInsurance': 'placement',
    'financialPortfolio.retirementSavingsPlan': 'placement', 'financialPortfolio.mortgages': 'pret', 'banking.savings': 'epargne'};
  const bloc = k => { const s = k.endsWith('mortgages') ? 'remainingCapital' : 'balance'; return `${k.split('.')[1]} { accounts { id label type { label value } ... @defer { ${s} { amount currency } } } }`; };
  const cles = Object.keys(TYPES), partie = h => `${h} { ${cles.filter(k => k.startsWith(h + '.')).map(bloc).join(' ')} }`;
  let texte;
  try {
    const r = await fetch(env.apigeeUrl + '/account-items-bff/graphql', {method: 'POST', credentials: 'include', signal: AbortSignal.timeout(30000),
      headers: {apikey: env.apigeeApiKey, accept: 'multipart/mixed;deferSpec=20220824,application/json', 'content-type': 'application/json'},
      body: JSON.stringify({operationName: 'Equipment', variables: {}, query: `query Equipment { equipment { ${partie('financialPortfolio')} ${partie('banking')} } }`})});
    if (r.status === 401 || r.status === 403) return fin('connexion pas terminée');
    if (!r.ok) return fin('Fortuneo a répondu ' + r.status, [400, 404, 410].includes(r.status));
    texte = await r.text();
  } catch (e) { return fin('demande impossible (' + e.name + ')'); }
  try {
    // La réponse arrive en morceaux : une base, puis des soldes à placer selon « path ».
    const morceaux = texte.trimStart().startsWith('{') ? [texte] : texte.split(/(?:^|\r?\n)---(?:--)?\r?\n?/).map(x => x.slice(x.indexOf('{'))).filter(x => x.startsWith('{'));
    const lus = morceaux.map(x => JSON.parse(x)), base = lus[0]?.data;
    if (!base?.equipment) return fin(lus[0]?.errors ? 'Fortuneo a refusé la demande' : 'réponse sans liste', true);
    for (const c of lus.flatMap(x => x.incremental || [])) { let o = base; for (const k of c.path) o = o?.[k]; if (o && c.data) Object.assign(o, c.data); }
    const res = [];
    for (const [k, type] of Object.entries(TYPES)) { const [h, b] = k.split('.');
      for (const c of base.equipment[h]?.[b]?.accounts || []) res.push({id: String(c.id), type, banque: '', nom: c.type?.label || (type === 'pret' ? 'Prêt' : 'Compte'), solde: (c.balance || c.remainingCapital)?.amount ?? null}); }
    if (res.some(c => c.solde === null) && (window.__mbEssais = (window.__mbEssais || 0) + 1) < 3) return fin('soldes pas encore donnés par Fortuneo');
    return window.__mbRes = res;
  } catch (e) { return fin('réponse illisible (' + e.name + ')', true); }
})()"""

FORTUNEO = SiteBancaire(
    cle="fortuneo", nom="Fortuneo", origine="https://mabanque.fortuneo.fr", depart="/",
    script=SCRIPT)
