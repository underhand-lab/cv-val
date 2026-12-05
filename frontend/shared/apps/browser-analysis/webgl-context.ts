type Context = { isContextLost(): boolean };

export function observeWebGLContexts(onLoss?: () => void) {
    if (typeof OffscreenCanvas === 'undefined') return () => false;
    const prototype = OffscreenCanvas.prototype as unknown as {
        getContext: (this: OffscreenCanvas, ...args: unknown[]) => unknown;
    };
    const original = prototype.getContext;
    const contexts = new Set<Context>();
    prototype.getContext = function (this: OffscreenCanvas, ...args: unknown[]) {
        const context = original.apply(this, args);
        if ((args[0] === 'webgl' || args[0] === 'webgl2' || args[0] === 'experimental-webgl') &&
            context && typeof (context as Context).isContextLost === 'function') {
            contexts.add(context as Context);
            this.addEventListener('webglcontextlost', () => onLoss?.());
        }
        return context;
    };
    return () => [...contexts].some(context => context.isContextLost());
}
