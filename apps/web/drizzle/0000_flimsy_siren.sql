CREATE TABLE "workspace_members" (
	"workspace_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'owner' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_members_pk" PRIMARY KEY("workspace_id","user_id"),
	CONSTRAINT "workspace_members_role_enum" CHECK ("workspace_members"."role" IN ('owner'))
);
--> statement-breakpoint
CREATE TABLE "workspaces" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "profile_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"effective_from" date NOT NULL,
	"date_of_birth" date NOT NULL,
	"sex" text NOT NULL,
	"height_cm" numeric(5, 1) NOT NULL,
	"superseded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profile_versions_sex_enum" CHECK ("profile_versions"."sex" IN ('female', 'male', 'other', 'unspecified'))
);
--> statement-breakpoint
CREATE TABLE "profiles" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"display_glucose_unit" text DEFAULT 'mg_dl' NOT NULL,
	"dietary_preferences" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"goals" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "profiles_display_glucose_unit_enum" CHECK ("profiles"."display_glucose_unit" IN ('mg_dl', 'mmol_l'))
);
--> statement-breakpoint
CREATE TABLE "data_sources" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"source_type" text NOT NULL,
	"display_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "data_sources_source_type_enum" CHECK ("data_sources"."source_type" IN ('samsung_health', 'health_connect', 'doctor360_scale', 'manual_entry', 'food_database', 'user_food', 'lab_import', 'system'))
);
--> statement-breakpoint
CREATE TABLE "devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"manufacturer" text NOT NULL,
	"model" text NOT NULL,
	"serial_hint" text,
	"notes" text,
	"retired_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "devices_kind_enum" CHECK ("devices"."kind" IN ('scale', 'bp_monitor', 'glucometer', 'watch', 'phone', 'other'))
);
--> statement-breakpoint
CREATE TABLE "metric_definitions" (
	"code" text PRIMARY KEY NOT NULL,
	"canonical_unit" text NOT NULL,
	"kind" text NOT NULL,
	"min_plausible" numeric(14, 4),
	"max_plausible" numeric(14, 4),
	"aggregation" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "metric_definitions_kind_enum" CHECK ("metric_definitions"."kind" IN ('point', 'interval', 'daily_total')),
	CONSTRAINT "metric_definitions_aggregation_enum" CHECK ("metric_definitions"."aggregation" IN ('sum', 'avg', 'latest'))
);
--> statement-breakpoint
CREATE TABLE "idempotency_keys" (
	"workspace_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"client_op_id" uuid NOT NULL,
	"request_hash" text NOT NULL,
	"response_status" smallint NOT NULL,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_pk" PRIMARY KEY("workspace_id","client_id","client_op_id")
);
--> statement-breakpoint
CREATE TABLE "source_sync_state" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"source" text NOT NULL,
	"data_type" text NOT NULL,
	"permission_state" text NOT NULL,
	"change_token" text,
	"last_success_at" timestamp with time zone,
	"last_error_code" text,
	"last_error_at" timestamp with time zone,
	"coverage_start" timestamp with time zone,
	"coverage_end" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "source_sync_state_source_enum" CHECK ("source_sync_state"."source" IN ('samsung_health', 'health_connect'))
);
--> statement-breakpoint
CREATE TABLE "sync_changes" (
	"seq" bigserial PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"op" text NOT NULL,
	"entity_version" integer NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"origin_client_id" uuid,
	CONSTRAINT "sync_changes_op_enum" CHECK ("sync_changes"."op" IN ('upsert', 'delete'))
);
--> statement-breakpoint
CREATE TABLE "sync_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"platform" text NOT NULL,
	"label" text NOT NULL,
	"app_version" text NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_push_at" timestamp with time zone,
	"last_pull_cursor" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_clients_platform_enum" CHECK ("sync_clients"."platform" IN ('android', 'web'))
);
--> statement-breakpoint
CREATE TABLE "observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"metric_code" text NOT NULL,
	"value_numeric" numeric(14, 4) NOT NULL,
	"original_value" numeric(14, 4),
	"original_unit" text,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"tz_offset_minutes" smallint NOT NULL,
	"tz_id" text,
	"local_date" date NOT NULL,
	"source_id" uuid NOT NULL,
	"device_id" uuid,
	"data_origin" text,
	"external_id" text,
	"external_updated_at" timestamp with time zone,
	"recording_method" text,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dedupe_key" text,
	"client_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "observations_start_end_order" CHECK ("observations"."end_at" >= "observations"."start_at"),
	CONSTRAINT "observations_status_enum" CHECK ("observations"."status" IN ('active', 'source_deleted', 'superseded')),
	CONSTRAINT "observations_recording_method_enum" CHECK ("observations"."recording_method" IS NULL OR "observations"."recording_method" IN ('manual', 'automatic', 'actively_recorded', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "blood_pressure_readings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"systolic_mmhg" smallint NOT NULL,
	"diastolic_mmhg" smallint NOT NULL,
	"pulse_bpm" smallint,
	"measured_at" timestamp with time zone NOT NULL,
	"tz_offset_minutes" smallint NOT NULL,
	"tz_id" text,
	"local_date" date NOT NULL,
	"arm" text DEFAULT 'unknown' NOT NULL,
	"body_position" text DEFAULT 'unknown' NOT NULL,
	"session_id" uuid,
	"session_index" smallint,
	"notes" text,
	"source_id" uuid NOT NULL,
	"device_id" uuid,
	"data_origin" text,
	"external_id" text,
	"external_updated_at" timestamp with time zone,
	"recording_method" text,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dedupe_key" text,
	"client_id" uuid,
	"is_manual" boolean DEFAULT true NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bp_systolic_gt_diastolic" CHECK ("blood_pressure_readings"."systolic_mmhg" > "blood_pressure_readings"."diastolic_mmhg"),
	CONSTRAINT "bp_hard_sanity_systolic" CHECK ("blood_pressure_readings"."systolic_mmhg" >= 40 AND "blood_pressure_readings"."systolic_mmhg" <= 350),
	CONSTRAINT "bp_hard_sanity_diastolic" CHECK ("blood_pressure_readings"."diastolic_mmhg" >= 20 AND "blood_pressure_readings"."diastolic_mmhg" <= 250),
	CONSTRAINT "bp_hard_sanity_pulse" CHECK ("blood_pressure_readings"."pulse_bpm" IS NULL OR ("blood_pressure_readings"."pulse_bpm" >= 20 AND "blood_pressure_readings"."pulse_bpm" <= 300)),
	CONSTRAINT "bp_arm_enum" CHECK ("blood_pressure_readings"."arm" IN ('left', 'right', 'unknown')),
	CONSTRAINT "bp_body_position_enum" CHECK ("blood_pressure_readings"."body_position" IN ('sitting', 'standing', 'lying', 'unknown')),
	CONSTRAINT "bp_recording_method_enum" CHECK ("blood_pressure_readings"."recording_method" IS NULL OR "blood_pressure_readings"."recording_method" IN ('manual', 'automatic', 'actively_recorded', 'unknown')),
	CONSTRAINT "bp_status_enum" CHECK ("blood_pressure_readings"."status" IN ('active', 'source_deleted', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "glucose_readings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"original_value" numeric(6, 2) NOT NULL,
	"original_unit" text NOT NULL,
	"value_mg_dl" numeric(6, 2) NOT NULL,
	"conversion_factor" numeric(8, 5) DEFAULT '1.00000' NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"tz_offset_minutes" smallint NOT NULL,
	"tz_id" text,
	"local_date" date NOT NULL,
	"context" text NOT NULL,
	"minutes_after_meal" smallint,
	"notes" text,
	"source_id" uuid NOT NULL,
	"device_id" uuid,
	"data_origin" text,
	"external_id" text,
	"external_updated_at" timestamp with time zone,
	"recording_method" text,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dedupe_key" text,
	"client_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "glucose_minutes_after_meal_context" CHECK (("glucose_readings"."context" = 'after_meal' OR "glucose_readings"."minutes_after_meal" IS NULL)),
	CONSTRAINT "glucose_hard_sanity_canonical" CHECK ("glucose_readings"."value_mg_dl" >= 10 AND "glucose_readings"."value_mg_dl" <= 1500),
	CONSTRAINT "glucose_original_unit_enum" CHECK ("glucose_readings"."original_unit" IN ('mg_dl', 'mmol_l')),
	CONSTRAINT "glucose_context_enum" CHECK ("glucose_readings"."context" IN ('fasting', 'before_meal', 'after_meal', 'random', 'bedtime', 'other')),
	CONSTRAINT "glucose_recording_method_enum" CHECK ("glucose_readings"."recording_method" IS NULL OR "glucose_readings"."recording_method" IN ('manual', 'automatic', 'actively_recorded', 'unknown')),
	CONSTRAINT "glucose_status_enum" CHECK ("glucose_readings"."status" IN ('active', 'source_deleted', 'superseded'))
);
--> statement-breakpoint
CREATE TABLE "body_composition_measurements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"measured_at" timestamp with time zone NOT NULL,
	"tz_offset_minutes" smallint NOT NULL,
	"tz_id" text,
	"local_date" date NOT NULL,
	"device_id" uuid,
	"source_id" uuid NOT NULL,
	"method" text NOT NULL,
	"is_estimate" boolean DEFAULT true NOT NULL,
	"algorithm_id" text,
	"algorithm_version" text,
	"protocol_version" text,
	"input_snapshot" jsonb NOT NULL,
	"recalculated_from" uuid,
	"data_origin" text,
	"external_id" text,
	"external_updated_at" timestamp with time zone,
	"recording_method" text,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dedupe_key" text,
	"client_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "body_composition_method_enum" CHECK ("body_composition_measurements"."method" IN ('bia_scale', 'manual', 'imported')),
	CONSTRAINT "body_composition_status_enum" CHECK ("body_composition_measurements"."status" IN ('active', 'source_deleted', 'superseded')),
	CONSTRAINT "body_composition_recording_method_enum" CHECK ("body_composition_measurements"."recording_method" IS NULL OR "body_composition_measurements"."recording_method" IN ('manual', 'automatic', 'actively_recorded', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "body_composition_values" (
	"measurement_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"metric_code" text NOT NULL,
	"value_numeric" numeric(8, 3) NOT NULL,
	"unit" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "body_composition_values_pk" PRIMARY KEY("measurement_id","metric_code"),
	CONSTRAINT "body_composition_values_metric_code_enum" CHECK ("body_composition_values"."metric_code" IN ('weight_kg', 'bmi', 'body_fat_pct', 'muscle_mass_kg', 'skeletal_muscle_pct', 'body_water_pct', 'bone_mass_kg', 'visceral_fat_level', 'bmr_kcal', 'protein_pct'))
);
--> statement-breakpoint
CREATE TABLE "exercise_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"exercise_type" text NOT NULL,
	"title" text,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"tz_offset_minutes" smallint NOT NULL,
	"tz_id" text,
	"local_date" date NOT NULL,
	"duration_seconds" integer NOT NULL,
	"active_energy_kcal" numeric(8, 2),
	"distance_m" numeric(10, 2),
	"avg_heart_rate_bpm" smallint,
	"max_heart_rate_bpm" smallint,
	"source_id" uuid NOT NULL,
	"device_id" uuid,
	"data_origin" text,
	"external_id" text,
	"external_updated_at" timestamp with time zone,
	"recording_method" text,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dedupe_key" text,
	"client_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "exercise_sessions_end_gte_start" CHECK ("exercise_sessions"."end_at" >= "exercise_sessions"."start_at"),
	CONSTRAINT "exercise_sessions_status_enum" CHECK ("exercise_sessions"."status" IN ('active', 'source_deleted', 'superseded')),
	CONSTRAINT "exercise_sessions_recording_method_enum" CHECK ("exercise_sessions"."recording_method" IS NULL OR "exercise_sessions"."recording_method" IN ('manual', 'automatic', 'actively_recorded', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "sleep_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"tz_offset_minutes" smallint NOT NULL,
	"tz_id" text,
	"local_date" date NOT NULL,
	"total_sleep_minutes" smallint NOT NULL,
	"awake_minutes" smallint NOT NULL,
	"sleep_score" smallint,
	"source_id" uuid NOT NULL,
	"device_id" uuid,
	"data_origin" text,
	"external_id" text,
	"external_updated_at" timestamp with time zone,
	"recording_method" text,
	"ingested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dedupe_key" text,
	"client_id" uuid,
	"status" text DEFAULT 'active' NOT NULL,
	"superseded_by" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sleep_sessions_end_gt_start" CHECK ("sleep_sessions"."end_at" > "sleep_sessions"."start_at"),
	CONSTRAINT "sleep_sessions_status_enum" CHECK ("sleep_sessions"."status" IN ('active', 'source_deleted', 'superseded')),
	CONSTRAINT "sleep_sessions_recording_method_enum" CHECK ("sleep_sessions"."recording_method" IS NULL OR "sleep_sessions"."recording_method" IN ('manual', 'automatic', 'actively_recorded', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "sleep_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"workspace_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sleep_stages_end_gt_start" CHECK ("sleep_stages"."end_at" > "sleep_stages"."start_at"),
	CONSTRAINT "sleep_stages_stage_enum" CHECK ("sleep_stages"."stage" IN ('awake', 'light', 'deep', 'rem', 'unknown'))
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"actor_user_id" text NOT NULL,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"ip_hash" text,
	"user_agent_hash" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "audit_log_action_enum" CHECK ("audit_log"."action" IN ('sign_in', 'sign_out', 'export', 'purge', 'import_commit', 'password_change', 'session_revoke', 'record_delete_bulk'))
);
--> statement-breakpoint
CREATE TABLE "revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"entity_type" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"prior_values" jsonb NOT NULL,
	"reason" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"changed_by_client_id" uuid,
	CONSTRAINT "revisions_reason_enum" CHECK ("revisions"."reason" IN ('source_update', 'user_correction'))
);
--> statement-breakpoint
ALTER TABLE "workspace_members" ADD CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profile_versions" ADD CONSTRAINT "profile_versions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "data_sources" ADD CONSTRAINT "data_sources_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_sync_state" ADD CONSTRAINT "source_sync_state_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_sync_state" ADD CONSTRAINT "source_sync_state_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_changes" ADD CONSTRAINT "sync_changes_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_changes" ADD CONSTRAINT "sync_changes_origin_client_id_sync_clients_id_fk" FOREIGN KEY ("origin_client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_clients" ADD CONSTRAINT "sync_clients_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_metric_code_metric_definitions_code_fk" FOREIGN KEY ("metric_code") REFERENCES "public"."metric_definitions"("code") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "observations" ADD CONSTRAINT "observations_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blood_pressure_readings" ADD CONSTRAINT "blood_pressure_readings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blood_pressure_readings" ADD CONSTRAINT "blood_pressure_readings_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blood_pressure_readings" ADD CONSTRAINT "blood_pressure_readings_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "blood_pressure_readings" ADD CONSTRAINT "blood_pressure_readings_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glucose_readings" ADD CONSTRAINT "glucose_readings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glucose_readings" ADD CONSTRAINT "glucose_readings_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glucose_readings" ADD CONSTRAINT "glucose_readings_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glucose_readings" ADD CONSTRAINT "glucose_readings_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_composition_measurements" ADD CONSTRAINT "body_composition_measurements_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_composition_measurements" ADD CONSTRAINT "body_composition_measurements_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_composition_measurements" ADD CONSTRAINT "body_composition_measurements_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_composition_measurements" ADD CONSTRAINT "body_composition_measurements_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_composition_values" ADD CONSTRAINT "body_composition_values_measurement_id_body_composition_measurements_id_fk" FOREIGN KEY ("measurement_id") REFERENCES "public"."body_composition_measurements"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "body_composition_values" ADD CONSTRAINT "body_composition_values_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "exercise_sessions" ADD CONSTRAINT "exercise_sessions_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sleep_sessions" ADD CONSTRAINT "sleep_sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sleep_sessions" ADD CONSTRAINT "sleep_sessions_source_id_data_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."data_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sleep_sessions" ADD CONSTRAINT "sleep_sessions_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sleep_sessions" ADD CONSTRAINT "sleep_sessions_client_id_sync_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sleep_stages" ADD CONSTRAINT "sleep_stages_session_id_sleep_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."sleep_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sleep_stages" ADD CONSTRAINT "sleep_stages_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_changed_by_client_id_sync_clients_id_fk" FOREIGN KEY ("changed_by_client_id") REFERENCES "public"."sync_clients"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "profile_versions_workspace_effective_idx" ON "profile_versions" USING btree ("workspace_id","effective_from" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "data_sources_workspace_source_type_idx" ON "data_sources" USING btree ("workspace_id","source_type");--> statement-breakpoint
CREATE UNIQUE INDEX "source_sync_state_unique_idx" ON "source_sync_state" USING btree ("workspace_id","client_id","source","data_type");--> statement-breakpoint
CREATE INDEX "sync_changes_workspace_seq_idx" ON "sync_changes" USING btree ("workspace_id","seq");--> statement-breakpoint
CREATE INDEX "observations_workspace_metric_start_idx" ON "observations" USING btree ("workspace_id","metric_code","start_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "observations_workspace_metric_local_date_idx" ON "observations" USING btree ("workspace_id","metric_code","local_date");--> statement-breakpoint
CREATE UNIQUE INDEX "observations_dedupe_idx" ON "observations" USING btree ("workspace_id","dedupe_key") WHERE "observations"."dedupe_key" IS NOT NULL AND "observations"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "bp_workspace_measured_at_idx" ON "blood_pressure_readings" USING btree ("workspace_id","measured_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "bp_workspace_session_idx" ON "blood_pressure_readings" USING btree ("workspace_id","session_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bp_workspace_dedupe_idx" ON "blood_pressure_readings" USING btree ("workspace_id","dedupe_key") WHERE "blood_pressure_readings"."dedupe_key" IS NOT NULL AND "blood_pressure_readings"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "glucose_workspace_measured_at_idx" ON "glucose_readings" USING btree ("workspace_id","measured_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "glucose_workspace_context_measured_at_idx" ON "glucose_readings" USING btree ("workspace_id","context","measured_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "glucose_dedupe_idx" ON "glucose_readings" USING btree ("workspace_id","dedupe_key") WHERE "glucose_readings"."dedupe_key" IS NOT NULL AND "glucose_readings"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "body_composition_workspace_measured_at_idx" ON "body_composition_measurements" USING btree ("workspace_id","measured_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "body_composition_dedupe_idx" ON "body_composition_measurements" USING btree ("workspace_id","dedupe_key") WHERE "body_composition_measurements"."dedupe_key" IS NOT NULL AND "body_composition_measurements"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "body_composition_values_workspace_metric_idx" ON "body_composition_values" USING btree ("workspace_id","metric_code");--> statement-breakpoint
CREATE INDEX "exercise_sessions_workspace_start_idx" ON "exercise_sessions" USING btree ("workspace_id","start_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "exercise_sessions_dedupe_idx" ON "exercise_sessions" USING btree ("workspace_id","dedupe_key") WHERE "exercise_sessions"."dedupe_key" IS NOT NULL AND "exercise_sessions"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "sleep_sessions_workspace_start_idx" ON "sleep_sessions" USING btree ("workspace_id","start_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "sleep_sessions_dedupe_idx" ON "sleep_sessions" USING btree ("workspace_id","dedupe_key") WHERE "sleep_sessions"."dedupe_key" IS NOT NULL AND "sleep_sessions"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "sleep_stages_session_start_idx" ON "sleep_stages" USING btree ("session_id","start_at");--> statement-breakpoint
CREATE INDEX "revisions_workspace_entity_idx" ON "revisions" USING btree ("workspace_id","entity_type","entity_id");