// Italian catalogue for dice and badges. RU falls back to the Russian strings from engine/*.js.
// Chrome 74 safe: no optional chaining, nullish coalescing or replaceAll.
import { getLang } from './i18n.js';

// id: [name, short name, description]
const DICE_IT = {
  normal: ['Dado normale', 'Normale', 'Un normale dado da gioco.'],
  antioch: ['Dado di Sant\'Antioco', 'Sant\'Antioco', 'Sul dado di Sant\'Antioco esce sempre un tre. Non un due, e di certo non un quattro.'],
  painted: ['Dado dipinto', 'Dipinto', 'Uno dei dadi dipinti con metodi moderni che nascondono il tentativo di bilanciarlo.'],
  lucky: ['Dado fortunato', 'Fortunato', 'Un dado che porta fortuna anche più spesso di quanto ti aspetti.'],
  sad_trickster: ['Dado del triste imbroglione', 'Imbroglione', 'Un dado blu, triste come il suo primo proprietario.'],
  charioteer: ['Dado dell\'auriga', 'Auriga', 'La leggenda vuole che questo dado appartenesse al celebre auriga romano Arnulfo, la cui tattica era stancare l\'avversario e cullarlo nel sonno.'],
  even: ['Dado pari', 'Pari', 'Dado truccato su cui escono più spesso i numeri pari.'],
  odd: ['Dado dispari', 'Dispari', 'Dado truccato su cui escono sempre numeri dispari. Be\', quasi sempre.'],
  loaded: ['Dado piombato', 'Piombato', 'Un dado misterioso. Esce con sospetta frequenza l\'1.'],
  shrewd_cheat: ['Dado dell\'astuto furfante', 'Furfante', 'Su questo dado ha lavorato un vero maestro. È appesantito al punto giusto, ma in modo del tutto invisibile.'],
  unbalanced: ['Dado sbilanciato', 'Sbilanciato', 'Un dado in cui qualcuno ha provato a versare il piombo, ma senza grande successo.'],
  diminishing: ['Dado calante', 'Calante', 'Un dado con il baricentro leggermente spostato. A vederlo è quasi impossibile distinguerlo da uno normale.'],
  unlucky: ['Dado sfortunato', 'Sfortunato', 'Si dice che la sfortuna colpisca forte. Dopo una partita con questo dado ti verrà voglia di schiaffeggiarti da solo.'],
  stripping: ['Dado spogliarello', 'Spogliarello', 'La leggenda vuole che questo dado aiuti a spogliare più di una ragazza.'],
  holy_trinity: ['Dado della Santissima Trinità', 'Trinità', 'Un dado consacrato che celebra la Santissima Trinità. Escono spesso i tre.'],
  lu: ['Dado di Lu', 'Lu', 'Il primo dei tre dadi demoniaci. Se Lu, Qi e Fer vengono lanciati insieme, il sei esce più spesso: 38% invece del 29%. Se una delle sorelle è messa da parte, le altre restano normali dadi truccati.'],
  qi: ['Dado di Qi', 'Qi', 'Il secondo dei dadi demoniaci. Ama perdersi, ma insieme alle sue sorelle è fortissimo. Se Lu, Qi e Fer vengono lanciati insieme, il sei esce più spesso: 38% invece del 29%. Se una delle sorelle è messa da parte, le altre restano normali dadi truccati.'],
  fer: ['Dado di Fer', 'Fer', 'Il terzo e ultimo dado demoniaco. Se Lu, Qi e Fer vengono lanciati insieme, il sei esce più spesso: 38% invece del 29%. Se una delle sorelle è messa da parte, le altre restano normali dadi truccati.'],
  royal: ['Dado reale', 'Reale', 'A un re un dado truccato non serve: ha sempre ragione e non può perdere in alcun modo.'],
  mathematician: ['Dado del matematico', 'Matematico', 'Un dado appesantito secondo gli scritti di un matematico dimenticato. Forse è più adatto a risolvere equazioni.'],
  triple: ['Dado del tre', 'Tre', 'Per qualche motivo su questo dado esce sempre un tre. Chissà perché?'],
  aranki: ['Dado di Aranka', 'Aranka', 'Aranka mi ha dato questo dado per giocare più facilmente contro suo marito.'],
  greasy: ['Dado unto', 'Unto', 'Un dado più affidabile del normale, ma non fidarti ciecamente.'],
  dirty: ['Dado sporco', 'Sporco', 'Con questo dado finisci dritto in un fosso. E magari con la faccia nel fango.'],
  grozav_lucky: ['Dado fortunato di Grozav', 'Grozav', 'Non porta poi tanta fortuna, ma non ditelo a nessuno!'],
  swindler: ['Dado degli imbroglioni', 'Imbroglioni', 'Un dado truccato fatto male. Si vede subito che è storto.'],
  lucky_alt: ['Dado fortunato', 'Fortunato', 'Se la fortuna ti sorride, ricambiala. Altrimenti sembrerà tutto sospetto.'],
  pie: ['Torta a forma di dado', 'Torta', 'Non è molto appetitosa, ma sai già che escono più spesso valori bassi.'],
  unlucky_alt: ['Dado sfortunato', 'Sfortunato', 'Capita che la fortuna sia dalla tua parte, e capita di no. Con questo dado i «no» saranno sempre più numerosi.'],
  pearl: ['Dado di madreperla', 'Madreperla', 'Un dado di madreperla che brilla alla luce.'],
  devil_head: ['Dado con la testa del diavolo', 'Diavolo', 'Un dado che al tatto sembra caldo. Al posto dell\'uno ha la testa del diavolo.'],
  hugo: ['Dado di Hugo', 'Hugo', 'Il dado del più fedele abituale della «Tana». C\'è il suo ritratto.'],
  molar: ['Dado di molare', 'Molare', 'Meglio non scoprire da dove viene.'],
  wisdom_tooth: ['Dado di dente del giudizio', 'Giudizio', 'Un dado ricavato da un dente del giudizio.'],
  tooth: ['Dado di dente', 'Dente', 'Un dado ricavato da un molare.'],
  st_stefan: ['Dado di Santo Stefano', 'S. Stefano', 'Benedetto da Santo Stefano in persona. Garantisce che ti usciranno numeri vincenti.'],
  kingdom_heaven: ['Dado del Regno dei Cieli', 'Regno', 'Un dado consacrato che promette la via per il Regno dei Cieli. L\'uno esce più spesso delle altre facce.'],
  artist_g: ['Dado d\'artista (verde)', 'Artista', 'Un dado dipinto di verde da un artista.'],
  artist_r: ['Dado d\'artista (rosso)', 'Artista', 'Un dado dipinto di rosso da un artista.'],
  artist_b: ['Dado d\'artista (blu)', 'Artista', 'Un dado dipinto di blu da un artista.'],
  italia_sunny_edition: ['Dado del Nobile Don Grazimille', 'Grazimille', 'Un dado regalo speciale nei colori della gualdrappa scarlatta con un cavallo nero rampante — un ringraziamento agli amici dall\'Italia. Dado onesto, disponibile in qualsiasi modalità.'],
  italia_tricolore: ['Dado del Tricolore Italiano', 'Italia', 'Un dado regalo speciale nei colori della bandiera italiana con un cavallo nero rampante — un ringraziamento agli amici dall\'Italia. Dado onesto, disponibile in qualsiasi modalità.'],
};

// id: [name, description template]
const BADGE_IT = {
  doubling: ['Stemma del raddoppio', 'Raddoppia i punti dei dadi che metti da parte successivamente.'],
  resurrection: ['Stemma della resurrezione', 'Salva dal farkle: i dadi sul tavolo vengono rilanciati e i punti del turno restano tuoi.'],
  transmutation: ['Stemma della trasmutazione', 'Trasforma il dado scelto sul tavolo in un cinque.'],
  fortune: ['Stemma della fortuna', 'Rilancia {rerollDice} sul tavolo.'],
  might: ['Stemma della forza', 'A inizio turno aggiunge un settimo dado: per tutto il turno lanci sette dadi.'],
  warlord: ['Stemma del condottiero', 'I punti del turno che incassi crescono del {bankBonus}%.'],
  exchange: ['Stemma dello scambio', 'Rilancia un dado scelto sul tavolo.'],
  bird_king: ['Stemma del Re degli Uccelli', 'A inizio turno aggiunge un settimo dado per tutto il turno.'],
  wedding: ['Stemma del matrimonio', 'Rilancia {rerollDice} sul tavolo.'],
  headstart: ['Stemma del vantaggio', 'Inizi la partita con {startBonus} punti già sul conto.'],
  defence: ['Stemma della difesa', 'Annulla le attivazioni dello stemma dell\'avversario: la carica si consuma, ma senza effetto. Scudi: {shield}.'],
  emperor: ['Stemma dell\'imperatore', 'Tre uni insieme danno 2000 punti invece di 1000.'],
  carpenter: ['Stemma dell\'onore del falegname', 'Nuova combinazione «Taglio»: un tre e un cinque insieme danno 150 punti.'],
  executioner: ['Stemma dell\'onore del boia', 'Nuova combinazione «Forca»: quattro, cinque e sei insieme danno 500 punti.'],
};

const RU_SHORT = {
  pie: 'Пирог',
  normal: 'Обычная',
  italia_sunny_edition: 'Грацимилле',
  italia_tricolore: 'Италия',
};

const BOT_NAMES_IT = {
  'Индро из Скалицы': 'Henry di Skalitz',
  'Индержих': 'Henry',
  'Ян Птачек': 'Hans Capon',
  'Ян Жижка': 'Jan Žižka',
  'Льюис Хэмилтон': 'Lewis Hamilton',
  'Макс Ферстаппен': 'Max Verstappen',
  'Шарль Леклер': 'Charles Leclerc',
  'Ландо Норрис': 'Lando Norris',
  'Айртон Сенна': 'Ayrton Senna',
  'Михаэль Шумахер': 'Michael Schumacher',
  'Фернандо Алонсо': 'Fernando Alonso',
  'Себастьян Феттель': 'Sebastian Vettel',
  'Магнус Карлсен': 'Magnus Carlsen',
  'Хикару Накамура': 'Hikaru Nakamura',
  'Гарри Каспаров': 'Garry Kasparov',
  'Бобби Фишер': 'Bobby Fischer',
  'Анатолий Карпов': 'Anatoly Karpov',
};

function stripRuName(name) {
  const s = String(name || '')
    .replace(/(^|\s)(игральная\s+)?кость(\s|$)/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : String(name || '');
}

function isIt() {
  return getLang() === 'it';
}

export function localizedDieName(dt) {
  if (!dt) return '';
  if (!isIt()) return dt.name || '';
  const e = DICE_IT[dt.id];
  return e ? e[0] : (dt.name || '');
}

export function localizedDieDesc(dt) {
  if (!dt) return '';
  if (!isIt()) return dt.description || '';
  const e = DICE_IT[dt.id];
  return e ? e[2] : (dt.description || '');
}

export function localizedDieShortName(dt) {
  if (!dt) return '';
  if (isIt()) {
    const e = DICE_IT[dt.id];
    return e ? e[1] : (dt.name || '');
  }
  if (RU_SHORT[dt.id]) return RU_SHORT[dt.id];
  return stripRuName(dt.name);
}

export function localizedBotName(name) {
  if (!name || !isIt()) return name || '';
  return Object.prototype.hasOwnProperty.call(BOT_NAMES_IT, name) ? BOT_NAMES_IT[name] : name;
}

export function localizedBadgeName(b) {
  if (!b) return '';
  if (!isIt()) return b.name || '';
  const e = BADGE_IT[b.id];
  return e ? e[0] : (b.name || '');
}

function badgeValues(b, tier) {
  const own = b.stats || (b.tiers && (b.tiers[tier] || b.tiers.tin)) || {};
  const rerollMax = own.rerollMax || 1;
  return {
    bankBonus: Math.round(((own.bankMultiplier || 1) - 1) * 100),
    startBonus: own.startBonus || 0,
    shield: own.shield || 0,
    rerollDice: rerollMax === 1 ? 'un dado scelto' : 'fino a ' + rerollMax + ' dadi scelti',
  };
}

export function localizedBadgeDesc(b, tier) {
  if (!b) return '';
  if (!isIt()) return b.description || '';
  const e = BADGE_IT[b.id];
  if (!e) return b.description || '';
  const values = badgeValues(b, tier);
  return e[1].replace(/\{(\w+)\}/g, function (m, key) {
    return values[key] !== undefined ? String(values[key]) : m;
  });
}
