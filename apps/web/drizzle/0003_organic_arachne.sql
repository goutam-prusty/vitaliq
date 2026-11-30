CREATE TABLE "sync_compaction_horizons" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"horizon_seq" bigint DEFAULT 0 NOT NULL,
	"compacted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_pruned_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sync_compaction_horizons" ADD CONSTRAINT "sync_compaction_horizons_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;