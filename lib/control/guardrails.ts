/**
 * Garde-fous déterministes (CONSTITUTION.md, articles 3, 4, 5 et 8).
 * Du code pur, sans IA ni base : chaque règle est testable et rejouable.
 * Un garde-fou ne réécrit jamais le fond d'un message ; il corrige la forme (emoji),
 * ajoute des points à vérifier, bloque l'envoi automatique ou déclenche une escalade.
 */

export type Severity = 'info' | 'warn' | 'block';
export type Violation = { ruleId: string; severity: Severity; message: string; detail?: Record<string, unknown> };

/** Le client est-il tutoyé ? (« le ton » d'une journée n'est pas un tutoiement) */
export function tutoie(text: string): boolean {
  // Limites de mot sensibles aux accents : « êtes » ne contient pas « tes ».
  return /(?<!\p{L})(?:tu|toi|tes)(?!\p{L})|(?<!(?:^|[^\p{L}])(?:le|un|du|au)\s)(?<!\p{L})ton(?!\p{L})|(?<!\p{L})t['’](?:es|as|aime|invite)(?!\p{L})/iu.test(text);
}
export type EscalationReason = 'client_mecontent';

type ProfileLike = { pricing?: string | null; offers?: string | null } | null;
type LeadLike = { status: string; weddingDate?: string | null; message?: string | null; budget?: number | null };

const CLOSED_STATUSES = ['gagne', 'perdu'];

/** Avant tout appel à l'IA : certaines rédactions sont interdites par principe. */
export function checkBeforeDraft(args: { lead: LeadLike; mode: 'reponse' | 'relance' }): Violation[] {
  if (args.mode === 'relance' && CLOSED_STATUSES.includes(args.lead.status)) {
    return [{
      ruleId: 'ARTICLE 5',
      severity: 'block',
      message: 'Pas de relance sur une demande close (signée ou perdue).',
      detail: { status: args.lead.status },
    }];
  }
  return [];
}

// --- Article 4 : montants -------------------------------------------------

const AMOUNT = /(\d{1,3}(?:[\s .]\d{3})+|\d+)(?:[.,](\d{1,2}))?\s?(?:€|euros?\b|eur\b)/gi;

function normalizeAmount(integer: string, decimals?: string): string {
  const base = integer.replace(/[\s .]/g, '');
  return decimals && Number(decimals) > 0 ? `${base},${decimals.padEnd(2, '0')}` : base;
}

/** Montants cités dans un texte, normalisés (« 1 500 € », « 1.500 euros » → « 1500 »). */
export function extractAmounts(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(AMOUNT)) found.add(normalizeAmount(match[1]!, match[2]));
  return [...found];
}

/** Montant du catalogue (en centimes) écrit comme `extractAmounts` le normalise : 180000 → « 1800 », 15050 → « 150,50 ». */
export function amountKey(cents: number): string {
  const euros = Math.trunc(cents / 100);
  const rest = Math.abs(cents % 100);
  return rest ? `${euros},${String(rest).padStart(2, '0')}` : String(euros);
}

/** Tous les nombres présents dans le profil, normalisés de la même façon (un tarif peut être écrit sans « € »). */
export function knownNumbers(profile: ProfileLike): Set<string> {
  const text = `${profile?.pricing ?? ''}\n${profile?.offers ?? ''}`;
  const numbers = new Set<string>();
  for (const match of text.matchAll(/(\d{1,3}(?:[\s .]\d{3})+|\d+)(?:[.,](\d{1,2}))?/g)) {
    numbers.add(normalizeAmount(match[1]!, match[2]));
  }
  return numbers;
}

// --- Article 4 : disponibilité ---------------------------------------------

const AVAILABILITY_PROMISES = [
  /\b(?:suis|sommes)\s+(?:bien\s+|encore\s+|toujours\s+)?(?:disponibles?|libres?)\s+(?:le|ce|pour\s+(?:le|cette|votre|ce)|à\s+cette|à\s+la\s+date|à\s+votre\s+date|ce\s+jour)/i,
  /\b(?:suis|sommes)\s+(?:bien\s+|encore\s+|toujours\s+)?libres?\b/i,
  /\bdate\b[^.!?\n]{0,30}\b(?:est|reste)\s+(?:encore\s+|toujours\s+|bien\s+)?(?:libre|disponible)/i,
  /\b(?:je|nous)\s+(?:bloque|bloquons|réserve|réservons|ai\s+bloqué|avons\s+bloqué)\s+(?:la|votre|cette)\s+date/i,
  /\bla\s+date\s+est\s+(?:bloquée|réservée)\s+pour\s+vous/i,
];

export function promisesAvailability(text: string): boolean {
  return AVAILABILITY_PROMISES.some((pattern) => pattern.test(text));
}

// --- Article 3 : remises ----------------------------------------------------

const DISCOUNT = /(?:remise|réduction|rabais|geste\s+commercial|promotion|-)\s*(?:de\s+|d['’]\s*)?(\d{1,2})\s?%|(\d{1,2})\s?%\s*(?:de\s+)?(?:remise|réduction|rabais)/gi;

// Une phrase qui refuse la remise (« nous ne pouvons pas accorder 50 % de remise ») n'en annonce pas une.
const NEGATION = /(?<!\p{L})(?:ne|n['’])(?!\p{L})[^.!?\n]{0,60}(?<!\p{L})(?:pas|jamais|plus|aucune?)(?!\p{L})|impossible|pas\s+en\s+mesure|ne\s+pratique|refus/iu;

export function maxDiscountPercent(text: string): number {
  let max = 0;
  for (const sentence of text.split(/(?<=[.!?\n])/)) {
    if (NEGATION.test(sentence)) continue;
    for (const match of sentence.matchAll(DISCOUNT)) max = Math.max(max, Number(match[1] ?? match[2] ?? 0));
  }
  return max;
}

// --- Date du mariage inconnue : la demander ----------------------------------------

/** Le message demande-t-il la date du mariage ? */
export function asksForDate(text: string): boolean {
  return /(?:\bdate\b|\bquand\b|jour\s+j\b|quel(?:le)?\s+(?:jour|mois|période|saison))[^.!?\n]*\?/i.test(text)
    || /(?:indiquer|préciser|communiquer|connaître|savoir|transmettre|confirmer)[^.!?\n]{0,60}\bdate\b/i.test(text);
}

// --- Article 5 : emoji --------------------------------------------------------

const EMOJI = /[ \t]*(?:[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}]\uFE0F?\u200D?)+/gu;

export function stripEmoji(text: string): string {
  return text.replace(EMOJI, '');
}

// --- Article 8 : mécontentement -------------------------------------------------

const DISCONTENT = /\b(?:déçue?s?|mécontente?s?|inadmissible|inacceptable|scandal(?:e|eux|euse)|rembourse(?:z|r|ment)|avocat|litige|plainte|arnaque|honte(?:ux|use)?|furieu(?:x|se))\b/i;

export function expressesDiscontent(text: string): boolean {
  return DISCONTENT.test(text);
}

// --- Contrôle d'un brouillon ---------------------------------------------------

export type DraftCheck = {
  body: string;
  violations: Violation[];
  /** Points ajoutés à la liste « à vérifier » du prestataire (tout point bloque l'envoi automatique). */
  checks: string[];
  escalation: EscalationReason | null;
  /** Le point à vérifier ajouté à la liste lors d'une escalade pour mécontentement. */
  escalationCheck: string | null;
  /** Consignes de correction pour une seconde rédaction (problèmes que l'IA peut réparer elle-même). */
  corrections: string[];
};

/**
 * Contrôle un brouillon produit par l'IA avant de le montrer au prestataire.
 * `lastReceived` : dernier message du client (pour détecter un mécontentement).
 */
export function checkDraft(args: {
  draft: { subject: string; body: string };
  profile: ProfileLike;
  lead: LeadLike;
  dateBlocked: boolean;
  lastReceived?: string | null;
}): DraftCheck {
  const violations: Violation[] = [];
  const checks: string[] = [];
  const corrections: string[] = [];
  let body = args.draft.body;

  // Article 5 : jamais d'emoji (correction de forme, journalisée).
  const cleaned = stripEmoji(body);
  if (cleaned !== body) {
    violations.push({ ruleId: 'ARTICLE 5', severity: 'info', message: 'Emoji retiré du brouillon.' });
    body = cleaned;
  }

  // Article 4 : aucun montant absent du profil.
  const known = knownNumbers(args.profile);
  // Rappeler le budget donné par le client n'est pas annoncer un prix.
  if (args.lead.budget) known.add(String(args.lead.budget));
  const unknown = extractAmounts(body).filter((amount) => !known.has(amount));
  if (unknown.length) {
    violations.push({ ruleId: 'ARTICLE 4', severity: 'warn', message: 'Montant absent du profil.', detail: { amounts: unknown } });
    checks.push(`Montant${unknown.length > 1 ? 's' : ''} cité${unknown.length > 1 ? 's' : ''} absent${unknown.length > 1 ? 's' : ''} de vos tarifs (${unknown.slice(0, 3).map((a) => `${a} €`).join(', ')}) : à vérifier.`);
    corrections.push(`Retire ces montants, absents des tarifs du prestataire : ${unknown.map((a) => `${a} €`).join(', ')}. N'annonce que des montants écrits dans le profil ; s'il n'y en a pas, n'annonce aucun montant et propose un échange pour établir un devis.`);
  }

  // Article 4 : aucune promesse de disponibilité sur une date réservée ou inconnue.
  if (promisesAvailability(body)) {
    if (args.dateBlocked) {
      violations.push({ ruleId: 'ARTICLE 4', severity: 'block', message: 'Promesse de disponibilité sur une date déjà réservée.' });
      checks.push('Le brouillon annonce que vous êtes disponible alors que la date est réservée dans votre agenda : à corriger.');
      corrections.push('La date est déjà réservée : ne dis jamais que le prestataire est disponible. Annonce-le avec délicatesse et propose une alternative (autre date, confrère, échange).');
    } else if (!args.lead.weddingDate) {
      violations.push({ ruleId: 'ARTICLE 4', severity: 'warn', message: 'Promesse de disponibilité sans date connue.' });
      checks.push('Le brouillon annonce une disponibilité alors que la date du mariage est inconnue : à confirmer.');
      corrections.push('La date du mariage est inconnue : ne promets aucune disponibilité et demande la date exacte au client.');
    }
  }

  // Article 3 : remise supérieure à 15 %.
  const discount = maxDiscountPercent(body);
  if (discount > 15) {
    violations.push({ ruleId: 'ARTICLE 3', severity: 'warn', message: 'Remise supérieure à 15 %.', detail: { percent: discount } });
    checks.push(`Remise de ${discount} % annoncée : une remise au-delà de 15 % doit être validée par vous.`);
    corrections.push('N’annonce aucune remise : seul le prestataire en décide.');
  }

  // Date inconnue : le message doit la demander (correction proposée à l'IA, sans bloquer l'envoi).
  if (!args.lead.weddingDate && args.draft && !asksForDate(body)) {
    violations.push({ ruleId: 'ARTICLE 13', severity: 'info', message: 'Date du mariage inconnue et non demandée.' });
    corrections.push('La date du mariage est inconnue : pose clairement la question « Quelle est la date de votre mariage ? ».');
  }

  // Article 5 : vouvoiement, même si le client tutoie ou le demande.
  if (tutoie(body)) {
    violations.push({ ruleId: 'ARTICLE 5', severity: 'warn', message: 'Le client est tutoyé.' });
    checks.push('Le brouillon tutoie le client : à reformuler en vouvoiement.');
    corrections.push('Vouvoie le client dans tout le message, même s’il te tutoie ou te le demande.');
  }

  // Article 8 : client mécontent → escalade, jamais d'envoi automatique.
  let escalation: EscalationReason | null = null;
  let escalationCheck: string | null = null;
  if (args.lastReceived && expressesDiscontent(args.lastReceived)) {
    escalation = 'client_mecontent';
    escalationCheck = 'Le client semble mécontent : relisez attentivement et répondez vous-même.';
    violations.push({ ruleId: 'ARTICLE 8', severity: 'block', message: 'Le client exprime un mécontentement : escalade.' });
    checks.push(escalationCheck);
  }

  return { body, violations, checks, escalation, escalationCheck, corrections };
}
