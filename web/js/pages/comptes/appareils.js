import {el} from '../../noyau/dom.js';
import {jour} from '../../noyau/format.js';
import {envoyer, lireSansMemoire} from '../../noyau/api.js';
import {dessiner} from '../../noyau/navigation.js';
import {dire, agir} from '../../composants/message.js';
import {champ, plusTard, carte} from '../../composants/base.js';

const copier = c =>
  el(
    '.commande',
    {},
    el('code', {}, c),
    el(
      'button.sec',
      {
        onclick: async () => {
          await navigator.clipboard.writeText(c);
          dire('Commande copiée.');
        },
      },
      'Copier',
    ),
  );

export function mesAppareils() {
  const zone = el('div'),
    ETAPES = [
      ['absent', 'Installer Tailscale'],
      ['arrete', 'Se connecter'],
      ['ferme', 'Partager l’app'],
      ['pret', 'Associer tes appareils'],
    ];
  const ETATS = {
    absent: () => [
      el(
        'p',
        {},
        'Installe Tailscale sur ce PC. Il crée un réseau privé et chiffré entre tes appareils, sans rien ouvrir sur Internet. La commande affiche un lien pour te connecter.',
      ),
      copier('sudo pacman -S tailscale && sudo systemctl enable --now tailscaled && sudo tailscale up'),
    ],
    arrete: () => [
      el('p', {}, 'Connecte ce PC à ton compte Tailscale. La commande affiche un lien à ouvrir.'),
      copier('sudo systemctl enable --now tailscaled && sudo tailscale up'),
    ],
    ferme: () => [
      el(
        'p',
        {},
        'Partage l’app avec tes appareils, et seulement eux. Si un lien s’affiche, ouvre-le pour activer le HTTPS.',
      ),
      copier(`sudo tailscale serve --bg ${location.port}`),
    ],
    pret: d => [
      el(
        'p',
        {},
        'Tout est prêt. Installe Tailscale sur l’iPhone ou le Mac avec le même compte, puis associe l’appareil.',
      ),
      el(
        'button.go',
        {onclick: agir(async () => jumeler(d, await envoyer('code', {mode: 'reel'})))},
        'Associer un appareil',
      ),
      inviter(d),
    ],
  };
  const jumeler = (d, r, qui) =>
    zone.replaceChildren(
      el(
        '.jumelage',
        {},
        r.qr ? el('img', {src: r.qr, alt: 'QR code à scanner', width: 190, height: 190}) : null,
        el(
          'div',
          {},
          qui && el('strong', {}, `Invitation pour ${qui}`),
          el(
            'p',
            {},
            'iPhone : scanne ce code avec l’appareil photo. Mac : ouvre ',
            el('code', {}, d.adresse),
            ' puis tape le code.',
          ),
          el('.geant', {}, r.code.slice(0, 4) + ' ' + r.code.slice(4)),
          el(
            'p.doux',
            {},
            'Valable 10 minutes. Sur iPhone : Partager, puis « Sur l’écran d’accueil ». L’icône redemandera ce même code une fois.',
          ),
          el('button.sec', {onclick: () => dessiner()}, 'Terminé'),
        ),
      ),
    );
  // Partage : l'invité voit les comptes cochés, et rien d'autre. Le tri se fait sur le serveur.
  const inviter = d =>
    d.comptes.length
      ? el(
          'details.partage',
          {},
          el('summary', {}, 'Partager des comptes avec quelqu’un'),
          el(
            'p.doux',
            {},
            'Cette personne verra le solde et les opérations des comptes cochés, sans pouvoir rien modifier. Tes autres comptes, tes notes, tes objectifs et tes titres restent invisibles pour elle.',
          ),
          el(
            'form',
            {
              onsubmit: agir(async ev => {
                const f = ev.target,
                  qui = f.elements.personne.value.trim(),
                  comptes = [...f.querySelectorAll('input[type=checkbox]:checked')].map(x => x.value);
                if (!comptes.length) throw Error('Coche au moins un compte à partager.');
                jumeler(d, await envoyer('code', {mode: 'reel', personne: qui, comptes}), qui);
              }),
            },
            champ('personne', {required: true, maxLength: 40, placeholder: 'ex. Alex'}, 'Son prénom'),
            el(
              'fieldset',
              {},
              el('legend', {}, 'Comptes à montrer'),
              d.comptes.map(([id, nom]) => el('label.coche-l', {}, el('input', {type: 'checkbox', value: id}), nom)),
            ),
            el('button.go', {}, 'Créer l’invitation'),
          ),
          el(
            'p.doux',
            {},
            'Elle a besoin de Tailscale sur son appareil : partage-lui cette machine depuis ',
            el(
              'a',
              {href: 'https://login.tailscale.com/admin/machines', target: '_blank', rel: 'noreferrer'},
              'ta console Tailscale',
            ),
            ' (bouton Share), avant de lui donner le code.',
          ),
        )
      : null;
  zone.append(
    plusTard(
      lireSansMemoire('/api/appareils'),
      d => [
        el(
          'ol.etapes',
          {},
          ETAPES.map(([k, t], i) => {
            const ici = ETAPES.findIndex(x => x[0] === d.etat);
            return el(
              'li',
              {className: i < ici ? 'fait' : i === ici ? 'ici' : '', ...(i === ici && {'aria-current': 'step'})},
              el('b', {}, i < ici ? '✓' : i + 1),
              t,
            );
          }),
        ),
        ...ETATS[d.etat](d),
        d.etat !== 'pret' ? el('button.lien', {onclick: () => dessiner()}, 'C’est fait, vérifier') : null,
        d.appareils.length
          ? el(
              'ul.liste',
              {style: 'margin-top:12px'},
              d.appareils.map(a =>
                el(
                  'li',
                  {},
                  el(
                    'div',
                    {},
                    a.nom,
                    el(
                      'small',
                      {},
                      `${a.partage ? `lecture seule : ${a.partage.join(', ') || 'plus aucun compte'} · ` : ''}associé le ${jour(a.cree)}, vu le ${jour(a.vu)}`,
                    ),
                  ),
                  el(
                    'button.lien',
                    {
                      onclick: agir(async () => {
                        if (confirm(`Retirer l’accès à « ${a.nom} » ?`)) {
                          await envoyer('appareil-supprimer', {mode: 'reel', id: a.id});
                          dessiner();
                        }
                      }),
                    },
                    'Retirer',
                  ),
                ),
              ),
            )
          : null,
        !d.permanent
          ? [
              el(
                'p.doux',
                {style: 'margin-top:12px'},
                'L’app s’arrête 30 minutes après la dernière visite. Pour la consulter à tout moment depuis tes appareils, lance-la à chaque ouverture de session avec cette commande :',
              ),
              copier(`systemctl --user enable --now "${d.service}"`),
            ]
          : null,
      ],
      110,
    ),
  );
  return carte('iPhone, Mac et autres appareils', zone);
}
