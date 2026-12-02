-- Le profil facultatif de l'espace dans l'appli : prénom, code postal, tranche d'âge. Additive.
ALTER TABLE "app_members" ADD COLUMN "firstName" TEXT;
ALTER TABLE "app_members" ADD COLUMN "postalCode" TEXT;
ALTER TABLE "app_members" ADD COLUMN "ageRange" TEXT;
