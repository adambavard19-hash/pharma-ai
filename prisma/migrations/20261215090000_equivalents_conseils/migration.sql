-- Les produits équivalents d'un conseil (même usage, autre gamme), trouvés avec VIDAL et validés par Adam ou Donna.
CREATE TABLE "advice_equivalents" (
    "id" TEXT NOT NULL,
    "targetKey" TEXT NOT NULL,
    "targetLabel" TEXT NOT NULL,
    "ean" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "brand" TEXT,
    "reason" TEXT NOT NULL,
    "status" "CentralStatus" NOT NULL DEFAULT 'ACTIVE',
    "decidedAt" TIMESTAMP(3),
    "decidedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advice_equivalents_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "advice_equivalents_targetKey_ean_key" ON "advice_equivalents"("targetKey", "ean");
CREATE INDEX "advice_equivalents_status_idx" ON "advice_equivalents"("status");
