// Settings, read from environment variables when running under Node.
// (Browser-safe: no Node imports here.)
const env: Record<string, string | undefined> = (globalThis as any).process?.env ?? {};

export const config = {
  port: Number(env.PORT ?? 3000),
  host: env.HOST ?? '0.0.0.0',
  /** Folder for the embedded database, uploaded photos and backups. */
  dataDir: env.DATA_DIR ?? 'data',
  /** If set (postgres://...), use a real PostgreSQL server instead of the embedded database. */
  databaseUrl: env.DATABASE_URL ?? '',
  /** Set to "true" when served over HTTPS so session cookies are marked Secure. */
  cookieSecure: env.COOKIE_SECURE === 'true',
  /** The lab's time zone, e.g. America/Los_Angeles. Calibration due dates end at midnight there. Empty = the server's own. */
  timeZone: env.TIME_ZONE ?? '',
  /** A TrueType font file for PDFs, for scripts the built-in font lacks (Chinese, Japanese, Korean, Arabic, Hebrew, Hindi). */
  pdfFont: env.PDF_FONT ?? '',
  sessionDays: Number(env.SESSION_DAYS ?? 7),
  maxUploadBytes: Number(env.MAX_UPLOAD_MB ?? 25) * 1024 * 1024,
  /** Hours between automatic backups (embedded database mode). 0 disables. */
  backupEveryHours: Number(env.BACKUP_EVERY_HOURS ?? 24),
  backupKeep: Number(env.BACKUP_KEEP ?? 14),
  appName: env.APP_NAME ?? "Armaan's Ingenium",
  /** Text shown in a banner on every page, e.g. an export-control notice. */
  bannerText: env.BANNER_TEXT ?? '',
  /** Where to post short notices, e.g. a Slack incoming webhook. Empty = off. */
  webhookUrl: env.WEBHOOK_URL ?? '',
  /** Address people open the app at, used for links in those notices. */
  publicUrl: env.PUBLIC_URL ?? '',
  /** Built web app to serve (production). */
  webDir: env.WEB_DIR ?? 'dist/web',
  /** Seed demo data into an empty database at startup. */
  seedDemo: env.SEED_DEMO === 'true',
  /** True when the whole app runs inside the visitor's browser (GitHub Pages demo). */
  browserDemo: false,
};
