ALTER TABLE "SOSEvent" ADD COLUMN "responseManaged" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "confidence" DOUBLE PRECISION;
CREATE INDEX "SOSEvent_responseManaged_status_createdAt_idx" ON "SOSEvent" ("responseManaged","status","createdAt");
