CREATE TABLE "course_cohorts" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"name" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"enrolling" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "course_emails" (
	"id" text PRIMARY KEY NOT NULL,
	"enrolment_id" text NOT NULL,
	"kind" text NOT NULL,
	"key" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'claimed' NOT NULL,
	"message" jsonb,
	"tries" integer DEFAULT 0 NOT NULL,
	"tried_at" timestamp with time zone,
	"next_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "form_quiz_attempts" (
	"id" text PRIMARY KEY NOT NULL,
	"form_id" text NOT NULL,
	"user_id" text NOT NULL,
	"submission_id" text,
	"score" integer NOT NULL,
	"passed" boolean NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_enrolments" ADD COLUMN "cohort_id" text;--> statement-breakpoint
ALTER TABLE "course_enrolments" ADD COLUMN "reminders_off_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "course_lessons" ADD COLUMN "release" jsonb;--> statement-breakpoint
ALTER TABLE "course_lessons" ADD COLUMN "complete_when" text DEFAULT 'marked' NOT NULL;--> statement-breakpoint
ALTER TABLE "course_lessons" ADD COLUMN "quiz_form_id" text;--> statement-breakpoint
ALTER TABLE "course_modules" ADD COLUMN "release" jsonb;--> statement-breakpoint
ALTER TABLE "forms" ADD COLUMN "quiz" jsonb;--> statement-breakpoint
ALTER TABLE "forms" ADD COLUMN "published_quiz" jsonb;--> statement-breakpoint
ALTER TABLE "course_cohorts" ADD CONSTRAINT "course_cohorts_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_emails" ADD CONSTRAINT "course_emails_enrolment_id_course_enrolments_id_fk" FOREIGN KEY ("enrolment_id") REFERENCES "public"."course_enrolments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_quiz_attempts" ADD CONSTRAINT "form_quiz_attempts_form_id_forms_id_fk" FOREIGN KEY ("form_id") REFERENCES "public"."forms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_quiz_attempts" ADD CONSTRAINT "form_quiz_attempts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "form_quiz_attempts" ADD CONSTRAINT "form_quiz_attempts_submission_id_form_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."form_submissions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_cohorts_course_idx" ON "course_cohorts" USING btree ("course_id","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "course_cohorts_enrolling_idx" ON "course_cohorts" USING btree ("course_id") WHERE "course_cohorts"."enrolling";--> statement-breakpoint
CREATE UNIQUE INDEX "course_emails_claim_idx" ON "course_emails" USING btree ("enrolment_id","kind","key");--> statement-breakpoint
CREATE INDEX "course_emails_kind_idx" ON "course_emails" USING btree ("kind","created_at");--> statement-breakpoint
CREATE INDEX "course_emails_due_idx" ON "course_emails" USING btree ("status","next_at") WHERE "course_emails"."status" in ('retry', 'claimed');--> statement-breakpoint
CREATE INDEX "form_quiz_attempts_user_idx" ON "form_quiz_attempts" USING btree ("form_id","user_id");--> statement-breakpoint
CREATE INDEX "form_quiz_attempts_submission_idx" ON "form_quiz_attempts" USING btree ("submission_id");--> statement-breakpoint
ALTER TABLE "course_enrolments" ADD CONSTRAINT "course_enrolments_cohort_id_course_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."course_cohorts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_lessons" ADD CONSTRAINT "course_lessons_quiz_form_id_forms_id_fk" FOREIGN KEY ("quiz_form_id") REFERENCES "public"."forms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_enrolments_cohort_idx" ON "course_enrolments" USING btree ("cohort_id");--> statement-breakpoint
CREATE INDEX "course_enrolments_created_idx" ON "course_enrolments" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "course_enrolments_quiet_idx" ON "course_enrolments" USING btree ("last_active_at") WHERE "course_enrolments"."completed_at" is null;--> statement-breakpoint
CREATE INDEX "course_enrolments_completed_idx" ON "course_enrolments" USING btree ("completed_at");