ALTER TABLE "agent_runs" ADD COLUMN "mission_id" integer;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "task_id" integer;--> statement-breakpoint
CREATE INDEX "agent_runs_mission_task_idx" ON "agent_runs" USING btree ("team_id","mission_id","task_id");