// Only individual post permalinks opt into X's widget.
export function xPost(href) {
    let url;
    try {
        url = new URL(href);
    } catch {
        return null;
    }

    if (
        !['https:', 'http:'].includes(url.protocol)
        || url.username
        || url.password
        || url.port
        || !/^(?:www\.)?(?:x|twitter)\.com$/i.test(url.hostname)
    ) {
        return null;
    }

    const match = url.pathname.match(/^\/(?:([a-z\d_]{1,15})\/status|i\/web\/status)\/(\d+)(?:\/(?:photo|video)\/\d+)?\/?$/i);
    return match ? { id: match[2], author: match[1] } : null;
}
