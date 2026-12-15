export function buildIdempotencyKey(teamId: number, leadId: number, purpose: string, version: number | string) {
  return `${teamId}:${leadId}:${purpose}:${version}`;
}
