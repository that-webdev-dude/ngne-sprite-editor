// The stroke benchmarks' view of the viewport's textures (SE-015, SE-062), since issue #9 wrote
// frames into them in place: a copy of each texture `writeTexture` wrote to, the texture of each
// view and the textures of each bind group. Installed in the page before the benchmark's own
// script (`page.addInitScript(installTextureProbe)`), which reads it through
// `window.__strokeTextures`: `onWrite` hears of each write with the texture's whole copy, and
// `texturesOf` names the textures a bind group draws with.

export interface StrokeTextures {
    /** Called after each `writeTexture` with the texture and its copy (RGBA8 rows). */
    onWrite: ((texture: object, copy: Uint8ClampedArray, width: number) => void) | null;
    /** The textures a bind group was made with, through their views. */
    texturesOf(group: unknown): readonly object[];
}

declare global {
    interface Window {
        __strokeTextures?: StrokeTextures;
    }
}

/** Runs in the page before its scripts. Self-contained: it is serialized into the page. */
export function installTextureProbe(): void {
    const copies = new WeakMap<object, Uint8ClampedArray>();
    const views = new WeakMap<object, object>();
    const groups = new WeakMap<object, object[]>();
    const isObject = (value: unknown): value is object =>
        typeof value === "object" && value !== null;
    const probe: StrokeTextures = {
        onWrite: null,
        texturesOf: (group) => (isObject(group) ? (groups.get(group) ?? []) : []),
    };
    window.__strokeTextures = probe;

    type Method = (this: unknown, ...args: unknown[]) => unknown;
    const wrap = (owner: string, name: string, around: (original: Method) => Method): void => {
        const prototype = (globalThis as unknown as Record<string, { prototype: object }>)[owner]
            ?.prototype as Record<string, Method> | undefined;
        const original = prototype?.[name];
        if (prototype && original) prototype[name] = around(original);
    };
    const xyOf = (value: unknown, names: readonly [string, string]): [number, number] => {
        if (Array.isArray(value)) return [Number(value[0] ?? 0), Number(value[1] ?? 0)];
        const record = (isObject(value) ? value : {}) as Record<string, unknown>;
        return [Number(record[names[0]] ?? 0), Number(record[names[1]] ?? 0)];
    };

    wrap(
        "GPUQueue",
        "writeTexture",
        (original) =>
            function (this: unknown, ...args: unknown[]) {
                const [destination, data, layout, size] = args as [
                    { texture?: unknown; origin?: unknown },
                    unknown,
                    { offset?: number; bytesPerRow?: number },
                    unknown,
                ];
                const texture = destination?.texture as { width?: number; height?: number };
                if (isObject(texture) && ArrayBuffer.isView(data)) {
                    const width = Number(texture.width ?? 0);
                    const height = Number(texture.height ?? 0);
                    let copy = copies.get(texture);
                    if (!copy) {
                        copy = new Uint8ClampedArray(width * height * 4);
                        copies.set(texture, copy);
                    }
                    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
                    const [x, y] = xyOf(destination.origin, ["x", "y"]);
                    const [w, h] = xyOf(size, ["width", "height"]);
                    const offset = layout?.offset ?? 0;
                    const row = layout?.bytesPerRow ?? w * 4;
                    for (let line = 0; line < h; line++) {
                        const from = offset + line * row;
                        copy.set(bytes.subarray(from, from + w * 4), ((y + line) * width + x) * 4);
                    }
                    probe.onWrite?.(texture, copy, width);
                }
                return original.apply(this, args);
            },
    );
    wrap(
        "GPUTexture",
        "createView",
        (original) =>
            function (this: unknown, ...args: unknown[]) {
                const view = original.apply(this, args);
                if (isObject(this) && isObject(view)) views.set(view, this);
                return view;
            },
    );
    wrap(
        "GPUDevice",
        "createBindGroup",
        (original) =>
            function (this: unknown, ...args: unknown[]) {
                const group = original.apply(this, args);
                const [descriptor] = args as [{ entries?: { resource?: unknown }[] }];
                const held: object[] = [];
                for (const entry of descriptor?.entries ?? []) {
                    const texture = isObject(entry.resource)
                        ? views.get(entry.resource)
                        : undefined;
                    if (texture) held.push(texture);
                }
                if (held.length > 0 && isObject(group)) groups.set(group, held);
                return group;
            },
    );
}
