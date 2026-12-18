import type { AgentName } from '@/lib/control/runner';

export type WorkspaceAction = {
  label: string;
  href: string;
  purpose: string;
};

export type AgentWorkspace = {
  name: AgentName;
  title: string;
  summary: string;
  focus: string;
  capabilities: string[];
  actions: WorkspaceAction[];
};

/**
 * Correspondance entre chaque rôle métier et ses véritables écrans Aumatly.
 * Les workspaces restent des portes d’entrée spécialisées : aucune action métier ni permission n’est dupliquée ici.
 */
export const AGENT_WORKSPACES = {
  redaction: {
    name: 'redaction',
    title: 'Réponses & relances',
    summary: 'Prépare les réponses aux couples et les relances à partir du dossier, des tarifs et des consignes du prestataire.',
    focus: 'Un brouillon à relire avant toute communication.',
    capabilities: ['Brouillons de réponse', 'Relances préparées', 'Points à vérifier visibles'],
    actions: [
      { label: 'Ouvrir les demandes', href: '/dashboard/demandes', purpose: 'Retrouver le dossier et relire le brouillon.' },
      { label: 'Modèles de réponse', href: '/dashboard/modeles', purpose: 'Gérer les formulations réutilisables.' },
    ],
  },
  tri: {
    name: 'tri',
    title: 'Tri des e-mails',
    summary: 'Classe les messages entrants avec les règles du code, puis l’IA seulement lorsque les règles ne tranchent pas.',
    focus: 'Les libellés Gmail sont posés par le parcours métier après classification.',
    capabilities: ['E-mails à vérifier', 'Décision règle ou IA', 'Suivi des libellés Gmail'],
    actions: [
      { label: 'Examiner les e-mails à vérifier', href: '/dashboard/emails?verifier=1', purpose: 'Revoir les classements incertains ou non appliqués.' },
      { label: 'Tous les e-mails triés', href: '/dashboard/emails', purpose: 'Filtrer par catégorie, date ou origine du tri.' },
    ],
  },
  'tri-drive': {
    name: 'tri-drive',
    title: 'Rangement Drive',
    summary: 'Propose un dossier de destination pour les fichiers indexés, sans les déplacer avant l’approbation humaine.',
    focus: 'Une proposition de rangement n’est pas un déplacement.',
    capabilities: ['Suggestions de classement', 'Aperçu des fichiers', 'Validation avant déplacement'],
    actions: [
      { label: 'Ouvrir les fichiers', href: '/dashboard/fichiers', purpose: 'Consulter les fichiers Drive et les propositions disponibles.' },
    ],
  },
  compte_rendu: {
    name: 'compte_rendu',
    title: 'Documents métier',
    summary: 'Rédige des documents à partir des modèles et des informations métier; le texte reste une proposition à insérer ou relire.',
    focus: 'Le contenu proposé ne modifie ni les tarifs ni les documents signés.',
    capabilities: ['Devis et contrats préparés', 'Comptes rendus', 'Courriers et réécritures'],
    actions: [
      { label: 'Ouvrir les documents', href: '/dashboard/documents', purpose: 'Rédiger et gérer les documents de l’espace.' },
      { label: 'Voir les contrats', href: '/dashboard/contrats', purpose: 'Retrouver les devis et contrats associés aux dossiers.' },
    ],
  },
  mise_en_place: {
    name: 'mise_en_place',
    title: 'Mise en place du profil',
    summary: 'Prépare une proposition de fiche d’activité depuis les données autorisées; le propriétaire la corrige et la valide.',
    focus: 'Aucune suggestion ne remplace le profil sans validation.',
    capabilities: ['Fiche d’activité préremplie', 'Sources consultées', 'Contrôle avant enregistrement'],
    actions: [
      { label: 'Vérifier mon profil', href: '/dashboard/profil', purpose: 'Relire et modifier la fiche d’activité.' },
      { label: 'Vérifier les connexions', href: '/dashboard/connexions', purpose: 'Contrôler les sources réellement autorisées.' },
    ],
  },
  production: {
    name: 'production',
    title: 'Préparation de production',
    summary: 'Propose des tâches et préparations à partir d’un devis validé; la coordination les vérifie avant leur création.',
    focus: 'Les tâches deviennent réelles seulement après validation dans leur module.',
    capabilities: ['Propositions liées au devis', 'Répartition en tâches', 'Suivi des échéances'],
    actions: [
      { label: 'Ouvrir les tâches', href: '/dashboard/taches', purpose: 'Examiner et gérer les tâches de production.' },
      { label: 'Consulter les prestations', href: '/dashboard/tarifs', purpose: 'Relire le catalogue utilisé pour préparer un devis.' },
    ],
  },
  assistance: {
    name: 'assistance',
    title: 'Assistance Aumatly',
    summary: 'Répond aux questions depuis les articles du centre d’aide et passe la main à l’équipe si le corpus ne suffit pas.',
    focus: 'Les réponses s’appuient sur l’aide disponible; aucune action métier n’est lancée.',
    capabilities: ['Recherche dans les articles', 'Réponse sourcée par l’aide', 'Demande de soutien humain'],
    actions: [
      { label: 'Ouvrir le centre d’aide', href: '/dashboard/aide', purpose: 'Lire les articles ou demander de l’aide.' },
    ],
  },
  assistant: {
    name: 'assistant',
    title: 'Assistant IA',
    summary: 'Lit les outils métier d’Aumatly en lecture seule. Le chat du portail local n’est pas encore intégré à cet espace.',
    focus: 'Les outils de l’espace ne modifient ni dossier, ni devis, ni tâche.',
    capabilities: ['Recherche dans la bibliothèque', 'Ouverture et relations d’un élément', 'Comparaison et chiffres sourcés'],
    actions: [
      { label: 'Parcourir les fichiers', href: '/dashboard/fichiers', purpose: 'Ouvrir le module Fichiers d’Aumatly.' },
      { label: 'Ouvrir la mémoire', href: '/dashboard/memoire', purpose: 'Consulter les connaissances métier, leur provenance et leur confiance.' },
      { label: 'Voir le graphe mémoire', href: '/dashboard/graphe', purpose: 'Explorer les relations entre connaissances et objets métier.' },
      { label: 'Ouvrir la console Temporal', href: '/dashboard/agents/temporal', purpose: 'Superviser les workflows, runs, étapes et événements orchestrés par Aumatly.' },
      { label: 'Configurer le modèle', href: '/dashboard/parametres/ia', purpose: 'Relier ou vérifier le modèle utilisé par l’assistant.' },
    ],
  },
} satisfies Record<AgentName, AgentWorkspace>;
