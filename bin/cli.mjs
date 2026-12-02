#!/usr/bin/env node
import { populateCache, refreshGithubRepositories } from '../src/cache.mjs';
import { embedDirectives } from '../src/astro.mjs';

function parse_args(argv) {
    const command = argv[0];
    const options = { dir: './content', cache_path: undefined, directive: undefined, user_agent: undefined };
    const positional = [];

    for (let index = 1; index < argv.length; index++) {
        const arg = argv[index];
        if (arg === '--dir' && index + 1 < argv.length) options.dir = argv[++index];
        else if (arg === '--cache' && index + 1 < argv.length) options.cache_path = argv[++index];
        else if (arg === '--directive' && index + 1 < argv.length) options.directive = argv[++index];
        else if (arg === '--user-agent' && index + 1 < argv.length) options.user_agent = argv[++index];
        else positional.push(arg);
    }

    return { command, options, positional };
}

function print_usage() {
    console.error([
        'Usage:',
        '  remark-static-embeds populate [--dir ./content] [--cache ./embeds.json] [--directive embed]',
        '  remark-static-embeds refresh-github [--dir ./content] [--cache ./embeds.json] [owner/repo ...]',
    ].join('\n'));
}

const { command, options, positional } = parse_args(process.argv.slice(2));

try {
    if (command === 'populate') {
        const urls = [];
        for await (const { url, flavor } of embedDirectives(options.dir, options.directive ?? 'embed')) {
            if (url) urls.push({ url, flavor });
        }

        const cache = await populateCache(urls, {
            cachePath: options.cache_path,
            userAgent: options.user_agent,
        });
        console.log(`Synced ${urls.length} embed directive(s); cache now holds ${Object.keys(cache.entries).length} entries.`);
    } else if (command === 'refresh-github') {
        const repositories = [...positional];
        if (!repositories.length) {
            for await (const { repo } of embedDirectives(options.dir, options.directive ?? 'github')) {
                if (repo) repositories.push(repo);
            }
        }

        const count = await refreshGithubRepositories(repositories, {
            cachePath: options.cache_path,
            userAgent: options.user_agent,
        });
        console.log(`Refreshed ${count} GitHub repository snapshot(s).`);
    } else {
        print_usage();
        process.exitCode = 1;
    }
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
