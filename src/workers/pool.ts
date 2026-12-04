import { Piscina } from 'piscina';
import { workerPoolSize } from '../../serverConfig.ts';

export const workerPool = new Piscina({
    filename: new URL('./credentials.worker.ts', import.meta.url).href,
    minThreads: workerPoolSize,
    maxThreads: workerPoolSize,
});
