import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { h } from 'hastscript';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkDirective from 'remark-directive';
import remarkRehype from 'remark-rehype';
import rehypeStringify from 'rehype-stringify';
import remarkStaticEmbeds, {
    embedKey,
    fetchMetadata,
    normalizeComponent,
    parsePage,
    populateCache,
    publicTarget,
} from '../src/index.mjs';
import { cachedEmbedsLoader } from '../src/astro.mjs';

const payload = JSON.parse(await readFile(new URL('./fixtures/component-embed.json', import.meta.url), 'utf8'));
const render = async (source, options) => String(
    await unified()
        .use(remarkParse)
        .use(remarkDirective)
        .use(remarkStaticEmbeds, options)
        .use(remarkRehype)
        .use(rehypeStringify)
        .process(source),
);

async function temporary(run) {
    const directory = await mkdtemp(join(tmpdir(), 'remark-static-embeds-'));
    try {
        await run(join(directory, 'embeds.json'), directory);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
}

test('X status embeds preserve a safe fallback, enable DNT, and support OG opt-out', async () => temporary(async (cache_path) => {
    for (const host of ['x.com', 'twitter.com', 'www.twitter.com']) {
        const href = `https://${host}/jack/status/20?ref=test#media`;
        const html = await render(`::embed{url="${href}" title="A <post>" description="Fallback text"}`, { cachePath: cache_path });
        assert.match(html, /data-x-post="20"/);
        assert.match(html, /data-dnt="true"/);
        assert.match(html, /X · @jack/);
        assert.match(html, /A &#x3C;post>/);
        assert.match(html, /Fallback text/);
        assert.ok(html.includes(`href="${href}"`));
        assert.doesNotMatch(html, /<script|<iframe|twitter-tweet/);

        const og = await render(`::embed{url="${href}" format="og"}`, { cachePath: cache_path });
        assert.doesNotMatch(og, /data-x-post/);
    }

    for (const href of ['https://x.com/jack', 'https://x.com/jack/status/nope', 'https://x.com.evil.test/jack/status/20']) {
        assert.doesNotMatch(await render(`::embed{url="${href}"}`, { cachePath: cache_path }), /data-x-post/);
    }

    assert.match(await render('::embed{url="https://x.com/i/web/status/20"}', { cachePath: cache_path }), /data-x-post="20"/);
}));

test('OG/Twitter/HTML fallback precedence and relative URLs preserve URL semantics', () => {
    const meta = parsePage(
        '<title>HTML &amp; title</title><meta name="description" content="HTML description"><meta name="twitter:title" content="Twitter"><meta property="og:title" content="OG"><meta property="og:image" content="../image.webp"><link rel="icon" href="/icon.svg">',
        'http://www.example.com/posts/a?x=1',
    );
    assert.equal(meta.title, 'OG');
    assert.equal(meta.description, 'HTML description');
    assert.equal(meta.image, 'http://www.example.com/image.webp');
    assert.equal(meta.favicon, 'http://www.example.com/icon.svg');
    assert.equal(embedKey('http://www.example.com/a/?x=1#section'), 'http://www.example.com/a/?x=1');
    assert.throws(() => embedKey('javascript:alert(1)'), /http/);
});

test('Discord component embed payload takes priority and retains gallery, text, emoji and link buttons', async () => temporary(async (cache_path) => {
    const meta = await fetchMetadata(
        'https://obby.wiki/',
        async () => ({
            href: 'https://obby.wiki/',
            text: `<title>OG fallback</title><script id="discord:component-embed" type="application/json">${JSON.stringify(payload)}</script>`,
        }),
    );
    assert.equal(meta.component.type, 17);

    await populateCache(['https://obby.wiki/'], { cachePath: cache_path, fetcher: async () => meta });
    const html = await render('::embed{url="https://obby.wiki/"}', { cachePath: cache_path });
    assert.match(html, /url-embed-components/);
    assert.match(html, /spotlight-.*\.avif/);
    assert.match(html, /The Obby Wiki is an independent/);
    assert.match(html, /cdn\.discordapp\.com\/emojis\/1556328301260447867\.png/);
    assert.match(html, /href="https:\/\/obby\.wiki\/Category:Obby"/);
    assert.doesNotMatch(html, /<script|url-embed-title/);

    const og = await render('::embed{url="https://obby.wiki/" format="og" title="Custom title"}', { cachePath: cache_path });
    assert.match(og, /Custom title/);
    assert.doesNotMatch(og, /url-embed-components/);
}));

test('linked Discord JSON is fetched on related hosts; failures and malformed payloads fall back to OG', async () => {
    const html = '<meta property="og:title" content="Fallback"><link rel="discord:component-embed" type="application/json" href="https://cdn.example.com/embed.json">';
    const calls = [];
    const meta = await fetchMetadata('https://example.com/', async (url) => {
        calls.push(url);
        return { href: url, text: url.endsWith('.json') ? JSON.stringify(payload) : html };
    });
    assert.equal(meta.component.type, 17);
    assert.equal(calls.length, 2);

    const failed = await fetchMetadata('https://example.com/', async (url) => {
        if (url.endsWith('.json')) throw new Error('offline');
        return { href: url, text: html };
    });
    assert.equal(failed.title, 'Fallback');
    assert.equal(failed.component, null);
    assert.equal(normalizeComponent({ component: { type: 17, components: [{ type: 99 }] } }, 'https://example.com'), null);
});

test('cache fetches only new URLs, persists failures, and refetches after deletion', async () => temporary(async (cache_path) => {
    let calls = 0;
    const fetcher = async (url) => {
        calls++;
        return { title: url };
    };

    await populateCache(['https://example.com/', 'https://example.com/#a'], { cachePath: cache_path, fetcher });
    assert.equal(calls, 1);

    await populateCache(['https://example.com/'], { cachePath: cache_path, fetcher: () => { throw new Error('must not fetch'); } });
    await populateCache(['https://example.com/', 'https://example.com/new'], { cachePath: cache_path, fetcher });
    assert.equal(calls, 2);

    await rm(cache_path);
    await populateCache(['https://example.com/'], { cachePath: cache_path, fetcher });
    assert.equal(calls, 3);

    await populateCache(['https://example.com/fail'], {
        cachePath: cache_path,
        fetcher: () => { throw new Error('offline'); },
        warn: () => {},
    });
    const html = await render('::embed{url="https://example.com/fail"}', { cachePath: cache_path });
    assert.match(html, /href="https:\/\/example\.com\/fail"/);
    assert.match(html, /example\.com/);

    await populateCache(['https://example.com/fail'], { cachePath: cache_path, fetcher: () => { throw new Error('must not retry'); } });
}));

test('remote markup and unsafe component links are never executed', async () => temporary(async (cache_path) => {
    const component = normalizeComponent({
        component: {
            type: 17,
            components: [{ type: 10, content: '<script>alert(1)</script>\n\n[bad](javascript:alert)\n\n**Safe**' }],
        },
    }, 'https://example.com/');

    await populateCache(['https://example.com/'], { cachePath: cache_path, fetcher: async () => ({ component }) });
    const html = await render('::embed{url="https://example.com/"}', { cachePath: cache_path });
    assert.match(html, /<strong>Safe<\/strong>/);
    assert.doesNotMatch(html, /<script|javascript:/);
    assert.equal(
        normalizeComponent({ component: { type: 17, components: [{ type: 2, style: 5, label: 'bad', url: 'javascript:alert(1)' }] } }, 'https://example.com/'),
        null,
    );
    await assert.rejects(publicTarget('http://127.0.0.1/'), /public address/);
    await assert.rejects(publicTarget('http://[::1]/'), /public address/);
}));

test('custom render hook and directiveName customize output cleanly', async () => temporary(async (cache_path) => {
    await populateCache(['https://example.com/'], { cachePath: cache_path, fetcher: async () => ({ title: 'Custom Host' }) });
    const html = await render('::card{url="https://example.com/"}', {
        cachePath: cache_path,
        directiveName: 'card',
        render: (href, meta) => h('div.custom-card', [h('a', { href }, meta.title)]),
    });
    assert.equal(html, '<div class="custom-card"><a href="https://example.com/">Custom Host</a></div>');
}));

test('metadata participates in Astro content digests, even for unchanged Markdown', async () => temporary(async (cache_path, directory) => {
    const seen = [];
    const loader = cachedEmbedsLoader(
        { name: 'test', load: async (context) => seen.push(context.generateDigest('unchanged')) },
        { base: directory, cachePath: cache_path },
    );
    await loader.load({ generateDigest: (value) => value });
    assert.match(seen[0], /unchanged.*"version":1/);
}));

test('GitHub cache migration fetches once and fragment variants share metadata but retain destinations', async () => temporary(async (cache_path) => {
    const href = 'https://github.com/a/b/issues/42';
    await writeFile(cache_path, JSON.stringify({ version: 1, entries: { [href]: { title: 'Old OG' } } }));
    let calls = 0;
    const fetcher = async () => {
        calls++;
        return { github: { title: 'Specific issue', avatarType: 'User', avatarUrl: null, badges: ['Open'] } };
    };

    await populateCache([`${href}#first`, `${href}#second`], { cachePath: cache_path, fetcher });
    assert.equal(calls, 1);
    await populateCache([href], { cachePath: cache_path, fetcher });
    assert.equal(calls, 1);

    const output = await render(
        `::embed{url="${href}#first"}\n\n::embed{url="${href}#second" title="Custom issue"}\n\n::embed{url="${href}" format="og"}`,
        { cachePath: cache_path },
    );
    assert.ok(output.includes(`href="${href}#first"`));
    assert.ok(output.includes(`href="${href}#second"`));
    assert.match(output, /Specific issue/);
    assert.match(output, /Custom issue/);
    assert.equal((output.match(/class="url-embed github-page-embed"/g) || []).length, 2);
}));
