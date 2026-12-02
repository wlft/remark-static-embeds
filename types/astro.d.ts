export interface CachedEmbedsLoaderOptions {
    base: string;
    cachePath?: string | URL;
    directiveName?: string;
    userAgent?: string;
    env?: Record<string, string | undefined>;
    fetcher?: (url: string, unused?: undefined, options?: { flavor?: string }) => Promise<Record<string, any>>;
    warn?: (message: string) => void;
    watchPaths?: Array<string | URL>;
}

export function embedDirectives(base: string, name?: string): AsyncGenerator<Record<string, string>>;
export function cachedEmbedsLoader<T extends { name: string; load: (context: any) => Promise<void> | void }>(
    loader: T,
    options: string | CachedEmbedsLoaderOptions,
): T;
