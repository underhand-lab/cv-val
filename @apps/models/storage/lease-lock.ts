export async function holdGeneration(generation: string): Promise<() => Promise<void>> {
    if (!navigator.locks) return async () => {};
    let unlock!: () => void;
    const held = new Promise<void>(resolve => { unlock = resolve; });
    let request!: Promise<unknown>;
    await new Promise<void>((resolve, reject) => {
        request = navigator.locks.request(`cvval-model:${generation}`, { mode: 'shared' }, () => {
            resolve();
            return held;
        });
        void request.catch(reject);
    });
    return async () => { unlock(); await request; };
}

export async function ifGenerationUnused(generation: string, run: () => Promise<void>): Promise<void> {
    if (!navigator.locks) return run();
    await navigator.locks.request(`cvval-model:${generation}`, { ifAvailable: true }, async lock => {
        if (lock) await run();
    });
}
