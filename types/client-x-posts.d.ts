export interface SetupXPostsOptions {
    root?: Document | Element;
    astroLifecycle?: boolean;
}

export function setupXPosts(options?: SetupXPostsOptions): () => void;
