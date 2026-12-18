-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('APPLIED', 'SHORTLISTED', 'REJECTED');

-- AlterTable
ALTER TABLE "Drive" ADD COLUMN     "companyId" UUID,
ADD COLUMN     "fixed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "interviewDate" VARCHAR(10);

-- CreateTable
CREATE TABLE "College" (
    "id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "code" VARCHAR(24) NOT NULL,
    "ownerId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "College_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Enrollment" (
    "collegeId" UUID NOT NULL,
    "id" VARCHAR(60) NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "nameKey" TEXT NOT NULL,
    "email" VARCHAR(254),
    "eligible" BOOLEAN NOT NULL,
    "loginId" UUID,

    CONSTRAINT "Enrollment_pkey" PRIMARY KEY ("collegeId","id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" UUID NOT NULL,
    "name" VARCHAR(60) NOT NULL,
    "nameKey" TEXT NOT NULL,
    "collegeId" UUID NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Application" (
    "driveId" UUID NOT NULL,
    "collegeId" UUID NOT NULL,
    "enrollmentId" VARCHAR(60) NOT NULL,
    "status" "ApplicationStatus" NOT NULL,

    CONSTRAINT "Application_pkey" PRIMARY KEY ("driveId","enrollmentId")
);

-- CreateIndex
CREATE UNIQUE INDEX "College_code_key" ON "College"("code");

-- CreateIndex
CREATE INDEX "College_ownerId_idx" ON "College"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_loginId_key" ON "Enrollment"("loginId");

-- CreateIndex
CREATE INDEX "Enrollment_collegeId_nameKey_idx" ON "Enrollment"("collegeId", "nameKey");

-- CreateIndex
CREATE UNIQUE INDEX "Company_collegeId_nameKey_key" ON "Company"("collegeId", "nameKey");

-- CreateIndex
CREATE INDEX "Application_collegeId_enrollmentId_idx" ON "Application"("collegeId", "enrollmentId");

-- CreateIndex
CREATE INDEX "Drive_companyId_idx" ON "Drive"("companyId");

-- AddForeignKey
ALTER TABLE "Drive" ADD CONSTRAINT "Drive_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "College" ADD CONSTRAINT "College_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Enrollment" ADD CONSTRAINT "Enrollment_loginId_fkey" FOREIGN KEY ("loginId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Company" ADD CONSTRAINT "Company_collegeId_fkey" FOREIGN KEY ("collegeId") REFERENCES "College"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_driveId_fkey" FOREIGN KEY ("driveId") REFERENCES "Drive"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Application" ADD CONSTRAINT "Application_collegeId_enrollmentId_fkey" FOREIGN KEY ("collegeId", "enrollmentId") REFERENCES "Enrollment"("collegeId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
