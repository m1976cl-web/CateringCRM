CREATE TABLE IF NOT EXISTS "company_settings" (
	"id" integer PRIMARY KEY DEFAULT 1,
	"company_name" varchar(200) DEFAULT '' NOT NULL,
	"phone" varchar(40) DEFAULT '' NOT NULL,
	"email" varchar(160) DEFAULT '' NOT NULL,
	"address" varchar(300) DEFAULT '' NOT NULL,
	"quote_notes" text DEFAULT 'Cotización válida por el plazo indicado. Precio sujeto a cambios de menú.' NOT NULL,
	"quote_validity_days" integer DEFAULT 15 NOT NULL,
	"add_iva" boolean DEFAULT true NOT NULL,
	"iva_rate" double precision DEFAULT 19 NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
