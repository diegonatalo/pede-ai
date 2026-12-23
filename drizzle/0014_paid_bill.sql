ALTER TABLE "tabs" ADD COLUMN "paid_at" text;--> statement-breakpoint
ALTER TABLE "tabs" ADD COLUMN "paid_subtotal_cents" integer;--> statement-breakpoint
ALTER TABLE "tabs" ADD COLUMN "paid_service_fee_percent" integer;--> statement-breakpoint
ALTER TABLE "tabs" ADD COLUMN "paid_service_fee_cents" integer;--> statement-breakpoint
ALTER TABLE "tabs" ADD COLUMN "paid_couvert_cents" integer;--> statement-breakpoint
ALTER TABLE "tabs" ADD COLUMN "paid_total_cents" integer;