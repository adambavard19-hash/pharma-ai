-- Les téléphones qui ont ouvert l'appli PharmaBoost (compteur « Téléchargements » de la console). Additive.
CREATE TABLE "app_installs" (
    "id" TEXT NOT NULL,
    "deviceHash" TEXT NOT NULL,
    "opens" INTEGER NOT NULL DEFAULT 1,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "app_installs_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "app_installs_deviceHash_key" ON "app_installs"("deviceHash");
CREATE INDEX "app_installs_firstSeenAt_idx" ON "app_installs"("firstSeenAt");
