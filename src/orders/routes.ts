import express from 'express';
import { baseQuery, positiveNumber } from './query.ts';
import { pipeline } from 'node:stream/promises';
import { readOrderBatches } from './reader.ts';

// Ignore premature close errors when the client disconnects before the server finishes sending data.
const ignorePrematureClose = (error: { code?: string }) => {
    if (error.code !== 'ERR_STREAM_PREMATURE_CLOSE') throw error;
};

export function createOrdersRouter() {
    const router = express.Router();

    // GET /orders endpoint to retrieve order batches based on query parameters.
    router.get('/', async (req, res) => {
        const limit = positiveNumber(req.query.limit, 100, 1000);
        const query = { ...baseQuery(req.query), limit, batchSize: limit };

        for await (const batch of readOrderBatches(query)) {
            res.json(batch);
            return;
        }

        res.json({ rows: [], nextCursor: null });
    });

    // GET /orders/export endpoint to export orders in NDJSON format based on query parameters.
    router.get('/export', async (req, res) => {
        const query = {
            ...baseQuery(req.query),
            limit: positiveNumber(req.query.limit, Infinity, Number.MAX_SAFE_INTEGER),
            batchSize: 1000,
        };

        const toNdjson = async function* () {
            for await (const batch of readOrderBatches(query)) {
                yield batch.rows.map((order) => JSON.stringify(order) + '\n').join('');
            }
        };

        res.type('application/x-ndjson');
        await pipeline(toNdjson, res).catch(ignorePrematureClose);
    });

    return router;
}
