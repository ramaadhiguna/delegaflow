import { stat } from 'node:fs/promises';

export const dataFile = new URL('../data/orders.ndjson', import.meta.url);
export const dataSize = await stat(dataFile)
    .then((stat) => stat.size)
    .catch(() => {
        console.error('Missing data/orders.ndjson. Generate it with: node data/generate.ts');
        return process.exit(1);
    });
