import {
  pgTable,
  type AnyPgColumn,
  serial,
  varchar,
  text,
  timestamp,
  integer,
  bigint,
  boolean,
  date,
  jsonb,
  numeric,
  uniqueIndex,
  index,
  customType,
} from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull().default(''),
  email: varchar('email', { length: 255 }).notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  googleSubject: varchar('google_subject', { length: 255 }).unique(),
  passwordHash: text('password_hash').notNull().default(''),
  role: varchar('role', { length: 20 }).notNull().default('member'),
  /** « compte » : une personne avec son e-mail ; « profil » : créé par le propriétaire, ouvert sur un appareil par QR code. */
  kind: varchar('kind', { length: 20 }).$type<UserKind>().notNull().default('compte'),
  /** Appareils déconnectés : toute session ouverte avant cette date est refusée. */
  sessionsValidAfter: timestamp('sessions_valid_after'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  deletedAt: timestamp('deleted_at'),
});

export const USER_KINDS = ['compte', 'profil'] as const;
export type UserKind = (typeof USER_KINDS)[number];

export const authAccounts = pgTable('auth_accounts', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (t) => [uniqueIndex('auth_accounts_provider_account_idx').on(t.providerId, t.accountId)]);

export const authSessions = pgTable('auth_sessions', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  ipAddress: varchar('ip_address', { length: 255 }),
  userAgent: text('user_agent'),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
});

export const authVerifications = pgTable('auth_verifications', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const teams = pgTable('teams', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
  stripeCustomerId: text('stripe_customer_id').unique(),
  stripeSubscriptionId: text('stripe_subscription_id').unique(),
  stripeProductId: text('stripe_product_id'),
  planName: varchar('plan_name', { length: 50 }),
  subscriptionStatus: varchar('subscription_status', { length: 20 }),
  // Adresse de réception des demandes : <jeton>@domaine ou URL de webhook.
  inboundToken: varchar('inbound_token', { length: 32 }).unique(),
  // Automatisations
  autoDraft: boolean('auto_draft').notNull().default(true),
  autoFollowUp: boolean('auto_follow_up').notNull().default(false),
  // Envoi automatique de la première réponse (e-mail) quand l’IA est sûre d’elle.
  autoReply: boolean('auto_reply').notNull().default(false),
  followUpDays: jsonb('follow_up_days').$type<number[]>().notNull().default([3, 7]),
  /** Expéditeurs dont les e-mails sont des demandes (domaines ou adresses), en plus de Mariages.net. */
  leadSenders: jsonb('lead_senders').$type<string[]>().notNull().default([]),
  /** Relances : fuseau de l'espace, heure d'envoi (0-23, locale), jours ouvrés seulement. */
  timezone: varchar('timezone', { length: 40 }).notNull().default('Europe/Paris'),
  followUpHour: integer('follow_up_hour').notNull().default(9),
  followUpWeekdaysOnly: boolean('follow_up_weekdays_only').notNull().default(true),
});

export const passwordResets = pgTable('password_resets', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
});

export const LEAD_STATUSES = ['nouveau', 'repondu', 'rdv', 'devis', 'gagne', 'perdu'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const leads = pgTable(
  'leads',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    coupleName: varchar('couple_name', { length: 160 }).notNull(),
    email: varchar('email', { length: 255 }),
    phone: varchar('phone', { length: 40 }),
    weddingDate: date('wedding_date'),
    guests: integer('guests'),
    location: varchar('location', { length: 200 }),
    budget: integer('budget'),
    message: text('message'),
    source: varchar('source', { length: 20 }).notNull().default('manuel'),
    externalId: varchar('external_id', { length: 255 }),
    status: varchar('status', { length: 20 }).$type<LeadStatus>().notNull().default('nouveau'),
    signedAmount: integer('signed_amount'),
    depositReceived: boolean('deposit_received').notNull().default(false),
    dateConflict: boolean('date_conflict').notNull().default(false),
    followUpCount: integer('follow_up_count').notNull().default(0),
    nextFollowUpAt: timestamp('next_follow_up_at'),
    firstResponseAt: timestamp('first_response_at'),
    lastContactAt: timestamp('last_contact_at'),
    /** Dernière ouverture de la conversation par le prestataire (pastille « nouveau message » du portail). */
    lastViewedAt: timestamp('last_viewed_at'),
    notes: text('notes'),
    /** Motif de perte (déterminé par le prestataire, jamais par l'IA) : sert aux analyses et à la mémoire. */
    lossReason: varchar('loss_reason', { length: 60 }),
    /** Lien vers la conversation sur la plateforme (Mariages.net), lu dans l'e-mail de notification. */
    sourceUrl: varchar('source_url', { length: 500 }),
    googleCalendarEventId: varchar('google_calendar_event_id', { length: 255 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('leads_team_status_idx').on(t.teamId, t.status),
    uniqueIndex('leads_team_external_idx').on(t.teamId, t.externalId),
  ]
);

export const leadMessages = pgTable(
  'lead_messages',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
    // received = message du couple, draft = brouillon à valider, sent = envoyé par le pro
    kind: varchar('kind', { length: 10 }).$type<'received' | 'draft' | 'sent'>().notNull(),
    subject: varchar('subject', { length: 255 }),
    body: text('body').notNull(),
    aiGenerated: boolean('ai_generated').notNull().default(false),
    isFollowUp: boolean('is_follow_up').notNull().default(false),
    // Identifiant de l'e-mail d'origine : un même e-mail reçu deux fois n'est enregistré qu'une fois.
    externalId: varchar('external_id', { length: 255 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('lead_messages_lead_idx').on(t.leadId), uniqueIndex('lead_messages_team_external_idx').on(t.teamId, t.externalId)]
);

// Destinations du connecteur : où prévenir le professionnel (Discord, Telegram, webhook, Google…).
export const destinations = pgTable('destinations', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  kind: varchar('kind', { length: 24 }).notNull(),
  label: varchar('label', { length: 100 }).notNull(),
  config: jsonb('config').$type<Record<string, string>>().notNull().default({}),
  enabled: boolean('enabled').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

// Boîte « À traiter » : une notification par événement ; le pro génère une réponse IA, répond, ou ferme (✕) pour plus tard.
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 20 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body').notNull(),
    // open = à traiter, later = fermée (✕) pour répondre plus tard, done = traitée
    status: varchar('status', { length: 10 }).$type<'open' | 'later' | 'done'>().notNull().default('open'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('notifications_team_status_idx').on(t.teamId, t.status)]
);

// Rapports périodiques (indicateurs, critères évalués, diagnostic) établis automatiquement.
export const reports = pgTable(
  'reports',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    metrics: jsonb('metrics').$type<Record<string, unknown>>().notNull(),
    criteria: jsonb('criteria').$type<Record<string, unknown>[]>().notNull(),
    diagnosis: jsonb('diagnosis').$type<{ works: string[]; fails: string[]; actions: string[] }>().notNull(),
    suggestedTargets: jsonb('suggested_targets').$type<Record<string, number>>().notNull(),
    narrative: text('narrative'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('reports_team_idx').on(t.teamId, t.createdAt)]
);

export const templates = pgTable('templates', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  name: varchar('name', { length: 100 }).notNull(),
  kind: varchar('kind', { length: 20 }).$type<'reponse' | 'relance'>().notNull().default('reponse'),
  subject: varchar('subject', { length: 255 }).notNull(),
  body: text('body').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const businessProfiles = pgTable('business_profiles', {
  teamId: integer('team_id').primaryKey().references(() => teams.id, { onDelete: 'cascade' }),
  trade: varchar('trade', { length: 100 }),
  city: varchar('city', { length: 100 }),
  serviceArea: varchar('service_area', { length: 200 }),
  description: text('description'),
  offers: text('offers'),
  pricing: text('pricing'),
  tone: varchar('tone', { length: 20 }).notNull().default('chaleureux'),
  signature: text('signature'),
  replyEmail: varchar('reply_email', { length: 255 }),
  phone: varchar('phone', { length: 40 }),
  website: varchar('website', { length: 255 }),
  // Critères d'évaluation fixés par le pro : objectifs chiffrés + consignes libres pour l'IA.
  evaluation: jsonb('evaluation').$type<{ targets?: Record<string, number>; notes?: string }>().notNull().default({}),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const blockedDates = pgTable(
  'blocked_dates',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    note: varchar('note', { length: 120 }),
  },
  (t) => [uniqueIndex('blocked_dates_team_day_idx').on(t.teamId, t.day)]
);

export type PriceExtra = { name: string; priceCents: number };
export type PriceAttachment = { name: string; url: string; driveFileId?: string; mimeType?: string };

export const priceItems = pgTable(
  'price_items',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 160 }).notNull(),
    description: varchar('description', { length: 2000 }),
    /** Catégorie libre (« Menus », « Boissons », « Location »…), pour ranger la bibliothèque. */
    category: varchar('category', { length: 80 }),
    priceCents: integer('price_cents').notNull(),
    unit: varchar('unit', { length: 40 }).notNull().default('forfait'),
    /** Taux de TVA en pour cent, deux décimales au plus (20, 10, 5,5, 2,1…). */
    vatRate: numeric('vat_rate', { precision: 5, scale: 2, mode: 'number' }).notNull().default(20),
    /** Durée de la prestation, si elle compte (séance, animation…). */
    durationMinutes: integer('duration_minutes'),
    /** Quantité proposée par défaut dans un devis. */
    defaultQuantity: integer('default_quantity'),
    /** Options payantes en plus (nom et prix du catalogue, jamais de l'IA). */
    options: jsonb('options').$type<PriceExtra[]>().notNull().default([]),
    /** Variantes (formules) avec leur propre prix. */
    variants: jsonb('variants').$type<PriceExtra[]>().notNull().default([]),
    conditions: text('conditions'),
    /** Images ou documents : liens vers des fichiers du Drive du prestataire. */
    attachments: jsonb('attachments').$type<PriceAttachment[]>().notNull().default([]),
    active: boolean('active').notNull().default(true),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('price_items_team_active_idx').on(t.teamId, t.active)]
);

export type QuoteStatus = 'BROUILLON' | 'ENVOYÉ' | 'VU' | 'SIGNÉ';
export const QUOTE_STATUSES = ['BROUILLON', 'ENVOYÉ', 'VU', 'SIGNÉ'] as const;
export type QuoteLine = {
  priceItemId: number;
  name: string;
  unit: string;
  quantity: number;
  unitPriceCents: number;
  vatRate: number;
};

export const quotes = pgTable(
  'quotes',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
    lines: jsonb('lines').$type<QuoteLine[]>().notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
    discountPercent: integer('discount_percent').notNull().default(0),
    discountCents: integer('discount_cents').notNull().default(0),
    taxCents: integer('tax_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
    validUntil: date('valid_until').notNull(),
    status: varchar('status', { length: 20 }).$type<QuoteStatus>().notNull().default('BROUILLON'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    /** « Non merci » à la proposition de préparer les tâches de ce devis signé : elle ne revient pas. */
    tasksDeclinedAt: timestamp('tasks_declined_at'),
  },
  (t) => [index('quotes_team_lead_idx').on(t.teamId, t.leadId), index('quotes_team_created_idx').on(t.teamId, t.createdAt)]
);

export const usageCounters = pgTable(
  'usage_counters',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    month: varchar('month', { length: 7 }).notNull(),
    aiDrafts: integer('ai_drafts').notNull().default(0),
    leads: integer('leads').notNull().default(0),
  },
  (t) => [uniqueIndex('usage_team_month_idx').on(t.teamId, t.month)]
);

export const teamMembers = pgTable('team_members', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  role: varchar('role', { length: 50 }).notNull(),
  /** Métier dans l'équipe (« Cuisinier », « Coordination »…) : sert à confier les tâches à la bonne personne. */
  job: varchar('job', { length: 60 }),
  joinedAt: timestamp('joined_at').notNull().defaultNow(),
});

/** Modèles de préremplissage d'un nouveau tableau : les colonnes que le prestataire veut retrouver (sans données). */
export const sheetTemplates = pgTable(
  'sheet_templates',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 100 }).notNull(),
    columns: jsonb('columns').$type<string[]>().notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('sheet_templates_team_idx').on(t.teamId)],
);

/** Données d'Aumatly qu'un tableau peut reprendre (et garder à jour). */
export const SHEET_SOURCES = ['clients', 'devis', 'prestations', 'taches'] as const;
export type SheetSource = (typeof SHEET_SOURCES)[number];

/**
 * Tableaux tenus à jour par Aumatly : créés après la validation du prestataire (« Voulez-vous créer… ? » ou « + Nouveau
 * tableau »), réécrits quand les données changent. `refuse` : proposition déclinée (ou tableau supprimé), Aumatly ne la
 * refait pas.
 */
export const managedSpreadsheets = pgTable(
  'managed_spreadsheets',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    source: varchar('source', { length: 20 }).$type<SheetSource>().notNull(),
    status: varchar('status', { length: 20 }).$type<'actif' | 'refuse'>().notNull().default('actif'),
    spreadsheetId: varchar('spreadsheet_id', { length: 200 }),
    /** Onglet réécrit par Aumatly (les autres onglets du tableau restent au prestataire). */
    sheetId: integer('sheet_id'),
    title: varchar('title', { length: 200 }),
    contentHash: varchar('content_hash', { length: 64 }),
    lastSyncedAt: timestamp('last_synced_at'),
    lastError: text('last_error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('managed_spreadsheets_team_sheet_idx').on(t.teamId, t.spreadsheetId),
    // Un seul « Non merci » par source : la proposition ne revient pas.
    uniqueIndex('managed_spreadsheets_refusal_idx').on(t.teamId, t.source).where(sql`status = 'refuse'`),
  ],
);

/** Connexion d'un appareil à un profil par QR code : un jeton à usage unique, valable quelques minutes (seule son empreinte est gardée). */
export const profileLogins = pgTable(
  'profile_logins',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    device: varchar('device', { length: 120 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('profile_logins_team_user_idx').on(t.teamId, t.userId)],
);

export const activityLogs = pgTable('activity_logs', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  action: text('action').notNull(),
  timestamp: timestamp('timestamp').notNull().defaultNow(),
  ipAddress: varchar('ip_address', { length: 45 }),
});

export const invitations = pgTable('invitations', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id')
    .notNull()
    .references(() => teams.id, { onDelete: 'cascade' }),
  email: varchar('email', { length: 255 }).notNull(),
  role: varchar('role', { length: 50 }).notNull(),
  invitedBy: integer('invited_by')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  invitedAt: timestamp('invited_at').notNull().defaultNow(),
  status: varchar('status', { length: 20 }).notNull().default('pending'),
});

// Liaison « en un clic » d'une messagerie (Telegram) : jeton à usage unique porté par le lien t.me/…?start=<jeton>.
export const connectionLinks = pgTable(
  'connection_links',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 20 }).notNull(),
    // Seule l'empreinte du jeton est gardée : une fuite de la base ne permet pas de se lier à un espace.
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    expiresAt: timestamp('expires_at').notNull(),
    usedAt: timestamp('used_at'),
    destinationId: integer('destination_id').references(() => destinations.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('connection_links_team_idx').on(t.teamId, t.createdAt)]
);

// Consignes permanentes données par le prestataire (depuis Telegram ou l'application) et appliquées par l'IA.
export const aiInstructions = pgTable(
  'ai_instructions',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    text: varchar('text', { length: 500 }).notNull(),
    source: varchar('source', { length: 20 }).notNull().default('app'),
    active: boolean('active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('ai_instructions_team_idx').on(t.teamId, t.active)]
);

export const WORK_TASK_STATUSES = ['a_faire', 'en_cours', 'terminee'] as const;
export type WorkTaskStatus = (typeof WORK_TASK_STATUSES)[number];
/** tache : tâche d'organisation ; production : à réaliser pour un événement (une recette, une préparation…). */
export const WORK_TASK_KINDS = ['tache', 'production'] as const;
export type WorkTaskKind = (typeof WORK_TASK_KINDS)[number];

export const workTasks = pgTable(
  'work_tasks',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    parentId: integer('parent_id').references((): AnyPgColumn => workTasks.id, { onDelete: 'set null' }),
    title: varchar('title', { length: 200 }).notNull(),
    description: text('description'),
    status: varchar('status', { length: 12 }).$type<WorkTaskStatus>().notNull().default('a_faire'),
    dueDate: date('due_date'),
    kind: varchar('kind', { length: 16 }).$type<WorkTaskKind>().notNull().default('tache'),
    // Pour qui (le couple, son devis) et par qui : la personne qui l'a envoyée, celle qui la réalise.
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    quoteId: integer('quote_id').references(() => quotes.id, { onDelete: 'set null' }),
    createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    assigneeId: integer('assignee_id').references(() => users.id, { onDelete: 'set null' }),
    // Temps de réalisation donné par la personne qui la réalise (marge comprise), échéance et créneau du planning.
    durationMinutes: integer('duration_minutes'),
    deadlineAt: timestamp('deadline_at'),
    scheduledStart: timestamp('scheduled_start'),
    scheduledEnd: timestamp('scheduled_end'),
    doneAt: timestamp('done_at'),
    doneById: integer('done_by_id').references(() => users.id, { onDelete: 'set null' }),
    // Suppression douce : la tâche disparaît de partout, « Annuler » la rétablit (créateur ou propriétaire).
    deletedAt: timestamp('deleted_at'),
    deletedById: integer('deleted_by_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('work_tasks_team_parent_idx').on(t.teamId, t.parentId),
    index('work_tasks_team_status_idx').on(t.teamId, t.status),
    index('work_tasks_team_assignee_idx').on(t.teamId, t.assigneeId, t.status),
    index('work_tasks_team_schedule_idx').on(t.teamId, t.scheduledStart),
    index('work_tasks_team_lead_idx').on(t.teamId, t.leadId),
  ]
);

/** Retours sur une tâche (une erreur, une question…) : affichés chez la personne qui l'a envoyée. */
export const taskFeedback = pgTable(
  'task_feedback',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    taskId: integer('task_id').notNull().references(() => workTasks.id, { onDelete: 'cascade' }),
    authorId: integer('author_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('task_feedback_team_task_idx').on(t.teamId, t.taskId)]
);

export const TEAM_EVENT_KINDS = [
  'tache_recue', 'duree_demandee', 'tache_planifiee', 'tache_deplacee', 'tache_terminee', 'retour', 'retard',
  'tache_modifiee', 'tache_supprimee',
] as const;
export type TeamEventKind = (typeof TEAM_EVENT_KINDS)[number];

/** Ce qui arrive à chaque membre de l'équipe (nouvelle tâche, retour…) : l'indication en direct sur chacun de ses appareils. */
export const teamEvents = pgTable(
  'team_events',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    recipientId: integer('recipient_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    actorId: integer('actor_id').references(() => users.id, { onDelete: 'set null' }),
    kind: varchar('kind', { length: 30 }).$type<TeamEventKind>().notNull(),
    taskId: integer('task_id').references(() => workTasks.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    body: text('body'),
    readAt: timestamp('read_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('team_events_recipient_idx').on(t.teamId, t.recipientId, t.id)]
);

export const workTaskDependencies = pgTable(
  'work_task_dependencies',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    taskId: integer('task_id').notNull().references(() => workTasks.id, { onDelete: 'cascade' }),
    dependsOnTaskId: integer('depends_on_task_id').notNull().references(() => workTasks.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('work_task_dependencies_unique_idx').on(t.teamId, t.taskId, t.dependsOnTaskId),
    index('work_task_dependencies_blocker_idx').on(t.teamId, t.dependsOnTaskId),
  ]
);

export type AiInstruction = typeof aiInstructions.$inferSelect;

// ---------------------------------------------------------------------------
// Plan de contrôle des agents IA (CONSTITUTION.md, articles 2, 8, 9, 11, 12)
// ---------------------------------------------------------------------------

export const AUTONOMY_LEVELS = ['L0', 'L1', 'L2', 'L3', 'L4'] as const;
export type AutonomyLevel = (typeof AUTONOMY_LEVELS)[number];
export const RUN_STATUSES = ['running', 'succeeded', 'failed', 'blocked', 'escalated'] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];
export type StepType = 'llm_call' | 'tool_call' | 'decision' | 'guardrail_check' | 'escalation';
export type Severity = 'info' | 'warn' | 'block';

export const ESCALATION_MODES = ['block', 'notify', 'log'] as const;
export type EscalationMode = (typeof ESCALATION_MODES)[number];

// Profils de fonctionnement : relâcher les garde-fous = changer le profil d'un agent (une ligne, réversible).
// Ce qui ne dépend d'aucun profil : idempotence, isolation par team_id, trace complète, arrêt d'urgence.
export const runtimeProfiles = pgTable('runtime_profiles', {
  name: varchar('name', { length: 20 }).primaryKey(),
  description: text('description').notNull(),
  // Envoi au couple sans validation humaine (seulement si rien n'est à vérifier).
  autoSendEnabled: boolean('auto_send_enabled').notNull().default(false),
  // block = l'escalade empêche tout envoi automatique ; notify = elle prévient ; log = elle est seulement journalisée.
  escalationMode: varchar('escalation_mode', { length: 6 }).$type<EscalationMode>().notNull().default('block'),
  dailyCallCap: integer('daily_call_cap').notNull().default(200),
  dailyBudgetCents: integer('daily_budget_cents').notNull().default(50),
  // Plafond de toute la plateforme (tous agents, tous prestataires), en centimes par jour.
  globalDailyCapCents: integer('global_daily_cap_cents').notNull().default(300),
  maxAutonomy: varchar('max_autonomy', { length: 2 }).$type<AutonomyLevel>().notNull().default('L0'),
});

// Un agent = un rôle (rédaction, rapport…). Son profil fixe plafonds et autonomie ; son plafond d'autonomie est dans le code.
export const agents = pgTable('agents', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 50 }).notNull().unique(),
  role: text('role').notNull(),
  status: varchar('status', { length: 10 }).$type<'active' | 'paused'>().notNull().default('active'),
  profile: varchar('profile', { length: 20 }).notNull().default('prudent').references(() => runtimeProfiles.name),
  promptVersion: integer('prompt_version').notNull().default(1),
  killSwitch: boolean('kill_switch').notNull().default(false),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export const agentRuns = pgTable(
  'agent_runs',
  {
    id: serial('id').primaryKey(),
    agentId: integer('agent_id').notNull().references(() => agents.id),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    promptVersion: integer('prompt_version').notNull(),
    entityType: varchar('entity_type', { length: 20 }),
    entityId: integer('entity_id'),
    missionId: integer('mission_id'),
    taskId: integer('task_id'),
    trigger: varchar('trigger', { length: 40 }).notNull(),
    idempotencyKey: varchar('idempotency_key', { length: 200 }).notNull(),
    status: varchar('status', { length: 10 }).$type<RunStatus>().notNull().default('running'),
    costCents: integer('cost_cents').notNull().default(0),
    tokens: integer('tokens').notNull().default(0),
    outcome: jsonb('outcome').$type<Record<string, unknown>>(),
    error: text('error'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at'),
  },
  (t) => [
    uniqueIndex('agent_runs_idempotency_idx').on(t.teamId, t.idempotencyKey),
    index('agent_runs_team_time_idx').on(t.teamId, t.startedAt),
    index('agent_runs_entity_idx').on(t.teamId, t.entityType, t.entityId),
    index('agent_runs_mission_task_idx').on(t.teamId, t.missionId, t.taskId),
  ]
);

export const agentSteps = pgTable(
  'agent_steps',
  {
    id: serial('id').primaryKey(),
    runId: integer('run_id').notNull().references(() => agentRuns.id, { onDelete: 'cascade' }),
    seq: integer('seq').notNull(),
    type: varchar('type', { length: 20 }).$type<StepType>().notNull(),
    name: varchar('name', { length: 80 }),
    input: jsonb('input').$type<unknown>(),
    output: jsonb('output').$type<unknown>(),
    model: varchar('model', { length: 80 }),
    tokens: integer('tokens').notNull().default(0),
    costCents: integer('cost_cents').notNull().default(0),
    latencyMs: integer('latency_ms'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('agent_steps_run_seq_idx').on(t.runId, t.seq)]
);

// Compteur journalier par agent et par prestataire : la base du plafond de l'article 2.
export const agentBudget = pgTable(
  'agent_budget',
  {
    id: serial('id').primaryKey(),
    agentId: integer('agent_id').notNull().references(() => agents.id, { onDelete: 'cascade' }),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    day: date('day').notNull(),
    calls: integer('calls').notNull().default(0),
    spentCents: integer('spent_cents').notNull().default(0),
  },
  (t) => [uniqueIndex('agent_budget_agent_team_day_idx').on(t.agentId, t.teamId, t.day)]
);

export const escalations = pgTable(
  'escalations',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    agentId: integer('agent_id').references(() => agents.id, { onDelete: 'set null' }),
    runId: integer('run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    entityType: varchar('entity_type', { length: 20 }),
    entityId: integer('entity_id'),
    reasonCode: varchar('reason_code', { length: 40 }).notNull(),
    priority: varchar('priority', { length: 5 }).$type<Severity>().notNull().default('warn'),
    status: varchar('status', { length: 10 }).$type<'open' | 'resolved' | 'dismissed'>().notNull().default('open'),
    context: jsonb('context').$type<Record<string, unknown>>().notNull().default({}),
    resolution: text('resolution'),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('escalations_team_status_idx').on(t.teamId, t.status, t.createdAt)]
);

export const constitutionViolations = pgTable(
  'constitution_violations',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    agentId: integer('agent_id').notNull().references(() => agents.id, { onDelete: 'cascade' }),
    runId: integer('run_id').references(() => agentRuns.id, { onDelete: 'set null' }),
    ruleId: varchar('rule_id', { length: 40 }).notNull(),
    severity: varchar('severity', { length: 5 }).$type<Severity>().notNull(),
    actionTaken: varchar('action_taken', { length: 20 }).notNull(),
    detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('violations_team_rule_idx').on(t.teamId, t.ruleId, t.createdAt)]
);

// ── Mission Engine L12-3 ─────────────────────────────────────────────────────
// Une mission est l'unité durable d'orchestration. Les tâches CRM existantes
// restent la vue opérationnelle humaine ; ces tables portent le graphe agentique.
export const MISSION_STATUSES = ['planned', 'running', 'paused', 'succeeded', 'failed', 'blocked', 'cancelled'] as const;
export type MissionStatus = (typeof MISSION_STATUSES)[number];
export const MISSION_TASK_STATUSES = ['pending', 'ready', 'running', 'succeeded', 'failed', 'blocked', 'cancelled'] as const;
export type MissionTaskStatus = (typeof MISSION_TASK_STATUSES)[number];

export const agentMissions = pgTable(
  'agent_missions',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 200 }).notNull(),
    objective: text('objective').notNull(),
    status: varchar('status', { length: 12 }).$type<MissionStatus>().notNull().default('planned'),
    priority: integer('priority').notNull().default(3),
    idempotencyKey: varchar('idempotency_key', { length: 200 }).notNull(),
    input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
    result: jsonb('result').$type<Record<string, unknown>>(),
    createdById: integer('created_by_id').references(() => users.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    nextAttemptAt: timestamp('next_attempt_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('agent_missions_team_idempotency_idx').on(t.teamId, t.idempotencyKey),
    index('agent_missions_team_status_priority_idx').on(t.teamId, t.status, t.priority, t.createdAt),
  ]
);

export const agentMissionTasks = pgTable(
  'agent_mission_tasks',
  {
    id: serial('id').primaryKey(),
    missionId: integer('mission_id').notNull().references(() => agentMissions.id, { onDelete: 'cascade' }),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 100 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    agentName: varchar('agent_name', { length: 50 }).notNull(),
    status: varchar('status', { length: 10 }).$type<MissionTaskStatus>().notNull().default('pending'),
    priority: integer('priority').notNull().default(3),
    input: jsonb('input').$type<Record<string, unknown>>().notNull().default({}),
    output: jsonb('output').$type<Record<string, unknown>>(),
    workTaskId: integer('work_task_id').references(() => workTasks.id, { onDelete: 'set null' }),
    attempts: integer('attempts').notNull().default(0),
    availableAt: timestamp('available_at'),
    startedAt: timestamp('started_at'),
    finishedAt: timestamp('finished_at'),
    error: text('error'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('agent_mission_tasks_mission_key_idx').on(t.missionId, t.key),
    index('agent_mission_tasks_team_status_idx').on(t.teamId, t.status, t.priority, t.availableAt),
  ]
);

export const agentMissionTaskDependencies = pgTable(
  'agent_mission_task_dependencies',
  {
    id: serial('id').primaryKey(),
    missionId: integer('mission_id').notNull().references(() => agentMissions.id, { onDelete: 'cascade' }),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    taskId: integer('task_id').notNull().references(() => agentMissionTasks.id, { onDelete: 'cascade' }),
    dependsOnTaskId: integer('depends_on_task_id').notNull().references(() => agentMissionTasks.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('agent_mission_task_dependencies_unique_idx').on(t.missionId, t.taskId, t.dependsOnTaskId),
    index('agent_mission_task_dependencies_blocker_idx').on(t.missionId, t.dependsOnTaskId),
  ]
);

export const agentMissionAttempts = pgTable(
  'agent_mission_attempts',
  {
    id: serial('id').primaryKey(),
    missionId: integer('mission_id').notNull().references(() => agentMissions.id, { onDelete: 'cascade' }),
    taskId: integer('task_id').notNull().references(() => agentMissionTasks.id, { onDelete: 'cascade' }),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    attempt: integer('attempt').notNull(),
    status: varchar('status', { length: 10 }).$type<'running' | 'succeeded' | 'failed'>().notNull().default('running'),
    idempotencyKey: varchar('idempotency_key', { length: 240 }).notNull(),
    error: text('error'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at'),
  },
  (t) => [
    uniqueIndex('agent_mission_attempts_idempotency_idx').on(t.teamId, t.idempotencyKey),
    index('agent_mission_attempts_task_idx').on(t.teamId, t.taskId, t.attempt),
  ]
);

export const HANDOFF_STATUSES = ['proposed', 'accepted', 'rejected', 'completed'] as const;
export type HandoffStatus = (typeof HANDOFF_STATUSES)[number];

export const agentHandoffs = pgTable(
  'agent_handoffs',
  {
    id: serial('id').primaryKey(),
    missionId: integer('mission_id').notNull().references(() => agentMissions.id, { onDelete: 'cascade' }),
    taskId: integer('task_id').notNull().references(() => agentMissionTasks.id, { onDelete: 'cascade' }),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    fromAgent: varchar('from_agent', { length: 50 }).notNull(),
    toAgent: varchar('to_agent', { length: 50 }).notNull(),
    purpose: varchar('purpose', { length: 500 }).notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    status: varchar('status', { length: 10 }).$type<HandoffStatus>().notNull().default('proposed'),
    idempotencyKey: varchar('idempotency_key', { length: 240 }).notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('agent_handoffs_team_idempotency_idx').on(t.teamId, t.idempotencyKey),
    index('agent_handoffs_team_status_idx').on(t.teamId, t.status, t.createdAt),
  ]
);

// ── Boîte Gmail du prestataire (lue seulement après sa connexion Google) ────────────────────────

export const MAIL_CATEGORIES = ['demande', 'couple', 'administratif', 'publicite', 'autre'] as const;
export type MailCategory = (typeof MAIL_CATEGORIES)[number];

/** Un e-mail trié : jamais le contenu complet, seulement ce qu'il faut pour l'afficher et ne pas le traiter deux fois. */
export const mailItems = pgTable(
  'mail_items',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    destinationId: integer('destination_id').references(() => destinations.id, { onDelete: 'cascade' }),
    gmailId: varchar('gmail_id', { length: 64 }).notNull(),
    threadId: varchar('thread_id', { length: 64 }),
    sender: varchar('sender', { length: 255 }),
    subject: varchar('subject', { length: 255 }),
    body: text('body'),
    attachments: jsonb('attachments').$type<string[]>().notNull().default([]),
    receivedAt: timestamp('received_at'),
    category: varchar('category', { length: 20 }).$type<MailCategory>().notNull(),
    /** Qui a décidé : une règle du code, ou l'IA quand aucune règle ne suffisait. */
    decidedBy: varchar('decided_by', { length: 10 }).$type<'regle' | 'ia' | 'defaut'>().notNull(),
    reason: varchar('reason', { length: 200 }),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    labeled: boolean('labeled').notNull().default(false),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('mail_items_destination_gmail_idx').on(t.destinationId, t.gmailId), index('mail_items_team_time_idx').on(t.teamId, t.createdAt)]
);

/** Où en est la lecture de la boîte : point de reprise Gmail (historyId), dernier passage, dernière erreur. */
export const mailboxSyncs = pgTable(
  'mailbox_syncs',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    destinationId: integer('destination_id').notNull().references(() => destinations.id, { onDelete: 'cascade' }),
    email: varchar('email', { length: 255 }).notNull(),
    historyId: varchar('history_id', { length: 32 }),
    status: varchar('status', { length: 20 }).$type<'en_cours' | 'operationnelle' | 'a_reconnecter' | 'erreur'>().notNull().default('en_cours'),
    lastSyncAt: timestamp('last_sync_at'),
    lastError: varchar('last_error', { length: 200 }),
    initialScanMode: varchar('initial_scan_mode', { length: 10 }).$type<'recent' | 'all'>().notNull().default('recent'),
    initialScanPhase: varchar('initial_scan_phase', { length: 12 }).$type<'listing' | 'processing' | 'complete'>().notNull().default('complete'),
    initialPageToken: text('initial_page_token'),
    initialPage: integer('initial_page').notNull().default(0),
    /** Libellés Gmail créés par Aumatly : catégorie → identifiant du libellé. */
    labels: jsonb('labels').$type<Partial<Record<MailCategory, string>>>().notNull().default({}),
    /** Verrou de la boîte : un seul tri à la fois (Temporal, relève programmée, tâche de fond, bouton). */
    lockedUntil: timestamp('locked_until'),
    lockToken: varchar('lock_token', { length: 36 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('mailbox_syncs_destination_idx').on(t.destinationId), index('mailbox_syncs_team_idx').on(t.teamId)]
);

/** File durable du premier scan complet : les pages les plus anciennes sont traitées en premier. */
export const mailboxScanItems = pgTable(
  'mailbox_scan_items',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    destinationId: integer('destination_id').notNull().references(() => destinations.id, { onDelete: 'cascade' }),
    gmailId: varchar('gmail_id', { length: 64 }).notNull(),
    page: integer('page').notNull(),
    position: integer('position').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('mailbox_scan_items_destination_gmail_idx').on(t.destinationId, t.gmailId),
    uniqueIndex('mailbox_scan_items_destination_order_idx').on(t.destinationId, t.page, t.position),
    index('mailbox_scan_items_team_destination_idx').on(t.teamId, t.destinationId),
  ]
);

export type MailItem = typeof mailItems.$inferSelect;
export type MailboxSync = typeof mailboxSyncs.$inferSelect;

// ── Envois sur Mariages.net par le robot (après validation du prestataire) ─────────────────────

export const MARIAGES_SEND_STATUSES = ['validee', 'en_cours', 'envoye', 'a_terminer', 'refuse', 'expire', 'erreur'] as const;
export type MariagesSendStatus = (typeof MARIAGES_SEND_STATUSES)[number];

/** Un brouillon ne peut partir qu'une fois sur Mariages.net (team_id + brouillon = clé d'idempotence). */
export const mariagesSends = pgTable(
  'mariages_sends',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
    draftId: integer('draft_id').notNull(),
    status: varchar('status', { length: 12 }).$type<MariagesSendStatus>().notNull().default('validee'),
    reason: varchar('reason', { length: 200 }),
    approvedBy: integer('approved_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('mariages_sends_team_draft_idx').on(t.teamId, t.draftId), index('mariages_sends_team_lead_idx').on(t.teamId, t.leadId)]
);

export type MariagesSend = typeof mariagesSends.$inferSelect;

// ── Plateforme (pas de team_id : ces tables appartiennent à Aumatly, pas à un prestataire) ──────

/** Événements Stripe déjà traités : Stripe renvoie parfois deux fois le même, on ne l'applique qu'une fois. */
export const processedWebhookEvents = pgTable('processed_webhook_events', {
  id: text('id').primaryKey(),
  type: varchar('type', { length: 80 }).notNull(),
  processedAt: timestamp('processed_at').notNull().defaultNow(),
});

/** Messages envoyés depuis le formulaire de contact du site, lus dans l'espace fondateur. */
export const contactMessages = pgTable(
  'contact_messages',
  {
    id: serial('id').primaryKey(),
    name: varchar('name', { length: 100 }).notNull(),
    email: varchar('email', { length: 255 }).notNull(),
    message: text('message').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    readAt: timestamp('read_at'),
  },
  (t) => [index('contact_messages_created_idx').on(t.createdAt)]
);

export type ContactMessage = typeof contactMessages.$inferSelect;

// ── Équipe produit (agents Paperclip) : retours des prestataires et erreurs serveur ─────────────

export const FEEDBACK_KINDS = ['idee', 'probleme'] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];
export const FEEDBACK_STATUSES = ['nouveau', 'pris_en_charge', 'livre', 'refuse'] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

/** « Une idée ? Un souci ? » écrit dans l'application ; l'équipe produit y répond par un statut et une note. */
export const feedback = pgTable(
  'feedback',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    kind: varchar('kind', { length: 20 }).$type<FeedbackKind>().notNull(),
    message: text('message').notNull(),
    page: varchar('page', { length: 200 }),
    status: varchar('status', { length: 20 }).$type<FeedbackStatus>().notNull().default('nouveau'),
    agentNote: text('agent_note'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('feedback_status_idx').on(t.status, t.createdAt), index('feedback_team_idx').on(t.teamId, t.createdAt)]
);

/** Erreurs serveur regroupées par empreinte, sans contenu de requête ni donnée personnelle. */
export const errorEvents = pgTable(
  'error_events',
  {
    id: serial('id').primaryKey(),
    fingerprint: varchar('fingerprint', { length: 64 }).notNull(),
    route: varchar('route', { length: 200 }).notNull(),
    kind: varchar('kind', { length: 40 }).notNull(),
    message: varchar('message', { length: 300 }).notNull(),
    count: integer('count').notNull().default(1),
    firstAt: timestamp('first_at').notNull().defaultNow(),
    lastAt: timestamp('last_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('error_events_fingerprint_idx').on(t.fingerprint), index('error_events_last_idx').on(t.lastAt)]
);

export type Feedback = typeof feedback.$inferSelect;
export type ErrorEvent = typeof errorEvents.$inferSelect;

// ── Identification des appels (application Android) ────────────────────────────────────────

/** Accès d'un téléphone relié : un jeton par appareil, dont seule l'empreinte SHA-256 est gardée ; révocable. */
export const deviceTokens = pgTable(
  'device_tokens',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    label: varchar('label', { length: 100 }).notNull(),
    tokenHash: varchar('token_hash', { length: 64 }).notNull().unique(),
    lastUsedAt: timestamp('last_used_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('device_tokens_team_idx').on(t.teamId)]
);

/** Appairage d'un téléphone : code court (QR ou saisie), valable 10 minutes, utilisable une seule fois. */
export const devicePairings = pgTable('device_pairings', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  codeHash: varchar('code_hash', { length: 64 }).notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  usedAt: timestamp('used_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});

export const CALL_STATES = ['sonne', 'decroche', 'termine'] as const;
export type CallState = (typeof CALL_STATES)[number];

/** Appels signalés par un téléphone relié : alerte en direct sur l'ordinateur, appels précédents sur la fiche. */
export const callEvents = pgTable(
  'call_events',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    deviceId: integer('device_id').references(() => deviceTokens.id, { onDelete: 'set null' }),
    number: varchar('number', { length: 20 }).notNull(),
    state: varchar('state', { length: 12 }).$type<CallState>().notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('call_events_team_idx').on(t.teamId, t.createdAt), index('call_events_lead_idx').on(t.leadId)]
);

export type DeviceToken = typeof deviceTokens.$inferSelect;
export type CallEvent = typeof callEvents.$inferSelect;

/** Transfert d'appel d'un appareil vers un autre (inter-appareils). */
export const callTransfers = pgTable(
  'call_transfers',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    number: varchar('number', { length: 20 }).notNull(),
    // Un transfert n'a pas de sens sans ses appareils : retirer un appareil efface ses transferts.
    fromDeviceId: integer('from_device_id').notNull().references(() => deviceTokens.id, { onDelete: 'cascade' }),
    toDeviceId: integer('to_device_id').notNull().references(() => deviceTokens.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 12 }).notNull().default('pending'), // 'pending' | 'delivered' | 'expired'
    createdAt: timestamp('created_at').notNull().defaultNow(),
    deliveredAt: timestamp('delivered_at'),
  },
  (t) => [
    index('call_transfers_team_idx').on(t.teamId, t.createdAt),
    index('call_transfers_to_device_idx').on(t.toDeviceId, t.status),
  ]
);

export type CallTransfer = typeof callTransfers.$inferSelect;

export type Agent = typeof agents.$inferSelect;
export type RuntimeProfile = typeof runtimeProfiles.$inferSelect;
export type AgentRun = typeof agentRuns.$inferSelect;
export type Escalation = typeof escalations.$inferSelect;

export const teamsRelations = relations(teams, ({ many }) => ({
  teamMembers: many(teamMembers),
  activityLogs: many(activityLogs),
  invitations: many(invitations),
}));

export const usersRelations = relations(users, ({ many }) => ({
  teamMembers: many(teamMembers),
  invitationsSent: many(invitations),
}));

export const invitationsRelations = relations(invitations, ({ one }) => ({
  team: one(teams, {
    fields: [invitations.teamId],
    references: [teams.id],
  }),
  invitedBy: one(users, {
    fields: [invitations.invitedBy],
    references: [users.id],
  }),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  user: one(users, {
    fields: [teamMembers.userId],
    references: [users.id],
  }),
  team: one(teams, {
    fields: [teamMembers.teamId],
    references: [teams.id],
  }),
}));

export const activityLogsRelations = relations(activityLogs, ({ one }) => ({
  team: one(teams, {
    fields: [activityLogs.teamId],
    references: [teams.id],
  }),
  user: one(users, {
    fields: [activityLogs.userId],
    references: [users.id],
  }),
}));

export const leadsRelations = relations(leads, ({ many, one }) => ({
  messages: many(leadMessages),
  team: one(teams, { fields: [leads.teamId], references: [teams.id] }),
}));

export const leadMessagesRelations = relations(leadMessages, ({ one }) => ({
  lead: one(leads, { fields: [leadMessages.leadId], references: [leads.id] }),
}));

export type Lead = typeof leads.$inferSelect;
export type NewLead = typeof leads.$inferInsert;
export type LeadMessage = typeof leadMessages.$inferSelect;
export type Template = typeof templates.$inferSelect;
export type BusinessProfile = typeof businessProfiles.$inferSelect;
export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type Report = typeof reports.$inferSelect;
export type PriceItem = typeof priceItems.$inferSelect;
export type Quote = typeof quotes.$inferSelect;
export type Destination = typeof destinations.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Team = typeof teams.$inferSelect;
export type NewTeam = typeof teams.$inferInsert;
export type TeamMember = typeof teamMembers.$inferSelect;
export type NewTeamMember = typeof teamMembers.$inferInsert;
export type ActivityLog = typeof activityLogs.$inferSelect;
export type NewActivityLog = typeof activityLogs.$inferInsert;
export type Invitation = typeof invitations.$inferSelect;
export type NewInvitation = typeof invitations.$inferInsert;
export type TeamDataWithMembers = Team & {
  teamMembers: (TeamMember & {
    user: Pick<User, 'id' | 'name' | 'email'>;
  })[];
};

export enum ActivityType {
  SIGN_UP = 'SIGN_UP',
  SIGN_IN = 'SIGN_IN',
  SIGN_OUT = 'SIGN_OUT',
  UPDATE_PASSWORD = 'UPDATE_PASSWORD',
  DELETE_ACCOUNT = 'DELETE_ACCOUNT',
  UPDATE_ACCOUNT = 'UPDATE_ACCOUNT',
  CREATE_TEAM = 'CREATE_TEAM',
  REMOVE_TEAM_MEMBER = 'REMOVE_TEAM_MEMBER',
  INVITE_TEAM_MEMBER = 'INVITE_TEAM_MEMBER',
  ACCEPT_INVITATION = 'ACCEPT_INVITATION',
  LEAD_RECEIVED = 'LEAD_RECEIVED',
  REPLY_SENT = 'REPLY_SENT',
  FOLLOW_UP_SENT = 'FOLLOW_UP_SENT',
  LEAD_WON = 'LEAD_WON',
  PROFILE_CREATED = 'PROFILE_CREATED',
  PROFILE_REMOVED = 'PROFILE_REMOVED',
  PROFILE_DEVICE_CONNECTED = 'PROFILE_DEVICE_CONNECTED',
  PROFILE_DEVICES_SIGNED_OUT = 'PROFILE_DEVICES_SIGNED_OUT',
}


// ---------- Index Drive ----------
// Google Drive garde le contenu ; ces tables gardent l'index (recherche, liens, stats, tri IA).
export const driveItems = pgTable('drive_items', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  googleId: text('google_id').notNull(),
  parentGoogleId: text('parent_google_id'),
  name: text('name').notNull(),
  // folder | doc | sheet | pdf | image | other
  kind: varchar('kind', { length: 16 }).notNull().default('other'),
  mimeType: text('mime_type'),
  webViewLink: text('web_view_link'),
  contentText: text('content_text'),
  aiSummary: text('ai_summary'),
  aiTags: jsonb('ai_tags').$type<string[]>().notNull().default([]),
  trashed: boolean('trashed').notNull().default(false),
  modifiedAt: timestamp('modified_at'),
  // Poids en octets (absent pour les dossiers et la plupart des fichiers Google), propriétaire et dernier auteur.
  size: bigint('size', { mode: 'number' }),
  ownerName: text('owner_name'),
  ownedByMe: boolean('owned_by_me'),
  modifiedBy: text('modified_by'),
  // Google fournit une miniature (photo, PDF, document…) : l'aperçu peut l'afficher.
  hasThumbnail: boolean('has_thumbnail').notNull().default(false),
  syncedAt: timestamp('synced_at').notNull().defaultNow(),
}, (t) => [
  uniqueIndex('drive_items_team_google_uq').on(t.teamId, t.googleId),
  index('drive_items_team_parent_idx').on(t.teamId, t.parentGoogleId),
]);

// Liens entre elements : base du graphe et des backlinks.
export const driveLinks = pgTable('drive_links', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  sourceId: integer('source_id').notNull().references(() => driveItems.id, { onDelete: 'cascade' }),
  targetId: integer('target_id').notNull().references(() => driveItems.id, { onDelete: 'cascade' }),
  // wikilink | parent | ai_related
  kind: varchar('kind', { length: 16 }).notNull().default('wikilink'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
}, (t) => [
  uniqueIndex('drive_links_uq').on(t.sourceId, t.targetId, t.kind),
  index('drive_links_team_target_idx').on(t.teamId, t.targetId),
]);

// Curseur de synchronisation (changes.list) par equipe.
export const driveSyncState = pgTable('drive_sync_state', {
  teamId: integer('team_id').primaryKey().references(() => teams.id, { onDelete: 'cascade' }),
  pageToken: text('page_token'),
  rootFolderGoogleId: text('root_folder_google_id'),
  lastSyncAt: timestamp('last_sync_at'),
  lastError: text('last_error'),
  // Version de l'index : plus ancienne que celle du code, il est reconstruit en entier (nouvelles colonnes, fichiers
  // jamais vus par une synchronisation précédente).
  format: integer('format').notNull().default(0),
});

// Propositions de tri IA : rien n'est deplace avant validation.
export const driveSuggestions = pgTable('drive_suggestions', {
  id: serial('id').primaryKey(),
  teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
  itemId: integer('item_id').notNull().references(() => driveItems.id, { onDelete: 'cascade' }),
  targetFolderGoogleId: text('target_folder_google_id'),
  targetFolderName: text('target_folder_name'),
  reason: text('reason'),
  // 0 a 100
  confidence: integer('confidence'),
  // pending | accepted | rejected
  status: varchar('status', { length: 12 }).notNull().default('pending'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  decidedAt: timestamp('decided_at'),
}, (t) => [
  index('drive_suggestions_team_status_idx').on(t.teamId, t.status),
]);

export type DriveItem = typeof driveItems.$inferSelect;
export type NewDriveItem = typeof driveItems.$inferInsert;
export type DriveSuggestion = typeof driveSuggestions.$inferSelect;

// ── Mise en place pré-remplie par l'IA ───────────────────────────────────────────────────────

export const PROFILE_FIELDS = ['trade', 'city', 'serviceArea', 'description', 'offers', 'pricing', 'tone', 'signature', 'replyEmail', 'phone', 'website'] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type ProfileSuggestionData = Partial<Record<ProfileField, string>>;

/**
 * Profil de l'activité proposé par l'IA à partir des données réelles du prestataire (e-mails envoyés, demandes
 * Mariages.net, tarifs, modèles). Rien n'est enregistré dans le profil sans sa validation.
 */
export const profileSuggestions = pgTable('profile_suggestions', {
  teamId: integer('team_id').primaryKey().references(() => teams.id, { onDelete: 'cascade' }),
  data: jsonb('data').$type<ProfileSuggestionData>().notNull().default({}),
  /** D'où viennent les propositions (« 18 e-mails envoyés », « 5 tarifs du catalogue »…). */
  sources: jsonb('sources').$type<string[]>().notNull().default([]),
  /** Points à vérifier (montant retiré faute de source, etc.). */
  checks: jsonb('checks').$type<string[]>().notNull().default([]),
  /** Provenance de chaque champ proposé (« Signature Gmail », « IA, d'après vos e-mails envoyés »…). */
  origins: jsonb('origins').$type<Partial<Record<ProfileField, string>>>().notNull().default({}),
  /** Dernière récupération terminée (affichée dans Paramètres › Profil de l'entreprise). */
  collectedAt: timestamp('collected_at'),
  // en_cours | pret | applique | ecarte | echec
  status: varchar('status', { length: 12 }).notNull().default('en_cours'),
  error: varchar('error', { length: 200 }),
  runId: integer('run_id'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
});

export type ProfileSuggestion = typeof profileSuggestions.$inferSelect;

// ── Assistance : demandes adressées à l'équipe Aumatly ──────────────────────────────────────

export const SUPPORT_STATUSES = ['nouveau', 'en_attente', 'en_cours', 'attente_utilisateur', 'resolu'] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];
export const SUPPORT_TOPICS = ['demarrer', 'demandes', 'emails', 'agenda', 'devis', 'fichiers', 'equipe', 'compte', 'autre'] as const;
export type SupportTopic = (typeof SUPPORT_TOPICS)[number];

/**
 * Une demande d'assistance d'un prestataire, avec son état (nouveau → en cours → en attente de l'utilisateur → résolu).
 * Lue et traitée depuis l'espace fondateur (ADMIN_EMAILS) ; prête pour un futur outil d'administration.
 */
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    subject: varchar('subject', { length: 160 }).notNull(),
    topic: varchar('topic', { length: 20 }).$type<SupportTopic>().notNull().default('autre'),
    status: varchar('status', { length: 24 }).$type<SupportStatus>().notNull().default('nouveau'),
    /** Page d'où la demande est partie (aide au diagnostic, jamais de contenu de page). */
    page: varchar('page', { length: 200 }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [index('support_tickets_team_idx').on(t.teamId, t.updatedAt), index('support_tickets_status_idx').on(t.status, t.updatedAt)]
);

export const supportMessages = pgTable(
  'support_messages',
  {
    id: serial('id').primaryKey(),
    ticketId: integer('ticket_id').notNull().references(() => supportTickets.id, { onDelete: 'cascade' }),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    /** utilisateur : le prestataire ; support : l'équipe Aumatly ; assistant : la réponse de l'assistant d'aide. */
    author: varchar('author', { length: 12 }).$type<'utilisateur' | 'support' | 'assistant'>().notNull(),
    authorUserId: integer('author_user_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('support_messages_ticket_idx').on(t.ticketId, t.createdAt)]
);

export type SupportTicket = typeof supportTickets.$inferSelect;
export type SupportMessage = typeof supportMessages.$inferSelect;

// =============================================================================================
// Transform L3–L8
/** Type tsvector (plein texte PostgreSQL) : colonne générée, jamais écrite par l'application. */
const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => 'tsvector',
});

// ---------------------------------------------------------------------------------------------
// Outbox transactionnel (Partie V, 5.7) : la transaction métier écrit l'événement dans la même
// transaction ; le dispatcher le transmet à Temporal puis le marque traité.
// ---------------------------------------------------------------------------------------------
export const OUTBOX_STATUSES = ['pending', 'processing', 'processed', 'failed', 'dead'] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export const outboxEvents = pgTable(
  'outbox_events',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    /** Agrégat concerné : lead, team, destination, memory… (l'ordre est respecté par agrégat). */
    aggregateType: varchar('aggregate_type', { length: 32 }).notNull(),
    aggregateId: integer('aggregate_id').notNull(),
    eventType: varchar('event_type', { length: 64 }).notNull(),
    /** Petits événements : identifiants et références métier, jamais de données personnelles. */
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    /** Clé stable : un même événement logique écrit deux fois n'existe qu'une fois. */
    dedupeKey: varchar('dedupe_key', { length: 160 }).notNull(),
    status: varchar('status', { length: 12 }).$type<OutboxStatus>().notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    maxAttempts: integer('max_attempts').notNull().default(12),
    nextAttemptAt: timestamp('next_attempt_at').notNull().defaultNow(),
    /** Bail : un seul dispatcher traite l'événement à la fois ; un bail expiré est repris. */
    lockedBy: varchar('locked_by', { length: 64 }),
    lockedUntil: timestamp('locked_until'),
    lastError: text('last_error'),
    workflowId: varchar('workflow_id', { length: 160 }),
    /** « temporal » (démarrage/signal), « legacy » (chemin historique, aucun effet) ou « none ». */
    outcome: varchar('outcome', { length: 16 }),
    processedAt: timestamp('processed_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('outbox_team_dedupe_idx').on(t.teamId, t.dedupeKey),
    index('outbox_dispatch_idx').on(t.status, t.nextAttemptAt),
    index('outbox_aggregate_idx').on(t.teamId, t.aggregateType, t.aggregateId, t.id),
  ]
);
export type OutboxEvent = typeof outboxEvents.$inferSelect;
export type NewOutboxEvent = typeof outboxEvents.$inferInsert;

// ---------------------------------------------------------------------------------------------
// Envois d'e-mails : machine à états en_attente → envoi_en_cours → envoyé | échec | incertain
// (Partie 3.8, 19.16). Jamais de second envoi sans réconciliation depuis « incertain ».
// ---------------------------------------------------------------------------------------------
export const EMAIL_SEND_STATUSES = ['pending', 'sending', 'sent', 'failed', 'uncertain'] as const;
export type EmailSendStatus = (typeof EMAIL_SEND_STATUSES)[number];
export const EMAIL_SEND_PURPOSES = ['reply', 'followup', 'auto_reply', 'mariages', 'other'] as const;
export type EmailSendPurpose = (typeof EMAIL_SEND_PURPOSES)[number];

export const emailSends = pgTable(
  'email_sends',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    leadId: integer('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
    /** Brouillon d'origine (lead_messages.kind = 'draft'), s'il existe. */
    draftMessageId: integer('draft_message_id'),
    idempotencyKey: varchar('idempotency_key', { length: 160 }).notNull(),
    purpose: varchar('purpose', { length: 12 }).$type<EmailSendPurpose>().notNull().default('other'),
    status: varchar('status', { length: 12 }).$type<EmailSendStatus>().notNull().default('pending'),
    provider: varchar('provider', { length: 12 }),
    providerMessageId: varchar('provider_message_id', { length: 255 }),
    /** Objet seul : jamais le corps du message en clair. */
    subject: varchar('subject', { length: 255 }),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    claimedBy: varchar('claimed_by', { length: 64 }),
    claimedAt: timestamp('claimed_at'),
    sentAt: timestamp('sent_at'),
    reconciledAt: timestamp('reconciled_at'),
    reconciledByUserId: integer('reconciled_by_user_id'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('email_sends_team_key_idx').on(t.teamId, t.idempotencyKey),
    index('email_sends_status_idx').on(t.teamId, t.status, t.updatedAt),
    index('email_sends_lead_idx').on(t.teamId, t.leadId),
  ]
);
export type EmailSend = typeof emailSends.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Drapeaux de fonctionnalités (Partie XII, 12.4) : plateforme (team_id NULL) ou espace.
// Un flag désactive le nouveau chemin ; l'ancien reste actif.
// ---------------------------------------------------------------------------------------------
export const FEATURE_FLAG_KEYS = [
  'temporal.lead_workflow',
  'temporal.schedules',
  'outbox.dispatch',
  'email.idempotent_send',
  'memory.enabled',
  'memory.ai_proposals',
  'memory.consolidation',
  'memory.retrieval_in_draft',
  'crm.workspace',
  'crm.graph',
  'automations.studio',
  'analytics.advanced',
] as const;
export type FeatureFlagKey = (typeof FEATURE_FLAG_KEYS)[number];

export const featureFlags = pgTable(
  'feature_flags',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').references(() => teams.id, { onDelete: 'cascade' }),
    key: varchar('key', { length: 60 }).notNull(),
    enabled: boolean('enabled').notNull().default(false),
    note: varchar('note', { length: 200 }),
    updatedByUserId: integer('updated_by_user_id'),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('feature_flags_scope_key_idx').on(t.teamId, t.key), uniqueIndex('feature_flags_global_key_idx').on(t.key).where(sql`team_id is null`)]
);
export type FeatureFlag = typeof featureFlags.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Mémoire autonome (Partie VI) : quatre natures de mémoire (épisodique, sémantique, procédurale,
// analytique), provenance, temporalité, versionnement, conflits, consolidation et récupérations.
// ---------------------------------------------------------------------------------------------
export const MEMORY_KINDS = ['episodic', 'semantic', 'procedural', 'analytic'] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];
export const MEMORY_CATEGORIES = ['fait', 'preference', 'habitude', 'evenement', 'decision', 'relation', 'regle', 'deduction', 'temporaire'] as const;
export type MemoryCategory = (typeof MEMORY_CATEGORIES)[number];
export const MEMORY_STATUSES = ['proposed', 'confirmed', 'conflicted', 'deprecated', 'rejected', 'expired'] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];
/** Fiabilité de l'origine : confirmée par le pro, observée (statistique), dérivée (IA), non fiable (contenu du couple). */
export const MEMORY_TRUSTS = ['confirmed', 'observed', 'derived', 'untrusted'] as const;
export type MemoryTrust = (typeof MEMORY_TRUSTS)[number];
export const MEMORY_SOURCE_KINDS = [
  'business_profile', 'lead', 'lead_message', 'quote', 'contract', 'report', 'task', 'drive_file', 'email',
  'note', 'agent_run', 'analytics', 'user_correction', 'system',
] as const;
export type MemorySourceKind = (typeof MEMORY_SOURCE_KINDS)[number];

export const memorySources = pgTable(
  'memory_sources',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 24 }).$type<MemorySourceKind>().notNull(),
    /** Référence métier : lead:12, quote:3, drive:1AbC, report:4, profile… */
    refType: varchar('ref_type', { length: 24 }).notNull(),
    refId: varchar('ref_id', { length: 120 }).notNull(),
    leadId: integer('lead_id').references(() => leads.id, { onDelete: 'set null' }),
    occurredAt: timestamp('occurred_at'),
    /** Résumé court et sans données sensibles inutiles. */
    summary: text('summary'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    /** Empreinte du contenu : une même source écrite deux fois n'est enregistrée qu'une fois. */
    contentHash: varchar('content_hash', { length: 64 }),
    createdByUserId: integer('created_by_user_id'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('memory_sources_ref_idx').on(t.teamId, t.refType, t.refId, t.kind),
    index('memory_sources_lead_idx').on(t.teamId, t.leadId),
  ]
);
export type MemorySource = typeof memorySources.$inferSelect;

export const memoryEntries = pgTable(
  'memory_entries',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 12 }).$type<MemoryKind>().notNull(),
    category: varchar('category', { length: 16 }).$type<MemoryCategory>().notNull().default('fait'),
    status: varchar('status', { length: 12 }).$type<MemoryStatus>().notNull().default('proposed'),
    /** Clé de concept (profile.pricing, zone, analytics.win_rate…) : sert à détecter les contradictions. */
    conceptKey: varchar('concept_key', { length: 160 }),
    title: varchar('title', { length: 240 }).notNull(),
    content: text('content').notNull(),
    structured: jsonb('structured').$type<Record<string, unknown>>().notNull().default({}),
    subjectType: varchar('subject_type', { length: 24 }),
    subjectId: integer('subject_id'),
    sourceId: integer('source_id').references(() => memorySources.id, { onDelete: 'set null' }),
    sourceExcerpt: text('source_excerpt'),
    trust: varchar('trust', { length: 12 }).$type<MemoryTrust>().notNull().default('derived'),
    extractionMethod: varchar('extraction_method', { length: 24 }).notNull().default('manual'),
    /** 0–100. Signification documentée dans docs/architecture/02-memory-architecture.md. */
    confidence: integer('confidence').notNull().default(50),
    importance: integer('importance').notNull().default(50),
    validatedByUserId: integer('validated_by_user_id'),
    validatedAt: timestamp('validated_at'),
    observedAt: timestamp('observed_at').notNull().defaultNow(),
    validFrom: timestamp('valid_from'),
    validTo: timestamp('valid_to'),
    supersedesId: integer('supersedes_id'),
    supersededBy: integer('superseded_by'),
    revision: integer('revision').notNull().default(1),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    /** Plein texte français généré (titre + contenu + clé de concept). */
    searchDoc: tsvector('search_doc').generatedAlwaysAs(
      sql`to_tsvector('french', coalesce(title, '') || ' ' || coalesce(content, '') || ' ' || coalesce(concept_key, ''))`
    ),
    deletedAt: timestamp('deleted_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [
    index('memory_entries_team_kind_status_idx').on(t.teamId, t.kind, t.status),
    index('memory_entries_team_concept_idx').on(t.teamId, t.conceptKey),
    index('memory_entries_subject_idx').on(t.teamId, t.subjectType, t.subjectId),
    index('memory_entries_fts_idx').using('gin', t.searchDoc),
  ]
);
export type MemoryEntry = typeof memoryEntries.$inferSelect;
export type NewMemoryEntry = typeof memoryEntries.$inferInsert;

export const MEMORY_CHANGE_TYPES = ['created', 'corrected', 'confirmed', 'rejected', 'superseded', 'deprecated', 'merged', 'conflict_detected', 'conflict_resolved', 'restored'] as const;
export type MemoryChangeType = (typeof MEMORY_CHANGE_TYPES)[number];

export const memoryEntryVersions = pgTable(
  'memory_entry_versions',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    entryId: integer('entry_id').notNull().references(() => memoryEntries.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    changeType: varchar('change_type', { length: 24 }).$type<MemoryChangeType>().notNull(),
    changeReason: text('change_reason'),
    /** system | user | agent */
    changedBy: varchar('changed_by', { length: 8 }).notNull().default('system'),
    changedByUserId: integer('changed_by_user_id'),
    sourceId: integer('source_id'),
    title: varchar('title', { length: 240 }).notNull(),
    content: text('content').notNull(),
    structured: jsonb('structured').$type<Record<string, unknown>>().notNull().default({}),
    status: varchar('status', { length: 12 }).$type<MemoryStatus>().notNull(),
    trust: varchar('trust', { length: 12 }).$type<MemoryTrust>().notNull(),
    confidence: integer('confidence').notNull(),
    validFrom: timestamp('valid_from'),
    validTo: timestamp('valid_to'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('memory_entry_versions_number_idx').on(t.entryId, t.versionNumber), index('memory_entry_versions_team_idx').on(t.teamId, t.entryId)]
);
export type MemoryEntryVersion = typeof memoryEntryVersions.$inferSelect;

/** Nœuds du graphe de connaissances : mémoire et objets métier réels (lead, devis, tâche, fichier…). */
export const MEMORY_NODE_KINDS = ['memory', 'lead', 'quote', 'task', 'drive_file', 'date', 'report', 'email'] as const;
export type MemoryNodeKind = (typeof MEMORY_NODE_KINDS)[number];
export const MEMORY_RELATION_TYPES = ['about', 'derived_from', 'supports', 'contradicts', 'supersedes', 'duplicate_of', 'merged_into', 'relates_to', 'owns', 'for_date', 'mentions'] as const;
export type MemoryRelationType = (typeof MEMORY_RELATION_TYPES)[number];

export const memoryRelations = pgTable(
  'memory_relations',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    fromKind: varchar('from_kind', { length: 12 }).$type<MemoryNodeKind>().notNull(),
    /** « memory:<id> », « lead:<id> », « quote:<id> », « task:<id> », « drive:<fileId> »… */
    fromRef: varchar('from_ref', { length: 120 }).notNull(),
    toKind: varchar('to_kind', { length: 12 }).$type<MemoryNodeKind>().notNull(),
    toRef: varchar('to_ref', { length: 120 }).notNull(),
    relationType: varchar('relation_type', { length: 24 }).$type<MemoryRelationType>().notNull(),
    weight: integer('weight').notNull().default(50),
    note: varchar('note', { length: 300 }),
    createdBy: varchar('created_by', { length: 8 }).notNull().default('system'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('memory_relations_edge_idx').on(t.teamId, t.fromRef, t.toRef, t.relationType),
    index('memory_relations_from_idx').on(t.teamId, t.fromRef),
    index('memory_relations_to_idx').on(t.teamId, t.toRef),
  ]
);
export type MemoryRelation = typeof memoryRelations.$inferSelect;

export const MEMORY_CONFLICT_STATUSES = ['open', 'resolved', 'dismissed'] as const;
export type MemoryConflictStatus = (typeof MEMORY_CONFLICT_STATUSES)[number];

export const memoryConflicts = pgTable(
  'memory_conflicts',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    conceptKey: varchar('concept_key', { length: 160 }),
    entryAId: integer('entry_a_id').notNull().references(() => memoryEntries.id, { onDelete: 'cascade' }),
    entryBId: integer('entry_b_id').notNull().references(() => memoryEntries.id, { onDelete: 'cascade' }),
    description: text('description').notNull(),
    severity: varchar('severity', { length: 10 }).$type<'info' | 'warning' | 'major'>().notNull().default('warning'),
    /** Selon la hiérarchie des sources : entrée recommandée (jamais appliquée sans décision). */
    preferredEntryId: integer('preferred_entry_id'),
    status: varchar('status', { length: 12 }).$type<MemoryConflictStatus>().notNull().default('open'),
    resolution: text('resolution'),
    resolvedByUserId: integer('resolved_by_user_id'),
    resolvedAt: timestamp('resolved_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('memory_conflicts_team_status_idx').on(t.teamId, t.status), uniqueIndex('memory_conflicts_pair_idx').on(t.teamId, t.entryAId, t.entryBId)]
);
export type MemoryConflict = typeof memoryConflicts.$inferSelect;

export const memoryConsolidationRuns = pgTable(
  'memory_consolidation_runs',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    trigger: varchar('trigger', { length: 16 }).notNull().default('manual'),
    status: varchar('status', { length: 12 }).$type<'running' | 'completed' | 'failed'>().notNull().default('running'),
    proposed: integer('proposed').notNull().default(0),
    confirmed: integer('confirmed').notNull().default(0),
    merged: integer('merged').notNull().default(0),
    conflicts: integer('conflicts').notNull().default(0),
    deprecated: integer('deprecated').notNull().default(0),
    report: jsonb('report').$type<Record<string, unknown>>().notNull().default({}),
    workflowId: varchar('workflow_id', { length: 160 }),
    error: text('error'),
    startedAt: timestamp('started_at').notNull().defaultNow(),
    finishedAt: timestamp('finished_at'),
  },
  (t) => [index('memory_consolidation_team_idx').on(t.teamId, t.startedAt)]
);
export type MemoryConsolidationRun = typeof memoryConsolidationRuns.$inferSelect;

export const memoryRetrievalEvents = pgTable(
  'memory_retrieval_events',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    context: varchar('context', { length: 24 }).notNull(),
    leadId: integer('lead_id'),
    /** Requête tronquée : jamais le corps d'un message. */
    query: varchar('query', { length: 300 }),
    entryIds: jsonb('entry_ids').$type<number[]>().notNull().default([]),
    excludedIds: jsonb('excluded_ids').$type<number[]>().notNull().default([]),
    scores: jsonb('scores').$type<Record<string, number>>().notNull().default({}),
    warnings: jsonb('warnings').$type<string[]>().notNull().default([]),
    tokens: integer('tokens').notNull().default(0),
    agentRunId: integer('agent_run_id'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (t) => [index('memory_retrieval_team_idx').on(t.teamId, t.createdAt)]
);
export type MemoryRetrievalEvent = typeof memoryRetrievalEvents.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Flux d'automatisation visuels (Partie X, 10.2 D) : déclencheur, conditions, délais, actions,
// validations. Exécutés par le code déterministe et Temporal ; le studio ne fait que les décrire.
// ---------------------------------------------------------------------------------------------
export const AUTOMATION_FLOW_STATUSES = ['draft', 'active', 'paused'] as const;
export type AutomationFlowStatus = (typeof AUTOMATION_FLOW_STATUSES)[number];
export type AutomationNodeType =
  | 'declencheur' | 'condition' | 'delai' | 'action_email' | 'action_ia' | 'action_notifier'
  | 'action_statut' | 'action_memoire' | 'validation' | 'fin';
export type AutomationNode = {
  id: string;
  type: AutomationNodeType;
  label: string;
  x: number;
  y: number;
  config: Record<string, string | number | boolean | null>;
};
export type AutomationEdge = { id: string; from: string; to: string; label?: string | null; branch?: 'oui' | 'non' | null };
export type AutomationGraph = { nodes: AutomationNode[]; edges: AutomationEdge[]; version: 1 };

export const automationFlows = pgTable(
  'automation_flows',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id').notNull().references(() => teams.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    description: varchar('description', { length: 400 }),
    status: varchar('status', { length: 8 }).$type<AutomationFlowStatus>().notNull().default('draft'),
    /** Modèle dont le flux est issu (cycle de vie Temporal, relance, rapport…) ou « libre ». */
    template: varchar('template', { length: 32 }).notNull().default('libre'),
    version: integer('version').notNull().default(1),
    graph: jsonb('graph').$type<AutomationGraph>().notNull(),
    createdByUserId: integer('created_by_user_id'),
    updatedByUserId: integer('updated_by_user_id'),
    lastRunAt: timestamp('last_run_at'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
    updatedAt: timestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [uniqueIndex('automation_flows_team_name_idx').on(t.teamId, t.name), index('automation_flows_team_status_idx').on(t.teamId, t.status)]
);
export type AutomationFlow = typeof automationFlows.$inferSelect;
