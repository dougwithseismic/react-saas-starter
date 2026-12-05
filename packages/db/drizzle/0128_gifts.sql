CREATE TABLE "gifts" (
	"id" text PRIMARY KEY NOT NULL,
	"plan" text NOT NULL,
	"months" integer NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"amount" integer,
	"currency" text,
	"buyer_user_id" text,
	"buyer_email" text,
	"from_name" text NOT NULL,
	"recipient_email" text NOT NULL,
	"recipient_name" text,
	"message" text,
	"send_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"send_attempts" integer DEFAULT 0 NOT NULL,
	"next_send_at" timestamp with time zone,
	"checkout_session_id" text,
	"payment_intent_id" text,
	"paid_at" timestamp with time zone,
	"refunded_at" timestamp with time zone,
	"redeemed_at" timestamp with time zone,
	"redeemed_by" text,
	"organization_id" text,
	"reminded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gifts_checkout_session_id_unique" UNIQUE("checkout_session_id"),
	CONSTRAINT "gifts_months" CHECK ("gifts"."months" in (1, 3, 6, 12))
);
--> statement-breakpoint
ALTER TABLE "plan_grants" ALTER COLUMN "order_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "plan_grants" ALTER COLUMN "order_item_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "plan_grants" ADD COLUMN "gift_id" text;--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_buyer_user_id_user_id_fk" FOREIGN KEY ("buyer_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_redeemed_by_user_id_fk" FOREIGN KEY ("redeemed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gifts" ADD CONSTRAINT "gifts_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gifts_buyer_idx" ON "gifts" USING btree ("buyer_user_id","created_at");--> statement-breakpoint
CREATE INDEX "gifts_payment_idx" ON "gifts" USING btree ("payment_intent_id");--> statement-breakpoint
CREATE INDEX "gifts_due_idx" ON "gifts" USING btree ("status","sent_at","send_at");--> statement-breakpoint
ALTER TABLE "plan_grants" ADD CONSTRAINT "plan_grants_gift_id_gifts_id_fk" FOREIGN KEY ("gift_id") REFERENCES "public"."gifts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_grants" ADD CONSTRAINT "plan_grants_gift_id_unique" UNIQUE("gift_id");--> statement-breakpoint
ALTER TABLE "plan_grants" ADD CONSTRAINT "plan_grants_has_source" CHECK ("plan_grants"."order_item_id" is not null or "plan_grants"."gift_id" is not null);