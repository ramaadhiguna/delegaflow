import express from 'express';
import { workerPool } from '../workers/pool.ts';
import { tokenPairIssuer, tokenVerifier } from './token.ts';

export const createAuthRouter = () => {
    const router = express.Router();
    router.use(express.json());

    router.post('/login', async (req, res) => {
        const { username, password } = req.body ?? {};
        if (
            !username ||
            !password ||
            typeof username !== 'string' ||
            typeof password !== 'string'
        ) {
            return res.status(400).json({ message: 'Invalid username or password' });
        }

        (await workerPool.run({ username, password }))
            ? res.json(tokenPairIssuer(username))
            : res.status(401).json({
                  message: 'Wrong username and password',
              });
    });

    router.post('/refresh', async (req, res) => {
        const value = req.get('x-refresh-token');
        const username = value ? tokenVerifier('refresh', value) : null;

        return username
            ? res.json(tokenPairIssuer(username))
            : res.status(401).json({ message: 'Unauthorized' });
    });

    return router;
};
