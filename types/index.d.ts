import type { Element } from 'hast';
export { default, default as remarkStaticEmbeds, remarkGithubCards } from './remark.js';
export type { EmbedIcons, RemarkGithubCardsOptions, RemarkStaticEmbedsOptions } from './remark.js';

export const DEFAULT_USER_AGENT: string;

export interface EmbedCache {
    version: 1;
    entries: Record<string, Record<string, any>>;
    githubRepositories?: Record<string, Record<string, any>>;
}

export interface RequestHeaderOptions {
    env?: Record<string, string | undefined>;
    userAgent?: string;
}

export interface FetchDocumentOptions extends RequestHeaderOptions {
    maxBytes?: number;
    timeoutMs?: number;
}

export interface FetchMetadataOptions extends RequestHeaderOptions {
    flavor?: 'gitea' | 'forgejo' | 'gitlab';
}

export interface PopulateCacheOptions extends RequestHeaderOptions {
    cachePath?: string | URL;
    path?: string | URL;
    fetcher?: (url: string, unused?: undefined, options?: { flavor?: string }) => Promise<Record<string, any>>;
    warn?: (message: string) => void;
}

export interface RefreshGithubOptions extends RequestHeaderOptions {
    cachePath?: string | URL;
    path?: string | URL;
    fetcher?: (href: string, options?: FetchDocumentOptions) => Promise<{ text: string; href?: string }>;
}

export function defaultCachePath(cwd?: string): string;
export function readCache(cachePath?: string | URL): Promise<EmbedCache>;
export function publicTarget(href: string): Promise<void>;
export function buildRequestHeaders(href: string, options?: RequestHeaderOptions): Record<string, string>;
export function fetchDocument(href: string, options?: FetchDocumentOptions): Promise<{ text: string; href: string }>;
export function fetchMetadata(
    href: string,
    fetcher?: (href: string, options?: FetchDocumentOptions) => Promise<{ text: string; href: string }>,
    options?: FetchMetadataOptions,
): Promise<Record<string, any>>;
export function populateCache(
    urls: Array<string | { url: string; flavor?: string }>,
    options?: PopulateCacheOptions,
): Promise<EmbedCache>;
export function refreshGithubRepositories(repositories: string[], options?: RefreshGithubOptions): Promise<number>;

export function webUrl(value: unknown, base?: string): string | null;
export function embedKey(value: string, flavor?: string): string;
export function parsePage(html: string, href: string): Record<string, any>;
export function normalizeEmoji(emoji: unknown): { url?: string; name: string } | null;
export function normalizeComponent(payload: unknown, base?: string): Record<string, any> | null;

export function renderEmbed(href: string, meta?: Record<string, any>, options?: { icons?: import('./remark.js').EmbedIcons }): Element;
export function renderGithubRepository(
    href: string,
    repo: string,
    details?: Record<string, any>,
    options?: { icons?: import('./remark.js').EmbedIcons },
): Element;

export function githubPage(href: string): Record<string, any> | null;
export function githubAvatar(value: unknown): string | null;
export function githubRepositoryUrl(repo: unknown): string | null;
export function githubRepositoryDetails(data: Record<string, any>): Record<string, any>;
export function githubDetails(page: Record<string, any>, data: Record<string, any>): Record<string, any>;

export function gitlabPage(href: string, flavor?: string): Record<string, any> | null;
export function gitlabAvatar(value: unknown, origin?: string): string | null;
export function gitlabDetails(page: Record<string, any>, data: Record<string, any>): Record<string, any>;

export function codebergPage(href: string): Record<string, any> | null;
export function codebergAvatar(value: unknown): string | null;
export function codebergDetails(page: Record<string, any>, data: Record<string, any>): Record<string, any>;

export function forgePage(href: string, flavor?: string): Record<string, any> | null;
export function forgeAvatar(value: unknown, origin?: string): string | null;
export function forgeDetails(page: Record<string, any>, data: Record<string, any>): Record<string, any>;
export function instancePage(href: string, flavor?: string): Record<string, any> | null;
export function embedFlavor(value?: string): 'gitea' | 'forgejo' | 'gitlab' | undefined;

export function xPost(href: string): { id: string; author?: string } | null;

export function githubMark(): Element;
export function gitlabMark(): Element;
export function codebergMark(): Element;
export function giteaMark(): Element;
export function forgejoMark(): Element;
export function externalLinkIcon(className?: string): Element;
