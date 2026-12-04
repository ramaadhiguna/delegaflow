import { scryptSync, timingSafeEqual } from 'node:crypto';

// this is fully insecure and only for demonstration purposes
// used to learn piscina worker setup
// RAMA DONT EVER DO THIS ON REAL LIFE
const user = {
    username: 'rama',
    salt: Buffer.from('0c84e325d4f93c3e078c750fe4ddf589', 'hex'),
    hash: Buffer.from(
        '031bbb4dcb7f5dcd0fa2589ff27a6ec1ab6c14207e3bd1a1ad031e4456f143d9f1d5f49d8213a972bcbf9b205d059c208357203d8ce0f456e01780a729f518de',
        'hex',
    ),
};

export default ({ username, password }: { username: string; password: string }) => {
    const candidate = scryptSync(password, user.salt, user.hash.length);
    return timingSafeEqual(candidate, user.hash) && username === user.username;
};
