import { useCallback, useEffect, useRef, useState } from "react";

/** What asking "is this document already registered?" found. */
export type ExistenceState<R> =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "free" }
  | { status: "taken"; result: R }
  | { status: "failed"; message: string };

/** How long the document must stay still before it is asked about, so typing does not ask at every key. */
const WAIT_MS = 450;

/**
 * Asks, by itself, whether the document being typed already belongs to someone, so the person hears it before
 * filling the whole form, whatever the type of document. It asks once the document is valid and still, never twice
 * for the same one (the answer is remembered while the form is open), and a failure is shown and not remembered.
 *
 * `key` names what is being checked (`DNI:45871236`) and is null while there is nothing worth asking about; `find`
 * asks the server; `taken` says whether its answer means "already registered". `check` asks right now (the lookup
 * icon's click) and gives the answer, from memory when it is already known.
 */
export function useExistenceCheck<R>({
  key,
  find,
  taken,
}: {
  key: string | null;
  find: () => Promise<R>;
  taken: (result: R) => boolean;
}) {
  const [results, setResults] = useState<Record<string, ExistenceState<R>>>({});
  const latest = useRef({ find, taken });
  useEffect(() => {
    latest.current = { find, taken };
  });
  // A question already on its way is answered by that one, not asked again (the key press and the icon's click).
  const inflight = useRef(new Map<string, Promise<ExistenceState<R>>>());

  const ask = useCallback((k: string): Promise<ExistenceState<R>> => {
    const running = inflight.current.get(k);
    if (running) return running;
    setResults((old) => ({ ...old, [k]: { status: "checking" } }));
    const promise = (async (): Promise<ExistenceState<R>> => {
      let next: ExistenceState<R>;
      try {
        const result = await latest.current.find();
        next = latest.current.taken(result)
          ? { status: "taken", result }
          : { status: "free" };
      } catch (error) {
        next = {
          status: "failed",
          message:
            error instanceof Error
              ? error.message
              : "No se pudo verificar el documento.",
        };
      }
      inflight.current.delete(k);
      setResults((old) => ({ ...old, [k]: next }));
      return next;
    })();
    inflight.current.set(k, promise);
    return promise;
  }, []);

  useEffect(() => {
    if (key === null || results[key]) return;
    const timer = setTimeout(() => void ask(key), WAIT_MS);
    return () => clearTimeout(timer);
  }, [key, results, ask]);

  const check = useCallback(async (): Promise<ExistenceState<R>> => {
    if (key === null) return { status: "idle" };
    const known = results[key];
    if (known && (known.status === "free" || known.status === "taken"))
      return known;
    return ask(key);
  }, [key, results, ask]);

  const state: ExistenceState<R> =
    key !== null ? (results[key] ?? { status: "idle" }) : { status: "idle" };

  return { state, check };
}
