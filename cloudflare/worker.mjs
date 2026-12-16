const noStore = { 'Cache-Control': 'no-store' };
const maxBodyBytes = 16000;

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function json(data, status = 200) {
    return Response.json(data, { status, headers: noStore });
}

async function readPath(request) {
    if (request.headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json' || !request.body) {
        throw new RequestError(400, 'Expected a JSON request.');
    }
    if (Number(request.headers.get('Content-Length')) > maxBodyBytes) {
        throw new RequestError(413, 'This graph URL is too long to shorten.');
    }

    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let text = '';
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBodyBytes) {
            await reader.cancel();
            throw new RequestError(413, 'This graph URL is too long to shorten.');
        }
        text += decoder.decode(value, { stream: true });
    }

    try {
        return JSON.parse(text + decoder.decode())?.path;
    } catch {
        throw new RequestError(400, 'Expected a JSON request.');
    }
}

async function createShortLink(request, env, origin) {
    if (request.headers.get('Origin') !== origin) {
        throw new RequestError(403, 'Open FuzzyGraph to create a short link.');
    }
    const path = await readPath(request);
    if (typeof path !== 'string' || path.length > 12000 || !/^\/v\d+\.html\?/.test(path)) {
        throw new RequestError(400, 'This graph URL cannot be shortened. You can still copy the full link.');
    }
    const target = new URL(path, origin);
    if (target.origin !== origin || target.searchParams.has('download') || target.hash) {
        throw new RequestError(400, 'Invalid FuzzyGraph share URL.');
    }
    const destination = target.pathname + target.search;
    const creatorIp = request.headers.get('CF-Connecting-IP') || null;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(6)), byte => byte.toString(16).padStart(2, '0')).join('');
    const db = env.fuzzygraph_db;
    const [, lookup] = await db.batch([
        db.prepare(`INSERT INTO short_links (id, path, creator_ip, created_at)
            SELECT ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
            WHERE NOT EXISTS (SELECT 1 FROM short_links WHERE path = ?)
            ON CONFLICT(id) DO NOTHING`).bind(id, destination, creatorIp, destination),
        db.prepare('SELECT id FROM short_links WHERE path = ? ORDER BY id LIMIT 1').bind(destination),
    ]);
    const link = lookup.results[0];
    if (!link) throw new RequestError(503, 'Try creating the short link again.');
    return json({ url: '/s/' + link.id }, 201);
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        try {
            if (url.pathname === '/api/links') {
                if (request.method !== 'POST') {
                    return new Response('Method not allowed.', { status: 405, headers: { ...noStore, Allow: 'POST' } });
                }
                return await createShortLink(request, env, url.origin);
            }
            if (url.pathname.startsWith('/api/')) return json({ error: 'This page does not exist.' }, 404);
            if (request.method !== 'GET' && request.method !== 'HEAD') {
                return new Response('Method not allowed.', { status: 405, headers: { ...noStore, Allow: 'GET, HEAD' } });
            }
            const short = /^\/s\/([a-f0-9]{12})$/.exec(url.pathname);
            if (short) {
                const link = await env.fuzzygraph_db.prepare('SELECT path FROM short_links WHERE id = ?').bind(short[1]).first();
                if (link) return new Response(null, { status: 302, headers: { ...noStore, Location: link.path } });
                return new Response('This short link does not exist.', { status: 404, headers: noStore });
            }
            if (url.pathname === '/') {
                url.pathname = '/index.html';
                return env.ASSETS.fetch(new Request(url, request));
            }
            return env.ASSETS.fetch(request);
        } catch (error) {
            if (error instanceof RequestError) return json({ error: error.message }, error.status);
            console.error('FuzzyGraph short link request failed', error);
            return json({ error: 'Short links are temporarily unavailable.' }, 503);
        }
    },
};
