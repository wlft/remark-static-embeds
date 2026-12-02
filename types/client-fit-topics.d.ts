export interface SetupFitTopicsOptions {
    root?: Document | Element;
    selector?: string;
    astroLifecycle?: boolean;
}

export function fitTopics(topics: HTMLElement): void;
export function setupFitTopics(options?: SetupFitTopicsOptions): void;
