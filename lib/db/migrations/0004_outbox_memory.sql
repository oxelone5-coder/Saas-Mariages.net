CREATE TABLE IF NOT EXISTS "outbox_events" ("id" serial PRIMARY KEY NOT NULL,"team_id" integer NOT NULL,"aggregate_type" varchar(40) NOT NULL,"aggregate_id" integer NOT NULL,"event_type" varchar(60) NOT NULL,"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,"status" varchar(20) DEFAULT 'pending' NOT NULL,"attempts" integer DEFAULT 0 NOT NULL,"next_attempt_at" timestamp DEFAULT now() NOT NULL,"last_error" text,"created_at" timestamp DEFAULT now() NOT NULL,"processed_at" timestamp);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "email_sends" ("id" serial PRIMARY KEY NOT NULL,"team_id" integer NOT NULL,"lead_id" integer NOT NULL,"idempotency_key" varchar(120) NOT NULL,"purpose" varchar(20) NOT NULL,"status" varchar(20) DEFAULT 'pending' NOT NULL,"provider" varchar(20),"provider_message_id" varchar(255),"subject" varchar(255),"attempts" integer DEFAULT 0 NOT NULL,"last_error" text,"created_at" timestamp DEFAULT now() NOT NULL,"updated_at" timestamp DEFAULT now() NOT NULL,"sent_at" timestamp);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "memory_entries" ("id" serial PRIMARY KEY NOT NULL,"team_id" integer NOT NULL,"kind" varchar(20) NOT NULL,"status" varchar(20) DEFAULT 'proposed' NOT NULL,"concept_key" varchar(160),"title" varchar(240) NOT NULL,"content" text NOT NULL,"structured" jsonb DEFAULT '{}'::jsonb NOT NULL,"subject_type" varchar(40),"subject_id" integer,"source_type" varchar(40) DEFAULT 'system' NOT NULL,"source_id" varchar(120),"source_excerpt" text,"extraction_method" varchar(40) DEFAULT 'manual' NOT NULL,"confidence" integer DEFAULT 50 NOT NULL,"validated_by_user_id" integer,"validated_at" timestamp,"observed_at" timestamp,"valid_from" timestamp,"valid_to" timestamp,"supersedes_id" integer,"superseded_by_id" integer,"revision" integer DEFAULT 1 NOT NULL,"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,"created_at" timestamp DEFAULT now() NOT NULL,"updated_at" timestamp DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "memory_relations" ("id" serial PRIMARY KEY NOT NULL,"team_id" integer NOT NULL,"from_id" integer NOT NULL,"to_id" integer NOT NULL,"relation_type" varchar(30) NOT NULL,"weight" integer DEFAULT 50 NOT NULL,"note" varchar(300),"created_at" timestamp DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "memory_conflicts" ("id" serial PRIMARY KEY NOT NULL,"team_id" integer NOT NULL,"entry_a_id" integer NOT NULL,"entry_b_id" integer NOT NULL,"concept_key" varchar(160),"description" text NOT NULL,"status" varchar(20) DEFAULT 'open' NOT NULL,"resolution" text,"resolved_by_user_id" integer,"resolved_at" timestamp,"created_at" timestamp DEFAULT now() NOT NULL);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "memory_consolidation_runs" ("id" serial PRIMARY KEY NOT NULL,"team_id" integer NOT NULL,"status" varchar(20) DEFAULT 'running' NOT NULL,"proposed_count" integer DEFAULT 0 NOT NULL,"confirmed_count" integer DEFAULT 0 NOT NULL,"conflict_count" integer DEFAULT 0 NOT NULL,"deprecated_count" integer DEFAULT 0 NOT NULL,"report" jsonb DEFAULT '{}'::jsonb NOT NULL,"started_at" timestamp DEFAULT now() NOT NULL,"finished_at" timestamp);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "outbox_dispatch_idx" ON "outbox_events" ("status","next_attempt_at");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "email_sends_idempotency_idx" ON "email_sends" ("team_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memory_team_kind_status_idx" ON "memory_entries" ("team_id","kind","status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memory_team_concept_idx" ON "memory_entries" ("team_id","concept_key");
