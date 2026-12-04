module.exports = {
    apps: [
        {
            name: 'delegaflow',
            script: 'server.ts',
            interpreter: 'node',
            exec_mode: 'cluster',
            instances: Number(process.env.PM2_INSTANCES) || 4,
            kill_timeout: 10000,
            max_memory_restart: '512M',
        },
    ],
};
