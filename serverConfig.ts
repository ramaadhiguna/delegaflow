import type { Algorithm } from 'jsonwebtoken';

const secret = (name: string, devFallback: string) => {
    const value = process.env[name];
    if (value) return value;
    return devFallback;
};

const positiveInt = (name: string, fallback: number) => {
    const value = Number(process.env[name]);
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
};

export const workerPoolSize = positiveInt('AUTH_WORKER_POOL_SIZE', 2);
export const port = process.env.PORT || 3000;
export const token = {
    accessTokenSecret: secret('ACCESS_TOKEN_SECRET', 'dev-only-access-secret'),
    accessTokenTTL: positiveInt('ACCESS_TOKEN_TTL', 15 * 60),
    refreshTokenSecret: secret('REFRESH_TOKEN_SECRET', 'dev-only-refresh-secret'),
    refreshTokenTTL: positiveInt('REFRESH_TOKEN_TTL', 7 * 24 * 60 * 60),
    algorithm: 'HS256' as Algorithm,
};
