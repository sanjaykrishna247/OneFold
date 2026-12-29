import { useEffect, useState } from "react";

/** Seconds since `key` last changed, while `active` is true. Resets when the speaker changes. */
export function useElapsed(active: boolean, key: unknown) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    setSeconds(0);
    if (!active) return;
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [active, key]);
  return seconds;
}
