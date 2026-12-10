import type { PixelBuffer } from "../../core/model";
import { bleed, hasTransparentTexels } from "./referenceBleed";
import { displaySize } from "./referenceSlots";

// The images of reference layers as the viewport uploads them (SPEC §7.6, SE-045, issue #14).
// Each decoded source is made once into its display source, limited to 4096 px per side by a
// one-off high-quality downscale. An upload is the display source itself, drawn with linear
// filtering, or the display source resampled on the CPU to a smaller size. One per viewport,
// shared by its renderer instances, so a renderer replacement does not make them again. A
// display source the viewport no longer shows is closed as soon as no upload is being made
// from it.
//
// Linear filtering interpolates straight alpha (NGNE `TextureSampling`), so a texture drawn
// filtered whose image has transparent texels is uploaded with their colour taken from their
// neighbours (`referenceBleed`), as a straight-alpha bitmap.

/** How a reference is resampled (SPEC §7.6): in premultiplied alpha. */
const RESAMPLE_OPTIONS: ImageBitmapOptions = {
    resizeQuality: "high",
    premultiplyAlpha: "premultiply",
    colorSpaceConversion: "none",
};

/** How a bled image is made into a bitmap: its colour under alpha 0 kept. */
const STRAIGHT_OPTIONS: ImageBitmapOptions = {
    premultiplyAlpha: "none",
    colorSpaceConversion: "none",
};

interface DisplaySource {
    /** The display source, premultiplied: what every resample reads. */
    bitmap: Promise<ImageBitmap>;
    /**
     * The display source for linear filtering when the image has transparent texels: straight
     * alpha, those texels coloured from their neighbours. Made when first asked for.
     */
    bled?: Promise<ImageBitmap>;
    /** Uploads being made from it: it is closed only once there are none. */
    pending: number;
    /** No longer kept: closed when the last pending upload has been made. */
    dropped: boolean;
}

function closeWhenMade(bitmap: Promise<ImageBitmap> | undefined): void {
    bitmap?.then(
        (made) => made.close(),
        () => {},
    );
}

/** Closes a display source once it is made, whether or not it could be. */
function close(source: DisplaySource): void {
    closeWhenMade(source.bitmap);
    closeWhenMade(source.bled);
}

/** A straight-alpha bitmap of `pixels`. */
function straightBitmap(pixels: PixelBuffer): Promise<ImageBitmap> {
    // The DOM library wants a view on an `ArrayBuffer`; pixel buffers are never shared.
    const data = pixels.data as Uint8ClampedArray<ArrayBuffer>;
    return createImageBitmap(new ImageData(data, pixels.width, pixels.height), STRAIGHT_OPTIONS);
}

/** `bitmap` read back and bled, as a straight-alpha bitmap. */
async function bledBitmap(bitmap: ImageBitmap): Promise<ImageBitmap> {
    const { width, height } = bitmap;
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", { willReadFrequently: true, colorSpace: "srgb" });
    if (!context) throw new Error("A reference could not be read back: no 2D context.");
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, width, height, { colorSpace: "srgb" });
    return straightBitmap(bleed({ width, height, data: pixels.data }));
}

/**
 * The display source of `image`, premultiplied: the image itself, or above `MAX_DISPLAY_SIDE`
 * its high-quality downscale. Chrome resizes an `ImageData` before it premultiplies it, so
 * the image is made premultiplied first and resized from that, or the black of its transparent
 * texels would darken their edges (issue #14).
 */
async function displaySource(image: PixelBuffer): Promise<ImageBitmap> {
    // The DOM library wants a view on an `ArrayBuffer`; pixel buffers are never shared.
    const data = image.data as Uint8ClampedArray<ArrayBuffer>;
    const premultiplied = await createImageBitmap(
        new ImageData(data, image.width, image.height),
        RESAMPLE_OPTIONS,
    );
    const size = displaySize(image);
    if (size.width === image.width && size.height === image.height) return premultiplied;
    try {
        return await createImageBitmap(premultiplied, {
            ...RESAMPLE_OPTIONS,
            resizeWidth: size.width,
            resizeHeight: size.height,
        });
    } finally {
        premultiplied.close();
    }
}

/** The display sources of a viewport, by decoded image. */
export class ReferenceSources {
    readonly #sources = new Map<PixelBuffer, DisplaySource>();
    /** The images of the last `retain`: only theirs are kept. */
    #kept: ReadonlySet<PixelBuffer> = new Set();

    /** Display sources kept: those of the images given to the last `retain`, made so far. */
    get size(): number {
        return this.#sources.size;
    }

    /**
     * Keeps the display sources of `images` only. The others are let go: closed at once, or
     * when the uploads being made from them are.
     */
    retain(images: ReadonlySet<PixelBuffer>): void {
        this.#kept = new Set(images);
        for (const [image, source] of [...this.#sources]) {
            if (images.has(image)) continue;
            this.#sources.delete(image);
            source.dropped = true;
            if (source.pending === 0) close(source);
        }
    }

    /**
     * The upload source of `image` at `width` × `height`: its display source resampled, or a
     * copy of it at its own size. `filtered` tells that the texture is drawn with linear
     * filtering: its transparent texels then take their neighbours' colour. The caller closes
     * it (the upload queue does).
     */
    async bitmap(
        image: PixelBuffer,
        width: number,
        height: number,
        filtered: boolean,
    ): Promise<ImageBitmap> {
        const source = this.#source(image);
        source.pending++;
        try {
            const display = await source.bitmap;
            const bleeds = filtered && hasTransparentTexels(image);
            if (width === display.width && height === display.height) {
                // A copy of the bled one keeps its colour under alpha 0 only when kept straight.
                return bleeds
                    ? await createImageBitmap(await this.#bled(image, source), STRAIGHT_OPTIONS)
                    : await createImageBitmap(display);
            }
            const resampled = await createImageBitmap(display, {
                ...RESAMPLE_OPTIONS,
                resizeWidth: width,
                resizeHeight: height,
            });
            if (!bleeds) return resampled;
            try {
                return await bledBitmap(resampled);
            } finally {
                resampled.close();
            }
        } finally {
            source.pending--;
            if (source.dropped && source.pending === 0) close(source);
        }
    }

    /** The bled display source of `image`, made once. */
    #bled(image: PixelBuffer, source: DisplaySource): Promise<ImageBitmap> {
        if (!source.bled) {
            const made = source.bitmap.then((display) =>
                // A source within the limit is its own display source: bled without a readback.
                display.width === image.width && display.height === image.height
                    ? straightBitmap(bleed(image))
                    : bledBitmap(display),
            );
            source.bled = made;
            // One that could not be made is tried again at the next upload.
            made.catch(() => {
                if (source.bled === made) source.bled = undefined;
            });
        }
        return source.bled;
    }

    #source(image: PixelBuffer): DisplaySource {
        let source = this.#sources.get(image);
        if (!source) {
            const made: DisplaySource = {
                bitmap: displaySource(image),
                pending: 0,
                // An upload for an image no longer shown makes one for itself alone.
                dropped: !this.#kept.has(image),
            };
            if (made.dropped) return made;
            // One that could not be made is tried again at the next upload.
            made.bitmap.catch(() => {
                if (this.#sources.get(image) === made) this.#sources.delete(image);
            });
            this.#sources.set(image, made);
            source = made;
        }
        return source;
    }
}
