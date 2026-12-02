import type { Element } from 'hast';
import type { Plugin } from 'unified';

export interface EmbedIcons {
    externalLink?: () => Element;
    language?: (language: string) => Element | null | undefined;
}

export interface RemarkStaticEmbedsOptions {
    cachePath?: string | URL;
    path?: string | URL;
    directiveName?: string;
    render?: (href: string, meta: Record<string, any>, defaultRender: (href?: string, meta?: Record<string, any>) => Element) => Element;
    icons?: EmbedIcons;
}

export interface RemarkGithubCardsOptions {
    cachePath?: string | URL;
    path?: string | URL;
    directiveName?: string;
    render?: (href: string, repo: string, details: Record<string, any> | undefined, defaultRender: () => Element) => Element;
    icons?: EmbedIcons;
}

export default function remarkStaticEmbeds(options?: RemarkStaticEmbedsOptions): ReturnType<Plugin>;
export function remarkGithubCards(options?: RemarkGithubCardsOptions): ReturnType<Plugin>;
