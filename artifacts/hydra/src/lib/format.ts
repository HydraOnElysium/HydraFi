import { useEffect } from "react";

export function fmtHype(n: number | undefined | null, digits = 2) {
  if (n === undefined || n === null || Number.isNaN(n)) return "0.00";
  return n.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function fmtCompact(n: number) {
  return n.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
}

export function fmtDate(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function errorMessage(err: unknown): string {
  if (!err) return "Unknown error";
  const e = err as { data?: { error?: string }; message?: string };
  if (e.data && typeof e.data === "object" && typeof e.data.error === "string") return e.data.error;
  if (typeof e.message === "string" && e.message) return e.message;
  return "Request failed";
}

export function newRequestId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function useSeo(title: string, description: string) {
  useEffect(() => {
    const pageTitle = `${title} | HYDRA`;
    document.title = pageTitle;
    const tags = [
      ["name", "description", description],
      ["property", "og:title", pageTitle],
      ["property", "og:description", description],
      ["name", "twitter:title", pageTitle],
      ["name", "twitter:description", description],
    ] as const;
    for (const [attribute, key, content] of tags) {
      let meta = document.querySelector(`meta[${attribute}="${key}"]`);
      if (!meta) {
        meta = document.createElement("meta");
        meta.setAttribute(attribute, key);
        document.head.appendChild(meta);
      }
      meta.setAttribute("content", content);
    }
  }, [title, description]);
}
