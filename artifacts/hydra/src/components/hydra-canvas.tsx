import { useEffect, useId, useRef, useState } from "react";

type Props = {
  className?: string;
  /** seconds for the image to fade in; 0 = default */
  growSeconds?: number;
  /** retained for compatibility; the artwork is a single composed image */
  heads?: number;
  /** subtle pointer parallax */
  interactive?: boolean;
};

const SRC = `${import.meta.env.BASE_URL}images/hydra-atmosphere.webp`;

/** Mist hydra atmosphere: a single composed image, screen-blended into the evergreen background. */
export function HydraCanvas({ className = "", growSeconds = 0, interactive = false }: Props) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [artwork, setArtwork] = useState("");
  const filterId = `hydra-mist-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const source = new Image();
    source.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement("canvas");
        canvas.width = source.naturalWidth;
        canvas.height = source.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Unable to prepare Hydra artwork");
        ctx.drawImage(source, 0, 0);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const p = pixels.data;
        // Remove the source image's near-black backdrop once. Unpremultiply
        // the surviving colors so the mist keeps its original luminosity.
        for (let i = 0; i < p.length; i += 4) {
          const brightness = Math.max(p[i], p[i + 1], p[i + 2]);
          const alpha = Math.max(0, (brightness - 12) / 243);
          if (alpha === 0) {
            p[i + 3] = 0;
          } else {
            p[i] = Math.min(255, p[i] / alpha);
            p[i + 1] = Math.min(255, p[i + 1] / alpha);
            p[i + 2] = Math.min(255, p[i + 2] / alpha);
            p[i + 3] = Math.round(alpha * 255);
          }
        }
        ctx.putImageData(pixels, 0, 0);
        setArtwork(canvas.toDataURL("image/png"));
      } catch (error) {
        console.error("Hydra artwork could not be prepared", error);
        setFailed(true);
      }
    };
    source.onerror = () => {
      if (!cancelled) {
        console.error("Hydra artwork could not be loaded");
        setFailed(true);
      }
    };
    source.src = SRC;
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!interactive || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const el = wrap.current;
    if (!el) return;
    const move = (e: PointerEvent) => {
      const x = (e.clientX / window.innerWidth - 0.5) * -14;
      const y = (e.clientY / window.innerHeight - 0.5) * -10;
      el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => window.removeEventListener("pointermove", move);
  }, [interactive]);

  if (failed) return null;
  return (
    <div className={`hydra-atmo ${className}`} aria-hidden="true" data-testid="canvas-hydra">
      <svg width="0" height="0" className="absolute" focusable="false">
        <defs>
          <filter id={filterId} x="-10%" y="-10%" width="120%" height="120%" colorInterpolationFilters="sRGB">
            <feTurbulence type="fractalNoise" baseFrequency="0.008 0.012" numOctaves="2" seed="7" result="vapor">
              <animate attributeName="baseFrequency" values="0.008 0.012;0.012 0.018;0.008 0.012" dur="12s" repeatCount="indefinite" />
            </feTurbulence>
            <feDisplacementMap in="SourceGraphic" in2="vapor" scale="10" xChannelSelector="R" yChannelSelector="G" />
          </filter>
        </defs>
      </svg>
      <div ref={wrap} className="atmo-parallax">
        {artwork && <img
          src={artwork}
          alt=""
          decoding="async"
          data-loaded={loaded}
          onLoad={() => setLoaded(true)}
          onError={() => setFailed(true)}
          style={{ transitionDuration: growSeconds ? `${growSeconds}s` : undefined, filter: `url(#${filterId})` }}
        />}
      </div>
    </div>
  );
}
