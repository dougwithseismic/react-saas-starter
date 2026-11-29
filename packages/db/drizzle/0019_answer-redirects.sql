CREATE TABLE "answer_redirects" (
	"from_path" text PRIMARY KEY NOT NULL,
	"answer_id" text,
	"topic_id" text,
	"author_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "answer_redirects_one_target" CHECK (num_nonnulls("answer_redirects"."answer_id", "answer_redirects"."topic_id", "answer_redirects"."author_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "answer_redirects" ADD CONSTRAINT "answer_redirects_answer_id_answers_id_fk" FOREIGN KEY ("answer_id") REFERENCES "public"."answers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_redirects" ADD CONSTRAINT "answer_redirects_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "answer_redirects" ADD CONSTRAINT "answer_redirects_author_id_authors_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."authors"("id") ON DELETE cascade ON UPDATE no action;