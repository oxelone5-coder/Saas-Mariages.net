CREATE TABLE "agent_mission_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"mission_id" integer NOT NULL,
	"task_id" integer NOT NULL,
	"team_id" integer NOT NULL,
	"attempt" integer NOT NULL,
	"status" varchar(10) DEFAULT 'running' NOT NULL,
	"idempotency_key" varchar(240) NOT NULL,
	"error" text,
	"started_at" timestamp DEFAULT now() NOT NULL,
	"finished_at" timestamp
);
--> statement-breakpoint
CREATE TABLE "agent_mission_task_dependencies" (
	"id" serial PRIMARY KEY NOT NULL,
	"mission_id" integer NOT NULL,
	"team_id" integer NOT NULL,
	"task_id" integer NOT NULL,
	"depends_on_task_id" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_mission_tasks" (
	"id" serial PRIMARY KEY NOT NULL,
	"mission_id" integer NOT NULL,
	"team_id" integer NOT NULL,
	"key" varchar(100) NOT NULL,
	"title" varchar(200) NOT NULL,
	"agent_name" varchar(50) NOT NULL,
	"status" varchar(10) DEFAULT 'pending' NOT NULL,
	"priority" integer DEFAULT 3 NOT NULL,
	"input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"output" jsonb,
	"work_task_id" integer,
	"attempts" integer DEFAULT 0 NOT NULL,
	"available_at" timestamp,
	"started_at" timestamp,
	"finished_at" timestamp,
	"error" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_missions" (
	"id" serial PRIMARY KEY NOT NULL,
	"team_id" integer NOT NULL,
	"title" varchar(200) NOT NULL,
	"objective" text NOT NULL,
	"status" varchar(12) DEFAULT 'planned' NOT NULL,
	"priority" integer DEFAULT 3 NOT NULL,
	"idempotency_key" varchar(200) NOT NULL,
	"input" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"result" jsonb,
	"created_by_id" integer,
	"started_at" timestamp,
	"finished_at" timestamp,
	"next_attempt_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_mission_attempts" ADD CONSTRAINT "agent_mission_attempts_mission_id_agent_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."agent_missions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_attempts" ADD CONSTRAINT "agent_mission_attempts_task_id_agent_mission_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."agent_mission_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_attempts" ADD CONSTRAINT "agent_mission_attempts_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_task_dependencies" ADD CONSTRAINT "agent_mission_task_dependencies_mission_id_agent_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."agent_missions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_task_dependencies" ADD CONSTRAINT "agent_mission_task_dependencies_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_task_dependencies" ADD CONSTRAINT "agent_mission_task_dependencies_task_id_agent_mission_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."agent_mission_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_task_dependencies" ADD CONSTRAINT "agent_mission_task_dependencies_depends_on_task_id_agent_mission_tasks_id_fk" FOREIGN KEY ("depends_on_task_id") REFERENCES "public"."agent_mission_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_tasks" ADD CONSTRAINT "agent_mission_tasks_mission_id_agent_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."agent_missions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_tasks" ADD CONSTRAINT "agent_mission_tasks_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_mission_tasks" ADD CONSTRAINT "agent_mission_tasks_work_task_id_work_tasks_id_fk" FOREIGN KEY ("work_task_id") REFERENCES "public"."work_tasks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_missions" ADD CONSTRAINT "agent_missions_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_missions" ADD CONSTRAINT "agent_missions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_mission_attempts_idempotency_idx" ON "agent_mission_attempts" USING btree ("team_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "agent_mission_attempts_task_idx" ON "agent_mission_attempts" USING btree ("team_id","task_id","attempt");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_mission_task_dependencies_unique_idx" ON "agent_mission_task_dependencies" USING btree ("mission_id","task_id","depends_on_task_id");--> statement-breakpoint
CREATE INDEX "agent_mission_task_dependencies_blocker_idx" ON "agent_mission_task_dependencies" USING btree ("mission_id","depends_on_task_id");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_mission_tasks_mission_key_idx" ON "agent_mission_tasks" USING btree ("mission_id","key");--> statement-breakpoint
CREATE INDEX "agent_mission_tasks_team_status_idx" ON "agent_mission_tasks" USING btree ("team_id","status","priority","available_at");--> statement-breakpoint
CREATE UNIQUE INDEX "agent_missions_team_idempotency_idx" ON "agent_missions" USING btree ("team_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "agent_missions_team_status_priority_idx" ON "agent_missions" USING btree ("team_id","status","priority","created_at");