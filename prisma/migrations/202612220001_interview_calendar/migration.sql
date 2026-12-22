ALTER TABLE "College" ADD COLUMN "breakMinutes" INTEGER NOT NULL DEFAULT 0
  CHECK ("breakMinutes" BETWEEN 0 AND 180);

-- The empty date is reserved for standalone and pre-existing undated timetables.
ALTER TABLE "Slot" ADD COLUMN "date" VARCHAR(10) NOT NULL DEFAULT '';
UPDATE "Slot" AS s SET "date" = d."interviewDate"
FROM "Drive" AS d WHERE s."driveId" = d."id" AND d."interviewDate" IS NOT NULL;
CREATE UNIQUE INDEX "Slot_driveId_mentor_date_time_key" ON "Slot"("driveId","mentor","date","time");
DROP INDEX "Slot_driveId_mentor_time_key";
