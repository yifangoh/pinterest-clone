import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigationType } from "react-router";
import { fetchFeed, feedKey, fetchTopics, PAGE, type Feed } from "./api";
import type { Pin, Topic } from "./types";

export function useTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} | Washi` : "Washi: tape up what you love";
  }, [title]);
}

/* Loaded feeds stay in memory, so going back lands where you left off. */
type Entry = { pins: Pin[]; done: boolean };
const cache = new Map<string, Entry>();
const stale = new Set<string>();
const OFFLINE = "washi:last-wall";

/** Something changed what feeds should contain. They reload on the next visit, but not when going back. */
export const refreshFeeds = () => cache.forEach((_, key) => stale.add(key));

/** Take a deleted pin out of every loaded feed. */
export function dropPin(id: string) {
  cache.forEach((entry, key) => cache.set(key, { ...entry, pins: entry.pins.filter((pin) => pin.id !== id) }));
  refreshFeeds();
}

/** Forget everything, for when someone logs out. */
export const forgetFeeds = () => cache.clear();

export function useFeed(feed: Feed) {
  const key = feedKey(feed);
  const goingBack = useNavigationType() === "POP";
  const [, redraw] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const busy = useRef<string | null>(null);
  const current = useRef("");

  if (current.current !== key) {
    current.current = key;
    if (stale.has(key) && !goingBack) {
      cache.delete(key);
      stale.delete(key);
    }
  }
  const entry = cache.get(key);

  const load = useCallback(async () => {
    const existing = cache.get(key);
    if (busy.current === key || existing?.done) return;
    busy.current = key;
    setFailed(null);
    const loaded = existing?.pins ?? [];
    try {
      const batch = await fetchFeed(JSON.parse(key) as Feed, Math.ceil(loaded.length / PAGE));
      const seen = new Set(loaded.map((pin) => pin.id));
      const pins = [...loaded, ...batch.filter((pin) => !seen.has(pin.id))];
      cache.set(key, { pins, done: batch.length < PAGE });
      if (key === '{"kind":"all"}' && loaded.length === 0) {
        try {
          localStorage.setItem(OFFLINE, JSON.stringify(pins));
        } catch {
          /* Storage full or blocked: only the offline copy is lost. */
        }
      }
    } catch {
      if (key === '{"kind":"all"}' && loaded.length === 0) {
        try {
          const pins = JSON.parse(localStorage.getItem(OFFLINE) ?? "[]") as Pin[];
          if (pins.length) cache.set(key, { pins, done: false });
        } catch {
          /* No usable offline copy. */
        }
      }
      if (current.current === key) setFailed(key);
    } finally {
      if (busy.current === key) busy.current = null;
      redraw((n) => n + 1);
    }
  }, [key]);

  useEffect(() => {
    if (!cache.has(key)) load();
  }, [key, load]);

  return { pins: entry?.pins ?? [], loaded: !!entry, done: entry?.done ?? false, failed: failed === key, load };
}

let topicsPromise: Promise<Topic[]> | null = null;

export function useTopics() {
  const [topics, setTopics] = useState<Topic[]>([]);
  useEffect(() => {
    let live = true;
    topicsPromise ??= fetchTopics().catch((error) => {
      topicsPromise = null;
      throw error;
    });
    topicsPromise.then((list) => live && setTopics(list)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return topics;
}

/** Loads one thing. `undefined` while loading, `null` if it doesn't exist. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setData(undefined);
    setFailed(false);
    load().then(
      (value) => live && setData(value),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
    // The caller lists what `load` depends on.
  }, [...deps, attempt]);
  return { data, setData, failed, retry: () => setAttempt((n) => n + 1) };
}

/* ---------------------------------------------------------------- install */

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferred = event as InstallEvent;
  tell();
});
window.addEventListener("appinstalled", () => {
  deferred = null;
  tell();
});

export function useInstall() {
  const [, redraw] = useState(0);
  useEffect(() => {
    const listener = () => redraw((n) => n + 1);
    listeners.add(listener);
    return () => void listeners.delete(listener);
  }, []);
  const installed =
    matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
  const isApple = /iphone|ipad|ipod/i.test(navigator.userAgent) || (/mac/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return {
    installed,
    isApple,
    canInstall: !!deferred,
    install: async () => {
      await deferred?.prompt();
      deferred = null;
      tell();
    },
  };
}

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function ago(iso: string) {
  const seconds = (new Date(iso).getTime() - Date.now()) / 1000;
  const steps: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000],
    ["month", 2_592_000],
    ["week", 604_800],
    ["day", 86_400],
    ["hour", 3600],
    ["minute", 60],
  ];
  for (const [unit, size] of steps) if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit);
  return "just now";
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
