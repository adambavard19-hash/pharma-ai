-- Les notifications de l'appli patients : téléphones inscrits et notifications envoyées depuis la console. Additive.
CREATE TABLE "app_push_devices" (
    "id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "memberId" TEXT,
    "environment" TEXT NOT NULL DEFAULT 'production',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "disabledAt" TIMESTAMP(3),
    CONSTRAINT "app_push_devices_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "app_push_devices_token_key" ON "app_push_devices"("token");
CREATE INDEX "app_push_devices_memberId_idx" ON "app_push_devices"("memberId");
ALTER TABLE "app_push_devices" ADD CONSTRAINT "app_push_devices_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "app_members"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "app_push_campaigns" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "screen" TEXT NOT NULL,
    "audience" JSONB NOT NULL,
    "audienceLabel" TEXT NOT NULL,
    "targeted" INTEGER NOT NULL DEFAULT 0,
    "sent" INTEGER NOT NULL DEFAULT 0,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "app_push_campaigns_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "app_push_campaigns_createdAt_idx" ON "app_push_campaigns"("createdAt");
