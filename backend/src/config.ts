function need(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const config = {
  get databaseUrl() { return need('DATABASE_URL', 'postgres://tilli_app:tilli_app@localhost:5432/tilli'); },
  get adminUrl() { return need('DATABASE_ADMIN_URL', 'postgres://postgres@localhost:5432/postgres'); },
  get appDbPassword() { return need('TILLI_APP_DB_PASSWORD', 'tilli_app'); },
  get jwtSecret() {
    const s = need('JWT_SECRET', process.env.NODE_ENV === 'production' ? undefined : 'dev-only-secret-change-me');
    if (process.env.NODE_ENV === 'production' && s.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
    return s;
  },
  get port() { return Number(process.env.PORT ?? 4000); },
  get smsMode() { return process.env.SMS_MODE ?? 'dev'; },
  trialDays: 30,
  accessTokenMinutes: 15,
  refreshTokenDays: 30,
  maxFailedLogins: 5,
  maxFailedPins: 5,
  lockMinutes: 15,
  codeMinutes: 10,
  maxCodeAttempts: 5,
  resendSeconds: 60,
};
