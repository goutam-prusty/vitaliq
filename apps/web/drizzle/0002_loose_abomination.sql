CREATE TABLE "http_idempotency_keys" (
	"workspace_id" uuid NOT NULL,
	"key" text NOT NULL,
	"request_hash" text NOT NULL,
	"response_status" smallint,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "http_idempotency_keys_pk" PRIMARY KEY("workspace_id","key"),
	CONSTRAINT "http_idempotency_keys_state_check" CHECK (("http_idempotency_keys"."response_status" IS NULL AND "http_idempotency_keys"."response_body" IS NULL) OR ("http_idempotency_keys"."response_status" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "http_idempotency_keys" ADD CONSTRAINT "http_idempotency_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "http_idempotency_keys_expires_at_idx" ON "http_idempotency_keys" USING btree ("expires_at");