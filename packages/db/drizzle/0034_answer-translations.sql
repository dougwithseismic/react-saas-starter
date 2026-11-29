CREATE TABLE "answer_translations" (
	"answer_id" text NOT NULL,
	"language" text NOT NULL,
	"question" text NOT NULL,
	"short_answer" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"published" jsonb,
	"published_at" timestamp with time zone,
	"source" jsonb NOT NULL,
	"agent_drafted_at" timestamp with time zone,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "answer_translations_answer_id_language_pk" PRIMARY KEY("answer_id","language")
);
--> statement-breakpoint
ALTER TABLE "answer_translations" ADD CONSTRAINT "answer_translations_answer_id_answers_id_fk" FOREIGN KEY ("answer_id") REFERENCES "public"."answers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_translations" ADD CONSTRAINT "answer_translations_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;