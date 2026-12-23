ALTER TABLE "orders" ADD COLUMN "request_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_session_request" ON "orders" USING btree ("session_id","request_id");