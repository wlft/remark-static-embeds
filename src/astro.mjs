import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkDirective from 'remark-directive';
import { visit } from 'unist-util-visit';
import { populateCache } from './cache.mjs';

export async function* embedDirectives(base, name = 'embed') {
    const parser = unified().use(remarkParse).use(remarkDirective);

    for (const entry of await readdir(base, { recursive: true })) {
        if (!entry.endsWith('.md') && !entry.endsWith('.mdx')) continue;
        const tree = parser.parse(await readFile(join(base, entry), 'utf8'));
        const attributes = [];
        visit(tree, 'leafDirective', (node) => {
            if (node.name === name && node.attributes) attributes.push(node.attributes);
        });
        yield* attributes;
    }
}

async function read_watch_sources(paths) {
    const files = [];

    for (const item of paths) {
        const resolved = item instanceof URL ? fileURLToPath(item) : item;
        try {
            const info = await stat(resolved);
            if (info.isDirectory()) {
                for (const entry of (await readdir(resolved, { recursive: true })).sort()) {
                    if (/\.[cm]?[jt]s$/.test(entry)) files.push(join(resolved, entry));
                }
            } else if (info.isFile()) {
                files.push(resolved);
            }
        } catch {
            /* Missing optional watch path is ignored. */
        }
    }

    return (await Promise.all(files.map((file_path) => readFile(file_path, 'utf8')))).join('\n');
}

export function cachedEmbedsLoader(loader, options = {}) {
    const config = typeof options === 'string' ? { base: options } : options;
    const {
        base,
        cachePath: cache_path,
        directiveName: directive_name = 'embed',
        userAgent: user_agent,
        env,
        fetcher,
        warn,
        watchPaths: watch_paths = [],
    } = config;

    if (!base) throw new Error('cachedEmbedsLoader requires a "base" directory to scan for Markdown files.');

    return {
        ...loader,
        name: `${loader.name}-cached-embeds`,
        async load(context) {
            const urls = [];
            for await (const { url, flavor } of embedDirectives(base, directive_name)) {
                if (url) urls.push({ url, flavor });
            }

            const cache = await populateCache(urls, {
                cachePath: cache_path,
                userAgent: user_agent,
                env,
                fetcher,
                warn,
            });
            const metadata = JSON.stringify(cache);
            const package_src = new URL('./', import.meta.url);
            const renderer = await read_watch_sources([package_src, ...watch_paths]);

            await loader.load({
                ...context,
                generateDigest: (value) => context.generateDigest(String(value) + metadata + renderer),
            });
        },
    };
}
