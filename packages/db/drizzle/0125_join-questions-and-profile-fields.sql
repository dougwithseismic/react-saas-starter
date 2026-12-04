CREATE TABLE "community_join_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"space_id" text,
	"status" text NOT NULL,
	"source" text DEFAULT 'asked' NOT NULL,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"decided_at" timestamp with time zone,
	"decided_by" text,
	"read_at" timestamp with time zone,
	"emailed_at" timestamp with time zone,
	"pushed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_profile_fields" (
	"id" text PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"kind" text NOT NULL,
	"options" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"private" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "member_profile_values" (
	"user_id" text NOT NULL,
	"field_id" text NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_profile_values_user_id_field_id_pk" PRIMARY KEY("user_id","field_id")
);
--> statement-breakpoint
ALTER TABLE "community_settings" ADD COLUMN "join" jsonb;--> statement-breakpoint
ALTER TABLE "community_spaces" ADD COLUMN "join" jsonb;--> statement-breakpoint
ALTER TABLE "community_join_requests" ADD CONSTRAINT "community_join_requests_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_join_requests" ADD CONSTRAINT "community_join_requests_space_id_community_spaces_id_fk" FOREIGN KEY ("space_id") REFERENCES "public"."community_spaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "community_join_requests" ADD CONSTRAINT "community_join_requests_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_profile_values" ADD CONSTRAINT "member_profile_values_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_profile_values" ADD CONSTRAINT "member_profile_values_field_id_member_profile_fields_id_fk" FOREIGN KEY ("field_id") REFERENCES "public"."member_profile_fields"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "community_join_requests_community_idx" ON "community_join_requests" USING btree ("user_id") WHERE "community_join_requests"."space_id" is null and "community_join_requests"."status" in ('pending', 'approved');--> statement-breakpoint
CREATE UNIQUE INDEX "community_join_requests_space_idx" ON "community_join_requests" USING btree ("user_id","space_id") WHERE "community_join_requests"."space_id" is not null and "community_join_requests"."status" in ('pending', 'approved');--> statement-breakpoint
CREATE INDEX "community_join_requests_queue_idx" ON "community_join_requests" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "community_join_requests_user_idx" ON "community_join_requests" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "member_profile_values_field_idx" ON "member_profile_values" USING btree ("field_id","value");