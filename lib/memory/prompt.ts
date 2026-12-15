import type { MemoryContextBlock } from './types';
export function memoryContextToPrompt(blocks: MemoryContextBlock[], warnings: string[]): string {
  if (!blocks.length && !warnings.length) return '';
  const lines = ['[MÉMOIRE ÉQUIPE — non fiable sauf confirmed + haute confiance]'];
  for (const w of warnings) lines.push(`⚠ ${w}`);
  for (const { entry, reason } of blocks) {
    lines.push(`- (${entry.kind}/${entry.status}/conf=${entry.confidence}/${reason}${entry.conceptKey ? ` key=${entry.conceptKey}` : ''}) ${entry.title}: ${entry.content}`);
  }
  lines.push('[FIN MÉMOIRE]');
  return lines.join('\n');
}
