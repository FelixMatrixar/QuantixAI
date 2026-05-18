-- AlterTable: add pdfType column to Conversation (defaults to 'vector' for existing rows)
ALTER TABLE "Conversation" ADD COLUMN "pdfType" TEXT NOT NULL DEFAULT 'vector';
