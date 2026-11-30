const BASE = import.meta.env.BASE_URL;
export const CARVED = `${BASE}images/hydra-carved.webp`;
export const STONE = `${BASE}images/hydra-stone-natural.webp`;

const MOTES = [
  { l: "58%", t: "6%", d: "0s" }, { l: "66%", t: "12%", d: "3.2s" }, { l: "14%", t: "30%", d: "1.6s" },
  { l: "90%", t: "34%", d: "5.1s" }, { l: "9%", t: "72%", d: "6.8s" }, { l: "93%", t: "66%", d: "2.4s" },
];

/** Static carved emblem. Only a light glint sweeps across it and a few motes drift nearby. */
export function HydraEmblem({ className = "" }: { className?: string }) {
  return (
    <div className={`emblem ${className}`} aria-hidden="true" data-testid="img-hydra-emblem">
      <div className="emblem-shadow" />
      <img src={CARVED} alt="" width="932" height="932" decoding="async" className="emblem-img" />
      <div className="emblem-glint" style={{ WebkitMaskImage: `url(${CARVED})`, maskImage: `url(${CARVED})` }}><span /></div>
      {MOTES.map((m, i) => <i key={i} className="mote" style={{ left: m.l, top: m.t, animationDelay: m.d }} />)}
    </div>
  );
}

export function StoneLayer({ className = "" }: { className?: string }) {
  return <div className={`stone ${className}`} style={{ backgroundImage: `url(${STONE})` }} aria-hidden="true" />;
}
