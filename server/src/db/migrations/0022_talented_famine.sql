ALTER TABLE "memory" ADD COLUMN "source_finding_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "multi_agent_run_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "agent_name" text;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "finished_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "memory" ADD CONSTRAINT "memory_source_finding_id_findings_id_fk" FOREIGN KEY ("source_finding_id") REFERENCES "public"."findings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD CONSTRAINT "agent_runs_multi_agent_run_id_multi_agent_runs_id_fk" FOREIGN KEY ("multi_agent_run_id") REFERENCES "public"."multi_agent_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "memory_source_finding_uq" ON "memory" USING btree ("source_finding_id");--> statement-breakpoint
CREATE INDEX "agent_runs_multi_agent_run_idx" ON "agent_runs" USING btree ("multi_agent_run_id");--> statement-breakpoint
CREATE INDEX "multi_agent_runs_pr_idx" ON "multi_agent_runs" USING btree ("pr_id","ran_at");