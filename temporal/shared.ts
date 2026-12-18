/** Noms partagés entre l'application, le worker et les workflows (aucune dépendance : importable partout). */
export const TASK_QUEUE = process.env.TEMPORAL_TASK_QUEUE || 'aumatly';
export const mailboxWorkflowId = (destinationId: number) => `boite-gmail-${destinationId}`;
export const leadWorkflowId = (leadId: number) => `demande-${leadId}`;
export const missionWorkflowId = (teamId: number, missionId: number) => `aumatly-mission-${teamId}-${missionId}`;

export type MailboxSyncResult = {
  status: 'operationnelle' | 'a_reconnecter' | 'erreur' | 'non_connecte';
  read: number;
  leads: number;
  initialScanPending: boolean;
};
export type MariagesSendInput = { teamId: number; leadId: number; draftId: number };
export type MariagesSendResult =
  | { status: 'envoye' }
  | { status: 'a_terminer'; reason: string } // le pro doit finir lui-même (connexion, contrôle anti-robot, champ introuvable)
  | { status: 'refuse' } // le pro a refusé l'envoi
  | { status: 'expire' }; // pas de décision dans le délai
