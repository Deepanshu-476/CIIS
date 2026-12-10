// Background blur for CIIS Meet.
// The person is cut out with MediaPipe Selfie Segmentation (served from /public/mediapipe, so it
// works without any outside CDN) and drawn sharp over a blurred copy of the same frame. The
// result is a new video track that is sent to the others in place of the raw camera.

const ASSET_BASE = `${(import.meta.env?.BASE_URL || "/").replace(/\/?$/, "/")}mediapipe/selfie_segmentation/`;
const FPS = 20;

let scriptPromise = null;
const loadSegmentation = () => {
    if (window.SelfieSegmentation) return Promise.resolve(window.SelfieSegmentation);
    if (!scriptPromise) {
        scriptPromise = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            script.src = `${ASSET_BASE}selfie_segmentation.js`;
            script.async = true;
            script.onload = () => (window.SelfieSegmentation ? resolve(window.SelfieSegmentation) : reject(new Error("Blur library missing")));
            script.onerror = () => {
                scriptPromise = null;
                reject(new Error("Blur library could not be loaded"));
            };
            document.head.appendChild(script);
        });
    }
    return scriptPromise;
};

export const isBlurSupported = () => (
    typeof document !== "undefined"
    && typeof HTMLCanvasElement !== "undefined"
    && typeof HTMLCanvasElement.prototype.captureStream === "function"
);

const BG_BASE = `${(import.meta.env?.BASE_URL || "/").replace(/\/?$/, "/")}meet-backgrounds/`;

// Visual effects offered in Settings (like a video meeting app's "Backgrounds and effects").
export const VISUAL_EFFECTS = [
    { id: "none", label: "No effect" },
    { id: "blur-light", label: "Slightly blur", blurPx: 6 },
    { id: "blur", label: "Blur", blurPx: 16 },
    { id: "bg-office", label: "Office", image: `${BG_BASE}office.jpg` },
    { id: "bg-sunset", label: "Sunset", image: `${BG_BASE}sunset.jpg` },
    { id: "bg-waves", label: "Waves", image: `${BG_BASE}waves.jpg` },
    { id: "bg-studio", label: "Studio", image: `${BG_BASE}studio.jpg` },
];

const loadImage = url => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Background picture could not be loaded"));
    image.src = url;
});

// Draws `image` to cover the whole canvas (like CSS object-fit: cover).
const drawCover = (ctx, image, width, height) => {
    const scale = Math.max(width / image.width, height / image.height);
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    ctx.drawImage(image, (width - drawWidth) / 2, (height - drawHeight) / 2, drawWidth, drawHeight);
};

// Returns { track, stop } where track is the processed video. The raw track is not stopped here.
// effect: an id from VISUAL_EFFECTS (default "blur").
export const createEffectTrack = async (rawTrack, effectId = "blur") => {
    const effect = VISUAL_EFFECTS.find(item => item.id === effectId) || VISUAL_EFFECTS[2];
    const background = effect.image ? await loadImage(effect.image) : null;
    return createBlurredTrack(rawTrack, { blurPx: effect.blurPx || 16, background });
};

export const createBlurredTrack = async (rawTrack, { blurPx = 14, background = null } = {}) => {
    if (!rawTrack || rawTrack.kind !== "video") throw new Error("No camera");
    if (!isBlurSupported()) throw new Error("Background blur is not supported in this browser");

    const SelfieSegmentation = await loadSegmentation();
    const settings = rawTrack.getSettings?.() || {};
    const width = settings.width || 640;
    const height = settings.height || 480;

    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.srcObject = new MediaStream([rawTrack]);
    await video.play().catch(() => {});

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");

    const segmenter = new SelfieSegmentation({ locateFile: file => `${ASSET_BASE}${file}` });
    segmenter.setOptions({ modelSelection: 1, selfieMode: false });

    let firstFrame;
    const firstFrameReady = new Promise(resolve => { firstFrame = resolve; });
    segmenter.onResults(results => {
        ctx.save();
        ctx.clearRect(0, 0, width, height);
        // Person only: draw the mask, then keep the frame where the mask is.
        ctx.drawImage(results.segmentationMask, 0, 0, width, height);
        ctx.globalCompositeOperation = "source-in";
        ctx.drawImage(results.image, 0, 0, width, height);
        // Behind the person: a picture, or the same frame blurred.
        ctx.globalCompositeOperation = "destination-over";
        if (background) {
            drawCover(ctx, background, width, height);
        } else {
            ctx.filter = `blur(${blurPx}px)`;
            ctx.drawImage(results.image, 0, 0, width, height);
        }
        ctx.restore();
        firstFrame();
    });

    let stopped = false;
    let busy = false;
    const timer = window.setInterval(async () => {
        if (stopped || busy || video.readyState < 2 || rawTrack.readyState !== "live") return;
        busy = true;
        try {
            await segmenter.send({ image: video });
        } catch (_) {
            // A dropped frame is fine; the next tick tries again.
        } finally {
            busy = false;
        }
    }, Math.round(1000 / FPS));

    // Wait for the model to produce a frame so the others never see a black picture.
    await Promise.race([firstFrameReady, new Promise((_, reject) => window.setTimeout(() => reject(new Error("Blur did not start")), 15000))])
        .catch(error => {
            stopped = true;
            window.clearInterval(timer);
            segmenter.close?.();
            throw error;
        });

    const [track] = canvas.captureStream(FPS).getVideoTracks();
    const stop = () => {
        if (stopped) return;
        stopped = true;
        window.clearInterval(timer);
        try { track.stop(); } catch (_) {}
        try { segmenter.close?.(); } catch (_) {}
        video.srcObject = null;
    };
    return { track, stop };
};
