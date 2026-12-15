import type { MemoryEntry, MemoryKind, MemoryStatus } from '@/lib/db/schema';
export type MemoryWriteInput = {
  teamId: number; kind: MemoryKind; title: string; content: string;
  conceptKey?: string | null; structured?: Record<string, unknown>;
  subjectType?: string | null; subjectId?: number | null;
  sourceType?: string; sourceId?: string | null; sourceExcerpt?: string | null;
  extractionMethod?: string; confidence?: number; status?: MemoryStatus;
  observedAt?: Date | null; validFrom?: Date | null; validTo?: Date | null;
  tags?: string[]; supersedesId?: number | null; validatedByUserId?: number | null;
};
export type MemorySearchQuery = {
  teamId: number; kind?: MemoryKind | MemoryKind[]; status?: MemoryStatus | MemoryStatus[];
  conceptKey?: string; subjectType?: string; subjectId?: number; q?: string;
  currentOnly?: boolean; minConfidence?: number; limit?: number;
};
export type MemoryContextBlock = { entry: MemoryEntry; reason: string; score: number };
export type ConsolidationReport = { proposed: number; confirmed: number; conflicts: number; deprecated: number; details: string[] };
