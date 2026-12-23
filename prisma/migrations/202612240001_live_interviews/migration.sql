-- Rotate the per-appointment revision on every live state transition.
ALTER TABLE "Assignment"
  ADD COLUMN "liveId" UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN "checkedIn" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "phase" VARCHAR(12) NOT NULL DEFAULT 'scheduled',
  ADD COLUMN "delay" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "Assignment_phase_check" CHECK ("phase" IN ('scheduled','running','completed')),
  ADD CONSTRAINT "Assignment_delay_check" CHECK ("delay" BETWEEN 0 AND 180);
CREATE UNIQUE INDEX "Assignment_liveId_key" ON "Assignment"("liveId");
