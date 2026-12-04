import type { Algorithm } from 'jsonwebtoken';

const secret = (name: string, devFallback: string) => {
    const value = process.env[name];
    if (value) return value;
    return devFallback;
};

const ttl = (name: string, devFallback: number) => {
    const value = process.env[name];
    if (value) return parseInt(value, 10);
    return devFallback;
};

export const port = process.env.PORT || 3000;
export const token = {
    accessTokenSecret: secret('ACCESS_TOKEN_SECRET', 'dev-only-access-secret'),
    accessTokenTTL: ttl('ACCESS_TOKEN_TTL', 15 * 60),
    refreshTokenSecret: secret('REFRESH_TOKEN_SECRET', 'dev-only-refresh-secret'),
    refreshTokenTTL: ttl('REFRESH_TOKEN_TTL', 7 * 24 * 60 * 60),
    algorithm: 'HS256' as Algorithm,
};
