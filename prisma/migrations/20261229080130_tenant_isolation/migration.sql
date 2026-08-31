-- DropIndex
DROP INDEX "Endpoint_userId_idx";

-- AlterTable
ALTER TABLE "Endpoint" ADD COLUMN     "tenantId" TEXT;

-- AlterTable
ALTER TABLE "Event" ADD COLUMN     "tenantId" TEXT;

-- CreateIndex
CREATE INDEX "Endpoint_userId_tenantId_idx" ON "Endpoint"("userId", "tenantId");
