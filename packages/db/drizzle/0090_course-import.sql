CREATE TABLE "course_import_rows" (
	"import_id" text NOT NULL,
	"line" integer NOT NULL,
	"data" jsonb,
	"status" text DEFAULT 'queued' NOT NULL,
	"reason" text,
	CONSTRAINT "course_import_rows_import_id_line_pk" PRIMARY KEY("import_id","line")
);
--> statement-breakpoint
CREATE TABLE "course_imports" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"platform" text NOT NULL,
	"course_id" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"invite" boolean DEFAULT false NOT NULL,
	"total" integer DEFAULT 0 NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "course_translations" (
	"course_id" text NOT NULL,
	"language" text NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"published" jsonb,
	"source" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"drafted_by_agent" boolean DEFAULT false NOT NULL,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "course_translations_course_id_language_pk" PRIMARY KEY("course_id","language")
);
--> statement-breakpoint
CREATE TABLE "course_words" (
	"language" text PRIMARY KEY NOT NULL,
	"words" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_lessons" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "course_modules" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "course_import_rows" ADD CONSTRAINT "course_import_rows_import_id_course_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."course_imports"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_imports" ADD CONSTRAINT "course_imports_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_imports" ADD CONSTRAINT "course_imports_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_translations" ADD CONSTRAINT "course_translations_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_translations" ADD CONSTRAINT "course_translations_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_words" ADD CONSTRAINT "course_words_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_import_rows_status_idx" ON "course_import_rows" USING btree ("import_id","status");--> statement-breakpoint
CREATE INDEX "course_imports_created_idx" ON "course_imports" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "course_imports_status_idx" ON "course_imports" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "course_lessons_origin_idx" ON "course_lessons" USING btree ("course_id","origin") WHERE "course_lessons"."origin" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "course_modules_origin_idx" ON "course_modules" USING btree ("course_id","origin") WHERE "course_modules"."origin" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "courses_origin_idx" ON "courses" USING btree ("origin") WHERE "courses"."origin" is not null;