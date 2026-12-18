-- Registered organizers retain their existing access. Student accounts start without drives.
ALTER TABLE "User" ADD COLUMN "studentOnly" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Student" ADD COLUMN "loginId" UUID;
CREATE UNIQUE INDEX "Student_loginId_key" ON "Student"("loginId");
ALTER TABLE "Student" ADD CONSTRAINT "Student_loginId_fkey"
    FOREIGN KEY ("loginId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
