CREATE TABLE "report_files" (
	"id" serial PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"file_name" text NOT NULL,
	"size" integer DEFAULT 0 NOT NULL,
	"data" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"cash_account" text DEFAULT '' NOT NULL,
	"uploaded_by_id" integer,
	"uploaded_by" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX "report_files_created_at_idx" ON "report_files" USING btree ("created_at");