import type { MemoryCategory, MemoryEntry, MemoryKind, MemorySourceKind, MemoryStatus, MemoryTrust } from '@/lib/db/schema';

export type MemorySourceInput = {
  kind: MemorySourceKind;
  refType: string;
  refId: string;
  leadId?: number | null;
  occurredAt?: Date | null;
  summary?: string | null;
  payload?: Record<string, unknown>;
  contentHash?: string | null;
  createdByUserId?: number | null;
};

export type MemoryWriteInput = {
  teamId: number;
  kind: MemoryKind;
  category?: MemoryCategory;
  title: string;
  content: string;
  conceptKey?: string | null;
  structured?: Record<string, unknown>;
  subjectType?: string | null;
  subjectId?: number | null;
  source?: MemorySourceInput;
  sourceId?: number | null;
  sourceExcerpt?: string | null;
  trust?: MemoryTrust;
  extractionMethod?: string;
  confidence?: number;
  importance?: number;
  status?: MemoryStatus;
  validFrom?: Date | null;
  validTo?: Date | null;
  tags?: string[];
  supersedesId?: number | null;
  validatedByUserId?: number | null;
  changeReason?: string | null;
};

export type MemorySearchQuery = {
  teamId: number;
  kind?: MemoryKind | MemoryKind[];
  status?: MemoryStatus | MemoryStatus[];
  conceptKey?: string;
  subjectType?: string;
  subjectId?: number;
  q?: string;
  currentOnly?: boolean;
  minConfidence?: number;
  limit?: number;
};

export type MemoryContextBlock = { entry: MemoryEntry; reason: string; score: number };
