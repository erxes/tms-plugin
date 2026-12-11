ALTER TABLE "tms_payments" ADD COLUMN "invoice_currency" text;--> statement-breakpoint
ALTER TABLE "tms_payments" ADD COLUMN "invoice_amount" bigint;--> statement-breakpoint
ALTER TABLE "tms_payments" ADD COLUMN "exchange_rate" numeric(18, 8);--> statement-breakpoint
ALTER TABLE "tms_payments" ADD CONSTRAINT "tms_payments_invoice_fx_check" CHECK (("tms_payments"."invoice_currency" is null and "tms_payments"."invoice_amount" is null and "tms_payments"."exchange_rate" is null)
    or ("tms_payments"."invoice_currency" is not null and "tms_payments"."invoice_amount" > 0 and "tms_payments"."exchange_rate" > 0));