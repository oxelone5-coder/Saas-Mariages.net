CREATE TABLE "agent_handoffs" (
	"id" serial PRIMARY KEY NOT NULL,
	"mission_id" integer NOT NULL,
	"task_id" integer NOT NULL,
	"team_id" integer NOT NULL,
	"from_agent" varchar(50) NOT NULL,
	"to_agent" varchar(50) NOT NULL,
	"purpose" varchar(500) NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(10) DEFAULT 'proposed' NOT NULL,
	"idempotency_key" varchar(240) NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_handoffs" ADD CONSTRAINT "agent_handoffs_mission_id_agent_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."agent_missions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_handoffs" ADD CONSTRAINT "agent_handoffs_task_id_agent_mission_tasks_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."agent_mission_tasks"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_handoffs" ADD CONSTRAINT "agent_handoffs_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_handoffs_team_idempotency_idx" ON "agent_handoffs" USING btree ("team_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "agent_handoffs_team_status_idx" ON "agent_handoffs" USING btree ("team_id","status","created_at");