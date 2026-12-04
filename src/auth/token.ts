import jwt from 'jsonwebtoken';
import { token } from '../../serverConfig.ts';
import type { NextFunction, Request, Response } from 'express';

type TokenKind = 'access' | 'refresh';

const tokenConfig = {
    access: { secret: token.accessTokenSecret, ttl: token.accessTokenTTL },
    refresh: { secret: token.refreshTokenSecret, ttl: token.refreshTokenTTL },
};

const tokenSigner = (kind: TokenKind, username: string) =>
    jwt.sign({}, tokenConfig[kind].secret, {
        subject: username,
        algorithm: token.algorithm,
        expiresIn: `${tokenConfig[kind].ttl}s`,
    });

export const tokenVerifier = (kind: TokenKind, value: string) => {
    try {
        const payload = jwt.verify(value, tokenConfig[kind].secret, {
            algorithms: [token.algorithm],
        });

        return typeof payload === 'object' && payload.sub ? payload.sub : null;
    } catch {
        return null;
    }
};

export const tokenPairIssuer = (username: string) => ({
    tokenType: 'Bearer',
    accessToken: tokenSigner('access', username),
    refreshToken: tokenSigner('refresh', username),
    expiresIn: token.accessTokenTTL,
});

export const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const [scheme, value] = req.get('Authorization')?.split(' ') ?? [];
    const username = scheme === 'Bearer' && value ? tokenVerifier('access', value) : null;

    if (!username) {
        return res.status(401).json({ message: 'Unauthorized' });
    }

    res.locals.username = username;
    next();
};
