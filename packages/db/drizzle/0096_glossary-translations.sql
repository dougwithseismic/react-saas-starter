CREATE TABLE "glossary_term_translations" (
	"term_id" text NOT NULL,
	"language" text NOT NULL,
	"name" text NOT NULL,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"short_definition" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"published" jsonb,
	"published_at" timestamp with time zone,
	"source" jsonb NOT NULL,
	"agent_drafted_at" timestamp with time zone,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "glossary_term_translations_term_id_language_pk" PRIMARY KEY("term_id","language")
);
--> statement-breakpoint
CREATE TABLE "glossary_translation_names" (
	"language" text NOT NULL,
	"key" text NOT NULL,
	"term_id" text NOT NULL,
	CONSTRAINT "glossary_translation_names_language_key_pk" PRIMARY KEY("language","key")
);
--> statement-breakpoint
ALTER TABLE "glossary_term_translations" ADD CONSTRAINT "glossary_term_translations_term_id_glossary_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_term_translations" ADD CONSTRAINT "glossary_term_translations_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_translation_names" ADD CONSTRAINT "glossary_translation_names_term_id_glossary_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "glossary_term_translations_language_idx" ON "glossary_term_translations" USING btree ("language");--> statement-breakpoint
CREATE INDEX "glossary_translation_names_term_idx" ON "glossary_translation_names" USING btree ("term_id","language");