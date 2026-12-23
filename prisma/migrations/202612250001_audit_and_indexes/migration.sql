CREATE TABLE "AuditEvent" (
  "id" UUID PRIMARY KEY,
  "ownerId" UUID NOT NULL,
  "actorId" UUID NOT NULL,
  "actor" VARCHAR(32) NOT NULL,
  "driveId" UUID,
  "collegeId" UUID,
  "target" VARCHAR(80) NOT NULL,
  "action" VARCHAR(48) NOT NULL,
  "detail" VARCHAR(160) NOT NULL,
  "version" INTEGER NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AuditEvent_ownerId_createdAt_id_idx"
  ON "AuditEvent" ("ownerId", "createdAt" DESC, "id" DESC);

-- Only linked students need to be read before a roster is replaced or deleted.
CREATE INDEX "Student_linked_drive_idx" ON "Student" ("driveId") WHERE "loginId" IS NOT NULL;
