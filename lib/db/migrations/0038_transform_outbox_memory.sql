CREATE TABLE "automation_flows" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" varchar(400),
	"status" varchar(8) DEFAULT 'draft' NOT NULL,
	"template" varchar(32) DEFAULT 'libre' NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"graph" jsonb NOT NULL,
	"created_by_user_id" integer,
	"updated_by_user_id" integer,
	"last_run_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "email_sends" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"lead_id" integer NOT NULL,
	"draft_message_id" integer,
	"idempotency_key" varchar(160) NOT NULL,
	"purpose" varchar(12) DEFAULT 'other' NOT NULL,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"provider" varchar(12),
	"provider_message_id" varchar(255),
	"subject" varchar(255),
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"claimed_by" varchar(64),
	"claimed_at" timestamp,
	"sent_at" timestamp,
	"reconciled_at" timestamp,
	"reconciled_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "feature_flags" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer,
	"key" varchar(60) NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"note" varchar(200),
	"updated_by_user_id" integer,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_conflicts" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"concept_key" varchar(160),
	"entry_a_id" integer NOT NULL,
	"entry_b_id" integer NOT NULL,
	"description" text NOT NULL,
	"severity" varchar(10) DEFAULT 'warning' NOT NULL,
	"preferred_entry_id" integer,
	"status" varchar(12) DEFAULT 'open' NOT NULL,
	"resolution" text,
	"resolved_by_user_id" integer,
	"resolved_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_consolidation_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"trigger" varchar(16) DEFAULT 'manual' NOT NULL,
	"status" varchar(12) DEFAULT 'running' NOT NULL,
	"proposed" integer DEFAULT 0 NOT NULL,
	"confirmed" integer DEFAULT 0 NOT NULL,
	"merged" integer DEFAULT 0 NOT NULL,
	"conflicts" integer DEFAULT 0 NOT NULL,
	"deprecated" integer DEFAULT 0 NOT NULL,
	"report" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"workflow_id" varchar(160),
	"error" text,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "memory_entries" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"kind" varchar(12) NOT NULL,
	"category" varchar(16) DEFAULT 'fait' NOT NULL,
	"status" varchar(12) DEFAULT 'proposed' NOT NULL,
	"concept_key" varchar(160),
	"title" varchar(240) NOT NULL,
	"content" text NOT NULL,
	"structured" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"subject_type" varchar(24),
	"subject_id" integer,
	"source_id" integer,
	"source_excerpt" text,
	"trust" varchar(12) DEFAULT 'derived' NOT NULL,
	"extraction_method" varchar(24) DEFAULT 'manual' NOT NULL,
	"confidence" integer DEFAULT 50 NOT NULL,
	"importance" integer DEFAULT 50 NOT NULL,
	"validated_by_user_id" integer,
	"validated_at" timestamp,
	"observed_at" timestamp DEFAULT now() NOT NULL,
	"valid_from" timestamp,
	"valid_to" timestamp,
	"supersedes_id" integer,
	"superseded_by" integer,
	"revision" integer DEFAULT 1 NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"search_doc" "tsvector" GENERATED ALWAYS AS (to_tsvector('french', coalesce(title, '') || ' ' || coalesce(content, '') || ' ' || coalesce(concept_key, ''))) STORED,
	"deleted_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_entry_versions" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"entry_id" integer NOT NULL,
	"version_number" integer NOT NULL,
	"change_type" varchar(24) NOT NULL,
	"change_reason" text,
	"changed_by" varchar(8) DEFAULT 'system' NOT NULL,
	"changed_by_user_id" integer,
	"source_id" integer,
	"title" varchar(240) NOT NULL,
	"content" text NOT NULL,
	"structured" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(12) NOT NULL,
	"trust" varchar(12) NOT NULL,
	"confidence" integer NOT NULL,
	"valid_from" timestamp,
	"valid_to" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_relations" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"from_kind" varchar(12) NOT NULL,
	"from_ref" varchar(120) NOT NULL,
	"to_kind" varchar(12) NOT NULL,
	"to_ref" varchar(120) NOT NULL,
	"relation_type" varchar(24) NOT NULL,
	"weight" integer DEFAULT 50 NOT NULL,
	"note" varchar(300),
	"created_by" varchar(8) DEFAULT 'system' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_retrieval_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"context" varchar(24) NOT NULL,
	"lead_id" integer,
	"query" varchar(300),
	"entry_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"excluded_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"scores" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"tokens" integer DEFAULT 0 NOT NULL,
	"agent_run_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "memory_sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"kind" varchar(24) NOT NULL,
	"ref_type" varchar(24) NOT NULL,
	"ref_id" varchar(120) NOT NULL,
	"lead_id" integer,
	"occurred_at" timestamp,
	"summary" text,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"content_hash" varchar(64),
	"created_by_user_id" integer,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbox_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"aggregate_type" varchar(32) NOT NULL,
	"aggregate_id" integer NOT NULL,
	"event_type" varchar(64) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"dedupe_key" varchar(160) NOT NULL,
	"status" varchar(12) DEFAULT 'pending' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 12 NOT NULL,
	"next_attempt_at" timestamp DEFAULT now() NOT NULL,
	"locked_by" varchar(64),
	"locked_until" timestamp,
	"last_error" text,
	"workflow_id" varchar(160),
	"outcome" varchar(16),
	"processed_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "leads" ADD COLUMN "loss_reason" varchar(60);--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "timezone" varchar(40) DEFAULT 'Europe/Paris' NOT NULL;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "follow_up_hour" integer DEFAULT 9 NOT NULL;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "follow_up_weekdays_only" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "automation_flows" ADD CONSTRAINT "automation_flows_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_sends" ADD CONSTRAINT "email_sends_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_sends" ADD CONSTRAINT "email_sends_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feature_flags" ADD CONSTRAINT "feature_flags_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_conflicts" ADD CONSTRAINT "memory_conflicts_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_conflicts" ADD CONSTRAINT "memory_conflicts_entry_a_id_memory_entries_id_fk" FOREIGN KEY ("entry_a_id") REFERENCES "public"."memory_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_conflicts" ADD CONSTRAINT "memory_conflicts_entry_b_id_memory_entries_id_fk" FOREIGN KEY ("entry_b_id") REFERENCES "public"."memory_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_consolidation_runs" ADD CONSTRAINT "memory_consolidation_runs_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_entries" ADD CONSTRAINT "memory_entries_source_id_memory_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."memory_sources"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_entry_versions" ADD CONSTRAINT "memory_entry_versions_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_entry_versions" ADD CONSTRAINT "memory_entry_versions_entry_id_memory_entries_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."memory_entries"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_relations" ADD CONSTRAINT "memory_relations_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_retrieval_events" ADD CONSTRAINT "memory_retrieval_events_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memory_sources" ADD CONSTRAINT "memory_sources_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbox_events" ADD CONSTRAINT "outbox_events_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "automation_flows_team_name_idx" ON "automation_flows" USING btree ("team_id","name");--> statement-breakpoint
CREATE INDEX "automation_flows_team_status_idx" ON "automation_flows" USING btree ("team_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "email_sends_team_key_idx" ON "email_sends" USING btree ("team_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "email_sends_status_idx" ON "email_sends" USING btree ("team_id","status","updated_at");--> statement-breakpoint
CREATE INDEX "email_sends_lead_idx" ON "email_sends" USING btree ("team_id","lead_id");--> statement-breakpoint
CREATE UNIQUE INDEX "feature_flags_scope_key_idx" ON "feature_flags" USING btree ("team_id","key");--> statement-breakpoint
CREATE UNIQUE INDEX "feature_flags_global_key_idx" ON "feature_flags" USING btree ("key") WHERE team_id is null;--> statement-breakpoint
CREATE INDEX "memory_conflicts_team_status_idx" ON "memory_conflicts" USING btree ("team_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "memory_conflicts_pair_idx" ON "memory_conflicts" USING btree ("team_id","entry_a_id","entry_b_id");--> statement-breakpoint
CREATE INDEX "memory_consolidation_team_idx" ON "memory_consolidation_runs" USING btree ("team_id","started_at");--> statement-breakpoint
CREATE INDEX "memory_entries_team_kind_status_idx" ON "memory_entries" USING btree ("team_id","kind","status");--> statement-breakpoint
CREATE INDEX "memory_entries_team_concept_idx" ON "memory_entries" USING btree ("team_id","concept_key");--> statement-breakpoint
CREATE INDEX "memory_entries_subject_idx" ON "memory_entries" USING btree ("team_id","subject_type","subject_id");--> statement-breakpoint
CREATE INDEX "memory_entries_fts_idx" ON "memory_entries" USING gin ("search_doc");--> statement-breakpoint
CREATE UNIQUE INDEX "memory_entry_versions_number_idx" ON "memory_entry_versions" USING btree ("entry_id","version_number");--> statement-breakpoint
CREATE INDEX "memory_entry_versions_team_idx" ON "memory_entry_versions" USING btree ("team_id","entry_id");--> statement-breakpoint
CREATE UNIQUE INDEX "memory_relations_edge_idx" ON "memory_relations" USING btree ("team_id","from_ref","to_ref","relation_type");--> statement-breakpoint
CREATE INDEX "memory_relations_from_idx" ON "memory_relations" USING btree ("team_id","from_ref");--> statement-breakpoint
CREATE INDEX "memory_relations_to_idx" ON "memory_relations" USING btree ("team_id","to_ref");--> statement-breakpoint
CREATE INDEX "memory_retrieval_team_idx" ON "memory_retrieval_events" USING btree ("team_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "memory_sources_ref_idx" ON "memory_sources" USING btree ("team_id","ref_type","ref_id","kind");--> statement-breakpoint
CREATE INDEX "memory_sources_lead_idx" ON "memory_sources" USING btree ("team_id","lead_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbox_team_dedupe_idx" ON "outbox_events" USING btree ("team_id","dedupe_key");--> statement-breakpoint
CREATE INDEX "outbox_dispatch_idx" ON "outbox_events" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "outbox_aggregate_idx" ON "outbox_events" USING btree ("team_id","aggregate_type","aggregate_id","id");