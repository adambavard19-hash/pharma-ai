import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Le passage quotidien : les relances d'abord (comportement et clés de réponse
 * inchangés), puis les campagnes, les annonces aux patients, la purge, celle des
 * fichiers de stock de plus de 90 jours, la fermeture des dépôts de stock restés
 * « en cours » et l'effacement des adresses e-mail du bilan au comptoir restées en
 * base. Chaque étape est isolée : un échec ne coupe pas les autres et ne
 * devient jamais un faux zéro.
 */

const mocks = vi.hoisted(() => ({
  runAutomations: vi.fn(),
  processDueCampaigns: vi.fn(),
  resumeStuckAnnouncements: vi.fn(),
  purgeStalePatientNews: vi.fn(),
  purgeExpiredDepositFiles: vi.fn(),
  closeStalledDeposits: vi.fn(),
  sendMonthlyCounterReports: vi.fn(),
  purgeCounterEmails: vi.fn(),
  runStockLearningPass: vi.fn(),
  scheduleLearningContinuation: vi.fn(),
  after: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/server/services/admin/automations", () => ({ runAutomations: mocks.runAutomations }));
vi.mock("@/server/services/admin/campaigns", () => ({ processDueCampaigns: mocks.processDueCampaigns }));
vi.mock("@/server/services/patient-news", () => ({ resumeStuckAnnouncements: mocks.resumeStuckAnnouncements, purgeStalePatientNews: mocks.purgeStalePatientNews }));
vi.mock("@/server/services/counter-results", () => ({ sendMonthlyCounterReports: mocks.sendMonthlyCounterReports }));
vi.mock("@/server/services/cure-reminders", () => ({ sendDueCureReminders: async () => ({ due: 0, sent: 0, failed: 0, cancelled: 0, stoppedEarly: false }) }));
vi.mock("@/server/services/launch-day", () => ({ sendAutomaticLaunchDays: async () => ({ day: "", pharmacies: 0, sent: 0, failed: 0 }) }));
vi.mock("@/server/services/weekly-digest", () => ({ sendDailyDigests: async () => ({ day: "2026-10-15", pharmacies: 0, sent: 0, skipped: 0, failed: 0, stoppedEarly: false }), sendMorningCoaching: async () => ({ day: "2026-10-15", sent: 0, skipped: 0, failed: 0, stoppedEarly: false }) }));
vi.mock("@/server/services/app-member-emails", () => ({ sendDueAppEmails: async () => ({ sent: 0, failed: 0 }) }));
vi.mock("@/server/services/counter-window", () => ({ purgeCounterEmails: mocks.purgeCounterEmails }));
vi.mock("@/server/services/stock-learning", () => ({ runStockLearningPass: mocks.runStockLearningPass }));
vi.mock("@/server/services/stock-learning-chain", () => ({ scheduleLearningContinuation: mocks.scheduleLearningContinuation }));
vi.mock("next/server", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/server")>()), after: mocks.after }));
vi.mock("@/server/services/stock-deposits", () => ({ purgeExpiredDepositFiles: mocks.purgeExpiredDepositFiles, closeStalledDeposits: mocks.closeStalledDeposits }));
// Les dates courtes atteintes sortent du suivi chaque matin (16 oct. 2026).
vi.mock("@/server/services/stock-lots", () => ({ retireReachedLots: async () => 0 }));

const { GET } = await import("@/app/api/cron/automatisations/route");

const REPORT = { dryRun: false, enabledRules: 2, planned: 3, sent: 2, failed: 0, simulated: 1, skipped: 0, internal: 0, alreadyDone: 4, errors: [] as string[], items: [{ detail: "ne sort jamais" }] };
const request = (authorization?: string) => new Request("http://localhost/api/cron/automatisations", { headers: authorization ? { authorization } : {} });
const authorized = () => GET(request("Bearer secret-de-test"));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("CRON_SECRET", "secret-de-test");
  mocks.runAutomations.mockResolvedValue(REPORT);
  mocks.processDueCampaigns.mockResolvedValue({ started: 1, resumed: 2 });
  mocks.resumeStuckAnnouncements.mockResolvedValue(3);
  mocks.purgeStalePatientNews.mockResolvedValue(4);
  mocks.purgeExpiredDepositFiles.mockResolvedValue({ purged: 5 });
  mocks.closeStalledDeposits.mockResolvedValue({ failed: 2, superseded: 1, jobsClosed: 3 });
  mocks.sendMonthlyCounterReports.mockResolvedValue({ month: "2026-09", pharmacies: 0, sent: 0, skipped: 0, failed: 0 });
  mocks.purgeCounterEmails.mockResolvedValue({ erased: 2, moreToDo: false });
  mocks.runStockLearningPass.mockResolvedValue({ pharmacies: 3, processed: 3, skipped: 0, moreToDo: false });
  mocks.scheduleLearningContinuation.mockResolvedValue(true);
  mocks.after.mockImplementation((work: () => Promise<unknown>) => void work());
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("protection", () => {
  it("503 sans CRON_SECRET, 401 avec un mauvais jeton : aucune étape ne tourne", async () => {
    vi.stubEnv("CRON_SECRET", "");
    expect((await authorized()).status).toBe(503);
    vi.stubEnv("CRON_SECRET", "secret-de-test");
    expect((await GET(request("Bearer mauvais"))).status).toBe(401);
    expect((await GET(request())).status).toBe(401);
    for (const mock of Object.values(mocks)) expect(mock).not.toHaveBeenCalled();
  });
});

describe("passage complet", () => {
  it("les clés existantes sont inchangées ; campagnes, nouveautés, fichiers de stock et dépôts bloqués s'ajoutent ; le détail ne sort pas", async () => {
    const response = await authorized();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      dryRun: false,
      enabledRules: 2,
      planned: 3,
      sent: 2,
      failed: 0,
      simulated: 1,
      skipped: 0,
      internal: 0,
      alreadyDone: 4,
      errors: [],
      campaigns: { started: 1, resumed: 2 },
      news: { resumed: 3, purged: 4 },
      stockFiles: { purged: 5 },
      stalledDeposits: { failed: 2, superseded: 1, jobsClosed: 3 },
      reachedLots: 0,
      counterEmails: { erased: 2, moreToDo: false },
      counterReports: { month: "2026-09", pharmacies: 0, sent: 0, skipped: 0, failed: 0 },
      cureReminders: { due: 0, sent: 0, failed: 0, cancelled: 0, stoppedEarly: false },
      morningCoaching: { day: "2026-10-15", sent: 0, skipped: 0, failed: 0, stoppedEarly: false },
      appEmails: { sent: 0, failed: 0 },
      offerAlerts: null,
      weeklyDigests: { day: "2026-10-15", pharmacies: 0, sent: 0, skipped: 0, failed: 0, stoppedEarly: false },
      launchDays: { day: "", pharmacies: 0, sent: 0, failed: 0 },
      stockLearning: { pharmacies: 3, processed: 3, skipped: 0, moreToDo: false },
    });
  });

  it("dans l'ordre : adresses du bilan, relances, campagnes, annonces restées en plan, purge, fichiers de stock, dépôts bloqués — avec le même instant", async () => {
    await authorized();
    // L'effacement des adresses du bilan passe EN PREMIER : la promesse des 48 heures ne dépend d'aucune étape longue.
    const order = [mocks.purgeCounterEmails, mocks.runAutomations, mocks.processDueCampaigns, mocks.resumeStuckAnnouncements, mocks.purgeStalePatientNews, mocks.purgeExpiredDepositFiles, mocks.closeStalledDeposits, mocks.sendMonthlyCounterReports, mocks.runStockLearningPass].map((mock) => mock.mock.invocationCallOrder[0]);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(mocks.runAutomations).toHaveBeenCalledWith({ now: expect.any(Date), dryRun: false });
    const now = mocks.runAutomations.mock.calls[0][0].now as Date;
    expect(mocks.processDueCampaigns).toHaveBeenCalledWith(now);
    expect(mocks.resumeStuckAnnouncements).toHaveBeenCalledWith(now);
    expect(mocks.purgeStalePatientNews).toHaveBeenCalledWith(now);
    expect(mocks.purgeExpiredDepositFiles).toHaveBeenCalledWith(now);
    expect(mocks.closeStalledDeposits).toHaveBeenCalledWith(now);
    expect(mocks.purgeCounterEmails).toHaveBeenCalledWith(now);
  });
});

describe("les adresses e-mail du bilan au comptoir", () => {
  it("sont effacées à chaque passage, avant les étapes longues : la promesse des 48 heures ne dépend pas d'elles", async () => {
    await authorized();
    expect(mocks.purgeCounterEmails).toHaveBeenCalledTimes(1);
    expect(mocks.purgeCounterEmails.mock.invocationCallOrder[0]).toBeLessThan(mocks.sendMonthlyCounterReports.mock.invocationCallOrder[0]);
    expect(mocks.purgeCounterEmails.mock.invocationCallOrder[0]).toBeLessThan(mocks.runStockLearningPass.mock.invocationCallOrder[0]);
  });

  it("un échec de l'effacement est journalisé et dit « inconnu » (null) ; les autres étapes tournent", async () => {
    mocks.purgeCounterEmails.mockRejectedValue(new Error("base occupée"));
    const response = await authorized();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sent: 2, stalledDeposits: { failed: 2 }, counterEmails: null, counterReports: { month: "2026-09" }, stockLearning: { processed: 3 } });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("adresses e-mail du comptoir"), expect.any(Error));
  });

  it("une erreur des relances n'empêche pas l'effacement", async () => {
    mocks.runAutomations.mockRejectedValue(new Error("relances en panne"));
    await expect(authorized()).rejects.toThrow("relances en panne");
    expect(mocks.purgeCounterEmails).toHaveBeenCalled();
  });
});

describe("le bilan mensuel du comptoir et la connaissance du stock", () => {
  it("passent EN DERNIER : les relances ne les attendent jamais, et la connaissance du stock reçoit une échéance", async () => {
    await authorized();
    expect(mocks.runStockLearningPass).toHaveBeenCalledWith({ deadlineAt: expect.any(Number) });
    const deadline = mocks.runStockLearningPass.mock.calls[0][0].deadlineAt as number;
    expect(deadline - Date.now()).toBeLessThan(231_000);
    expect(deadline - Date.now()).toBeGreaterThan(200_000);
  });

  it("un échec du bilan mensuel n'empêche ni la connaissance du stock ni la réponse : « inconnu » (null)", async () => {
    mocks.sendMonthlyCounterReports.mockRejectedValue(new Error("messagerie"));
    const body = await (await authorized()).json();
    expect(body).toMatchObject({ sent: 2, counterReports: null, stockLearning: { processed: 3 } });
    expect(mocks.runStockLearningPass).toHaveBeenCalled();
  });

  it("un échec de la connaissance du stock ne touche pas les relances déjà parties", async () => {
    mocks.runStockLearningPass.mockRejectedValue(new Error("modèle indisponible"));
    expect(await (await authorized()).json()).toMatchObject({ sent: 2, stockLearning: null });
  });

  it("quand il reste du travail, un autre passage est demandé (avec son propre temps) ; sinon rien", async () => {
    await authorized();
    expect(mocks.scheduleLearningContinuation).not.toHaveBeenCalled();
    mocks.runStockLearningPass.mockResolvedValue({ pharmacies: 3, processed: 1, skipped: 2, moreToDo: true });
    await authorized();
    expect(mocks.scheduleLearningContinuation).toHaveBeenCalledWith({ depth: 1 });
  });

  it("une erreur des relances remonte toujours, mais la connaissance du stock a tourné quand même", async () => {
    mocks.runAutomations.mockRejectedValue(new Error("relances en panne"));
    await expect(authorized()).rejects.toThrow("relances en panne");
    expect(mocks.runStockLearningPass).toHaveBeenCalled();
  });
});

describe("chaque étape est isolée", () => {
  it("les campagnes en échec : les autres étapes tournent, la réponse dit « inconnu » (null), pas zéro", async () => {
    mocks.processDueCampaigns.mockRejectedValue(new Error("base indisponible"));
    const response = await authorized();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sent: 2, campaigns: null, news: { resumed: 3, purged: 4 } });
    expect(mocks.resumeStuckAnnouncements).toHaveBeenCalled();
    expect(mocks.purgeStalePatientNews).toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("les annonces aux patients en échec : campagnes et purge tournent", async () => {
    mocks.resumeStuckAnnouncements.mockRejectedValue(new Error("boom"));
    expect(await (await authorized()).json()).toMatchObject({ campaigns: { started: 1, resumed: 2 }, news: { resumed: null, purged: 4 } });
    expect(mocks.purgeStalePatientNews).toHaveBeenCalled();
  });

  it("la purge en échec : le reste est rendu", async () => {
    mocks.purgeStalePatientNews.mockRejectedValue(new Error("boom"));
    expect(await (await authorized()).json()).toMatchObject({ campaigns: { started: 1, resumed: 2 }, news: { resumed: 3, purged: null } });
  });

  it("les fichiers de stock en échec : le reste est rendu, « inconnu » (null) et jamais zéro", async () => {
    mocks.purgeExpiredDepositFiles.mockRejectedValue(new Error("stockage injoignable"));
    const response = await authorized();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ campaigns: { started: 1, resumed: 2 }, news: { resumed: 3, purged: 4 }, stockFiles: null });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("fichiers de stock"), expect.any(Error));
  });

  it("les dépôts de stock bloqués en échec : le reste est rendu, « inconnu » (null), et les fichiers de stock tournent", async () => {
    mocks.closeStalledDeposits.mockRejectedValue(new Error("base occupée"));
    const response = await authorized();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ sent: 2, stockFiles: { purged: 5 }, stalledDeposits: null });
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining("dépôts de stock bloqués"), expect.any(Error));
  });

  it("la purge des fichiers de stock en échec n'empêche pas de fermer les dépôts bloqués", async () => {
    mocks.purgeExpiredDepositFiles.mockRejectedValue(new Error("stockage injoignable"));
    expect(await (await authorized()).json()).toMatchObject({ stockFiles: null, stalledDeposits: { failed: 2, superseded: 1, jobsClosed: 3 } });
  });

  it("un compteur vraiment à zéro reste zéro : seul un échec est « inconnu »", async () => {
    mocks.processDueCampaigns.mockResolvedValue({ started: 0, resumed: 0 });
    mocks.resumeStuckAnnouncements.mockResolvedValue(0);
    mocks.purgeStalePatientNews.mockResolvedValue(0);
    mocks.purgeExpiredDepositFiles.mockResolvedValue({ purged: 0 });
    mocks.closeStalledDeposits.mockResolvedValue({ failed: 0, superseded: 0, jobsClosed: 0 });
    expect(await (await authorized()).json()).toMatchObject({ campaigns: { started: 0, resumed: 0 }, news: { resumed: 0, purged: 0 }, stockFiles: { purged: 0 }, stalledDeposits: { failed: 0, superseded: 0, jobsClosed: 0 } });
  });

  it("les relances en échec : les autres étapes tournent quand même, puis l'erreur remonte comme avant", async () => {
    const failure = new Error("relances en panne");
    mocks.runAutomations.mockRejectedValue(failure);
    await expect(authorized()).rejects.toBe(failure);
    expect(mocks.processDueCampaigns).toHaveBeenCalled();
    expect(mocks.resumeStuckAnnouncements).toHaveBeenCalled();
    expect(mocks.purgeStalePatientNews).toHaveBeenCalled();
    expect(mocks.purgeExpiredDepositFiles).toHaveBeenCalled();
    expect(mocks.closeStalledDeposits).toHaveBeenCalled();
  });

  it("toutes les étapes nouvelles en échec : les relances rendent leur réponse habituelle", async () => {
    mocks.processDueCampaigns.mockRejectedValue(new Error("a"));
    mocks.resumeStuckAnnouncements.mockRejectedValue(new Error("b"));
    mocks.purgeStalePatientNews.mockRejectedValue(new Error("c"));
    mocks.purgeExpiredDepositFiles.mockRejectedValue(new Error("d"));
    mocks.closeStalledDeposits.mockRejectedValue(new Error("e"));
    const body = await (await authorized()).json();
    expect(body).toMatchObject({ dryRun: false, enabledRules: 2, sent: 2, campaigns: null, news: { resumed: null, purged: null }, stockFiles: null, stalledDeposits: null });
  });
});
