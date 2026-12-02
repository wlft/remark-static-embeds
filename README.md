# remark-static-embeds

Deterministic rich embeds for Markdown (`remark`) and Astro, with zero visitor metadata API calls. Originally built for [Wolfite.dev V5](https://wolfite.dev), now completely independent.

## Features

* Checked-in JSON lockfile (`embeds.json`)
* SSRF-safe build fetcher
* Wide embed enrichment (for forges, as of now):
  * **GitHub:** Repositories (`::github{repo="owner/repo"}` and `::embed`), releases, issues, pull requests, commits, and file/branch/subpage routes.
  * **GitLab:** `gitlab.com` (including nested subgroups) plus self-hosted instances via `flavor="gitlab"`.
  * **Codeberg/Gitea/Forgejo:** `codeberg.org` and `gitea.com` automatically, plus self-hosted instances via `flavor="gitea"` or `flavor="forgejo"`.
* Discord Component Embeds support with automatic fallbacks
- Customizable UI. An optional CSS-variable-themed stylesheet (`remark-static-embeds/styles.css`) and supports custom `render` and `icons` hooks are provided.

## Usage

### 1. Populate the lockfile

Using the CLI:

```sh
npx remark-static-embeds populate --dir ./content --cache ./content/embeds.json
npx remark-static-embeds refresh-github --dir ./content --cache ./content/embeds.json
```

Or automatically in Astro's Content Layer (`src/content.config.ts`):

```ts
import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { cachedEmbedsLoader } from 'remark-static-embeds/astro';

const posts = defineCollection({
  loader: cachedEmbedsLoader(glob({ pattern: '**/*.md', base: './content/posts' }), {
    base: './content/posts',
    cachePath: './content/embeds.json',
  }),
});
```

### 2. Enable the remark plugin(s)

```js
import remarkDirective from 'remark-directive';
import remarkStaticEmbeds, { remarkGithubCards } from 'remark-static-embeds';

// in unified / Astro markdown config:
remarkPlugins: [
  remarkDirective,
  [remarkGithubCards, { cachePath: './content/embeds.json' }],
  [remarkStaticEmbeds, { cachePath: './content/embeds.json' }],
]
```

### 3. Optional styles & client helpers

```js
import 'remark-static-embeds/styles.css';
import { setupXPosts } from 'remark-static-embeds/client/x-posts';
import { setupFitTopics } from 'remark-static-embeds/client/fit-topics';

setupXPosts();
setupFitTopics();
```

Override colors with CSS custom properties:

```css
:root {
  --embed-bg: #191921;
  --embed-surface: #23232e;
  --embed-border: #323240;
  --embed-text: #d8dee9;
  --embed-heading: #ffffff;
  --embed-muted: #9aa0b0;
  --embed-accent: #7aa2f7;
}
```

## Markdown directives

```md
::embed{url="https://example.com/"}
::embed{url="https://github.com/owner/repo/issues/42"}
::embed{url="https://gitlab.com/gitlab-org/gitlab"}
::embed{url="https://codeberg.org/forgejo/forgejo"}
::embed{url="https://git.example.org/team/project" flavor="forgejo"}
::embed{url="https://example.com/" format="og" title="Custom title" description="Custom copy"}
::github{repo="owner/repo"}
```

## Subpath exports

| Entrypoint | Purpose |
| --- | --- |
| `remark-static-embeds` | Default `remarkStaticEmbeds` plugin + core cache, parser, provider, and render helpers |
| `remark-static-embeds/remark` | `remarkStaticEmbeds` and `remarkGithubCards` plugins |
| `remark-static-embeds/astro` | `cachedEmbedsLoader` and `embedDirectives` |
| `remark-static-embeds/styles.css` | Optional themeable stylesheet |
| `remark-static-embeds/client/x-posts` | Optional lazy X/Twitter widget loader |
| `remark-static-embeds/client/fit-topics` | Optional `+N` topic chip overflow layout helper |
