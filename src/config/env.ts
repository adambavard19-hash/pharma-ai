import "server-only";
import { z } from "zod";

/**
 * Validation de la configuration serveur au démarrage.
 *
 * Aucune de ces valeurs n'est exposée au client : ce module importe
 * `server-only`, ce qui fait échouer la compilation si un composant client
 * tente de l'importer. Les clés d'API restent donc strictement côté serveur.
 */
const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL est requis"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  /**
   * Adresse que les PATIENTS utilisent : celle du QR code, des e-mails et des
   * liens de suivi. Doit être joignable depuis un téléphone, en HTTPS en
   * production. Vide en développement : on retombe sur APP_URL, ou sur
   * l'adresse du poste sur le réseau local quand APP_URL est « localhost ».
   */
  PUBLIC_APP_URL: z.string().url().optional(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),

  AUTH_SESSION_SECRET: z
    .string()
    .min(32, "AUTH_SESSION_SECRET doit faire au moins 32 caractères"),
  DATA_ENCRYPTION_KEY: z
    .string()
    .min(16, "DATA_ENCRYPTION_KEY est requis (32 octets encodés en base64)"),

  /**
   * L'environnement d'exécution.
   *
   * `demo` : jeu de données fictif, comptes de démonstration, tout est
   * marqué démo. `development` : le vrai parcours, sur une base de travail —
   * ce qu'on y crée est réel. `production` : idem, sans aucun raccourci.
   * Un enregistrement n'est marqué démo que dans l'environnement démo ou
   * dans une officine elle-même de démonstration.
   */
  APP_ENV: z.enum(["demo", "development", "production"]).optional(),
  /** Ancien interrupteur. Ne sert plus que de repli quand APP_ENV est absent. */
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),

  /**
   * Ce que l'application conserve sur les patients.
   *
   * `none` : aucune donnée de santé rattachée à une personne. Pas de fiche
   * patient, pas de suivi programmé, l'image de l'ordonnance est effacée dès
   * la vérification, et le plan de prise est remis scellé (clé dans le lien).
   * C'est le mode sans hébergeur HDS (docs/MODE-SANS-PATIENT.md).
   * `full` : fiches, suivis et documents conservés — exige un hébergement
   * certifié HDS (docs/HDS.md).
   */
  PATIENT_DATA_MODE: z.enum(["none", "full"]).default("full"),

  /**
   * Pré-confirmation des lignes intégralement lues.
   *
   * L'interrupteur du parcours allégé. Une ligne dont chaque champ renseigné a
   * été lu au-dessus du seuil de relecture est retenue pour l'analyse sans que
   * le pharmacien la coche ; la validation de l'ordonnance, elle, reste un
   * geste explicite et signé.
   *
   * Le mettre à « false » ramène le parcours d'avant, ligne par ligne, sans
   * migration ni déploiement particulier. C'est un allègement de garde-fou :
   * une officine doit pouvoir revenir en arrière en une variable.
   */
  PRECONFIRM_READ_LINES: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),

  AI_PROVIDER: z.enum(["mock", "anthropic", "openai"]).default("mock"),
  OCR_PROVIDER: z.enum(["mock", "anthropic", "openai", "tesseract"]).default("mock"),
  DRUG_KNOWLEDGE_PROVIDER: z.enum(["local-demo", "bdpm", "custom"]).default("local-demo"),

  ANTHROPIC_API_KEY: z.string().optional(),
  /** Accès à l'API VIDAL (contrat éditeur, 1er déc. 2026). Absents : Vidal n'est pas interrogé, rien d'autre ne change. */
  VIDAL_APP_ID: z.string().optional(),
  VIDAL_APP_KEY: z.string().optional(),
  /** Modèle de vision utilisé pour lire une ordonnance photographiée. */
  OCR_MODEL: z.string().default("claude-opus-5"),
  /** Modèle utilisé pour comprendre le traitement (classification, besoins). */
  AI_MODEL: z.string().default("claude-opus-5"),
  /** Modèle du robot de la console Super Admin (questions sur les données de la plateforme, lecture seule). */
  ADMIN_ASSISTANT_MODEL: z.string().default("claude-opus-5-5"),
  /** Effort du robot de la console : « low » répond vite, « medium » réfléchit davantage. */
  ADMIN_ASSISTANT_EFFORT: z.enum(["low", "medium", "high"]).default("low"),
  /** Le robot du site public (questions des visiteurs sur PharmaBoost) : un modèle économique, réglable. */
  PUBLIC_ASSISTANT_MODEL: z.string().default("claude-haiku-5-5"),
  /**
   * Autorisation EXPLICITE de transmettre l'image d'une ordonnance à un
   * fournisseur tiers.
   *
   * Une ordonnance photographiée est une donnée de santé. Choisir un
   * fournisseur ne suffit donc pas : il faut avoir tranché où va l'image et
   * sous quel contrat. Tant que cette variable ne vaut pas « true », la
   * lecture réelle reste désactivée et l'application le dit — plutôt que
   * d'envoyer des ordonnances de patients parce qu'une variable
   * d'environnement traînait.
   */
  OCR_SEND_IMAGES_EXTERNALLY: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  OPENAI_API_KEY: z.string().optional(),

  /**
   * Où vont les ordonnances photographiées (données de santé).
   * `local` : dossier du poste, développement seulement — refusé en production.
   * `database` : dans PostgreSQL, avec le reste des données de l'officine.
   * `s3` : stockage objet compatible S3 (Scaleway, OVHcloud, AWS…), à
   * privilégier pour un hébergement agréé HDS.
   */
  STORAGE_PROVIDER: z.enum(["local", "database", "s3"]).default("local"),
  STORAGE_LOCAL_PATH: z.string().default("./storage"),
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional(),
  /** Point d'accès pour un fournisseur compatible S3 hors AWS (ex. https://s3.fr-par.scw.cloud). */
  S3_ENDPOINT: z.string().url().optional(),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),

  // Envoi de la fiche patient et des suivis. « none » est un choix valide et
  // assumé : l'officine remet alors la fiche par impression ou QR code, et
  // l'application ne prétend jamais avoir envoyé quoi que ce soit.
  // Notifications push de l'application iPhone (APNs, clé .p8 d'Apple). Sans elles : aucun push, rien ne casse.
  APNS_KEY_ID: z.string().optional(),
  APNS_TEAM_ID: z.string().optional(),
  /** Le contenu du fichier AuthKey_XXXX.p8 (avec ses lignes BEGIN/END ; les « \n » écrits en clair sont acceptés). */
  APNS_KEY: z.string().optional(),
  APNS_BUNDLE_ID: z.string().default("app.pharmaboost.mobile"),

  /** Signature électronique des contrats : « none » tant qu'aucun prestataire n'est contractualisé. */
  SIGNATURE_PROVIDER: z.enum(["none", "yousign", "docuseal"]).default("none"),
  YOUSIGN_API_KEY: z.string().optional(),
  YOUSIGN_ENVIRONMENT: z.enum(["sandbox", "production"]).default("sandbox"),
  YOUSIGN_WEBHOOK_SECRET: z.string().optional(),
  DOCUSEAL_API_KEY: z.string().optional(),
  /** Zoom (fondateur, 5 nov. 2026) : les démonstrations en réunion Zoom, application « Server-to-Server OAuth ». */
  ZOOM_ACCOUNT_ID: z.string().optional(),
  ZOOM_CLIENT_ID: z.string().optional(),
  ZOOM_CLIENT_SECRET: z.string().optional(),
  /** « eu » : api.docuseal.eu (données en Europe) · « global » : api.docuseal.com. Le compte doit être créé sur le même serveur. */
  DOCUSEAL_REGION: z.enum(["eu", "global"]).default("eu"),
  /** Valeur de l'en-tête x-pharmaboost-secret déclaré sur le webhook DocuSeal. */
  DOCUSEAL_WEBHOOK_SECRET: z.string().optional(),
  /** Qui contresigne les contrats pour PharmaBoost quand la console n'a rien réglé (Console → Contrats). Par défaut : contact@pharmaboost.app. */
  PHARMABOOST_COUNTERSIGNER_EMAIL: z.string().optional(),

  // Abonnements : Stripe. Les clés vivent dans l'environnement, jamais dans
  // le code. En mode « test », une clé de production est refusée au démarrage.
  STRIPE_MODE: z.enum(["test", "live"]).default("test"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  /** Configuration du portail client Stripe à utiliser (facultatif : la configuration par défaut du compte sinon). */
  STRIPE_PORTAL_CONFIGURATION_ID: z.string().optional(),

  EMAIL_PROVIDER: z.enum(["none", "resend", "smtp"]).default("none"),
  SMS_PROVIDER: z.enum(["none", "twilio"]).default("none"),
  /** Expéditeur affiché, ex. « Pharmacie X <contact@pharmacie-x.fr> ». */
  EMAIL_FROM: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  /** Secret de signature des webhooks Resend (« whsec_… ») : statut délivré / rejeté des e-mails. Facultatif. */
  RESEND_WEBHOOK_SECRET: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().max(65535).optional(),
  /** TLS implicite (port 465). Par défaut STARTTLS, qui reste chiffré. */
  SMTP_SECURE: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
});

export type ServerEnv = z.infer<typeof envSchema>;

let cached: ServerEnv | null = null;

export function getEnv(): ServerEnv {
  if (cached) return cached;

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `  • ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(
      `Configuration serveur invalide. Vérifiez votre fichier .env :\n${details}`,
    );
  }

  cached = parsed.data;
  return cached;
}

export type AppEnvironment = "demo" | "development" | "production";

/** L'environnement effectif, APP_ENV d'abord, l'ancien DEMO_MODE en repli. */
export function appEnvironment(): AppEnvironment {
  const env = getEnv();
  if (env.APP_ENV) return env.APP_ENV;
  if (env.DEMO_MODE) return "demo";
  return env.NODE_ENV === "production" ? "production" : "development";
}

/** `true` lorsque l'application tourne sur le jeu de données de démonstration. */
export function isDemoMode(): boolean {
  return appEnvironment() === "demo";
}

/** `true` lorsque les lignes intégralement lues sont retenues sans être cochées. */
export function preconfirmEnabled(): boolean {
  return getEnv().PRECONFIRM_READ_LINES;
}

/** `true` lorsque l'application conserve des fiches patient (mode `full`). */
export function patientDataEnabled(): boolean {
  return getEnv().PATIENT_DATA_MODE === "full";
}

