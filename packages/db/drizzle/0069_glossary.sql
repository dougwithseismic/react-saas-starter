CREATE TABLE "glossary_names" (
	"key" text PRIMARY KEY NOT NULL,
	"term_id" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "glossary_redirects" (
	"from_path" text PRIMARY KEY NOT NULL,
	"term_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "glossary_related_answers" (
	"term_id" text NOT NULL,
	"answer_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "glossary_related_answers_term_id_answer_id_pk" PRIMARY KEY("term_id","answer_id")
);
--> statement-breakpoint
CREATE TABLE "glossary_related_terms" (
	"term_id" text NOT NULL,
	"related_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "glossary_related_terms_term_id_related_id_pk" PRIMARY KEY("term_id","related_id")
);
--> statement-breakpoint
CREATE TABLE "glossary_term_topics" (
	"term_id" text NOT NULL,
	"topic_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "glossary_term_topics_term_id_topic_id_pk" PRIMARY KEY("term_id","topic_id")
);
--> statement-breakpoint
CREATE TABLE "glossary_terms" (
	"id" text PRIMARY KEY NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"aliases" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"short_definition" text DEFAULT '' NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"author_id" text,
	"status" text DEFAULT 'draft' NOT NULL,
	"auto_link" boolean DEFAULT true NOT NULL,
	"next_step" jsonb,
	"sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"link_skips" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"updated_by" text,
	"agent_drafted_at" timestamp with time zone,
	"agent_revision" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "glossary_terms_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "answers" ADD COLUMN "term_links" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "answers" ADD COLUMN "term_link_skips" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "glossary_names" ADD CONSTRAINT "glossary_names_term_id_glossary_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_redirects" ADD CONSTRAINT "glossary_redirects_term_id_glossary_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_related_answers" ADD CONSTRAINT "glossary_related_answers_term_id_glossary_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_related_answers" ADD CONSTRAINT "glossary_related_answers_answer_id_answers_id_fk" FOREIGN KEY ("answer_id") REFERENCES "public"."answers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_related_terms" ADD CONSTRAINT "glossary_related_terms_term_id_glossary_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_related_terms" ADD CONSTRAINT "glossary_related_terms_related_id_glossary_terms_id_fk" FOREIGN KEY ("related_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_term_topics" ADD CONSTRAINT "glossary_term_topics_term_id_glossary_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."glossary_terms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_term_topics" ADD CONSTRAINT "glossary_term_topics_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glossary_terms" ADD CONSTRAINT "glossary_terms_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "glossary_names_term_idx" ON "glossary_names" USING btree ("term_id");--> statement-breakpoint
CREATE INDEX "glossary_redirects_term_idx" ON "glossary_redirects" USING btree ("term_id");--> statement-breakpoint
CREATE INDEX "glossary_related_answers_answer_idx" ON "glossary_related_answers" USING btree ("answer_id");--> statement-breakpoint
CREATE INDEX "glossary_related_terms_related_idx" ON "glossary_related_terms" USING btree ("related_id");--> statement-breakpoint
CREATE INDEX "glossary_term_topics_topic_idx" ON "glossary_term_topics" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "glossary_terms_status_idx" ON "glossary_terms" USING btree ("status");