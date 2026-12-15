export async function shortenShareUrl(shareUrl, signal) {
    const url = new URL(shareUrl);
    const response = await fetch('/api/links', {
        method: 'POST',
        cache: 'no-store',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: url.pathname + url.search }),
    });
    if (!response.ok) throw new Error('Short links are unavailable.');
    const data = await response.json();
    if (!/^\/s\/[a-f0-9]{12}$/.test(data?.url)) throw new Error('Invalid short link.');
    return new URL(data.url, location.href).href;
}
