CREATE TABLE "site_component_presence" (
	"component_id" text NOT NULL,
	"user_id" text NOT NULL,
	"tab" text NOT NULL,
	"seen_at" timestamp with time zone NOT NULL,
	"editing_at" timestamp with time zone,
	CONSTRAINT "site_component_presence_component_id_user_id_tab_pk" PRIMARY KEY("component_id","user_id","tab")
);
--> statement-breakpoint
CREATE TABLE "site_component_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"component_id" text NOT NULL,
	"number" integer NOT NULL,
	"name" text NOT NULL,
	"snapshot" jsonb NOT NULL,
	"published_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "site_components" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"draft" jsonb NOT NULL,
	"published" jsonb,
	"published_at" timestamp with time zone,
	"published_by" text,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" text,
	"purge_checked_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "page_schedules" ADD COLUMN "components" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "site_component_presence" ADD CONSTRAINT "site_component_presence_component_id_site_components_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."site_components"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_component_presence" ADD CONSTRAINT "site_component_presence_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_component_versions" ADD CONSTRAINT "site_component_versions_component_id_site_components_id_fk" FOREIGN KEY ("component_id") REFERENCES "public"."site_components"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_component_versions" ADD CONSTRAINT "site_component_versions_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_components" ADD CONSTRAINT "site_components_published_by_user_id_fk" FOREIGN KEY ("published_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_components" ADD CONSTRAINT "site_components_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_components" ADD CONSTRAINT "site_components_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_components" ADD CONSTRAINT "site_components_deleted_by_user_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "site_component_presence_seen_idx" ON "site_component_presence" USING btree ("seen_at");--> statement-breakpoint
CREATE UNIQUE INDEX "site_component_versions_number_idx" ON "site_component_versions" USING btree ("component_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "site_components_name_idx" ON "site_components" USING btree (lower("name")) WHERE "site_components"."deleted_at" is null;