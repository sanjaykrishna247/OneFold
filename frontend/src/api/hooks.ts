import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { useNavigate, useOutletContext } from "react-router-dom";
import { useCurrentFile } from "../lib/currentFile";
import { useUi } from "../lib/ui";
import { api, STREAM_ORIGIN } from "./client";
import type { Company } from "./types";

export function useCompanyQuery() {
  const id = useCurrentFile((s) => s.id);
  return useQuery({ queryKey: ["company", id], queryFn: () => api.getCompany(id!), enabled: id !== null, retry: false });
}

/** The open company. Only for pages inside the app shell. */
export const useCompany = () => useOutletContext<Company>();
const useId = () => useCurrentFile((s) => s.id) ?? 0;

export const useOutputs = () => { const id = useId(); return useQuery({ queryKey: ["outputs", id], queryFn: () => api.getOutputs(id) }).data ?? []; };
export const useMessages = () => { const id = useId(); return useQuery({ queryKey: ["messages", id], queryFn: () => api.getMessages(id) }); };
export const useNotes = () => { const id = useId(); return useQuery({ queryKey: ["notes", id], queryFn: () => api.notes(id) }).data; };
export const useSchemes = () => { const id = useId(); return useQuery({ queryKey: ["schemes", id], queryFn: () => api.getSchemes(id) }); };
export const usePitch = () => { const id = useId(); return useQuery({ queryKey: ["pitch", id], queryFn: () => api.getPitch(id) }); };
export const usePitchSessions = () => { const id = useId(); return useQuery({ queryKey: ["sessions", id], queryFn: () => api.pitchSessions(id) }).data ?? []; };
export const useCallSettings = () => { const id = useId(); return useQuery({ queryKey: ["callSettings", id], queryFn: () => api.callSettings(id) }).data; };
export const useEmails = () => { const id = useId(); return useQuery({ queryKey: ["emails", id], queryFn: () => api.emails(id) }).data ?? []; };
export const useCalls = () => { const id = useId(); return useQuery({ queryKey: ["calls", id], queryFn: () => api.calls(id) }).data ?? []; };
/** The call that is ringing or live. A real phone call is polled, because Bolna's progress is read every few seconds. */
export const useActiveCall = () => {
  const id = useId();
  return useQuery({ queryKey: ["activeCall", id], queryFn: () => api.activeCall(id), enabled: id > 0,
    refetchInterval: (q) => (q.state.data?.provider === "bolna" ? 3000 : false) }).data ?? null;
};
export const useSources = () => useQuery({ queryKey: ["sources"], queryFn: api.sources, staleTime: Infinity }).data ?? {};
export const useServer = () => useQuery({ queryKey: ["health"], queryFn: api.health, staleTime: 60_000 }).data;

/** Listens to the Boardroom stream and refreshes every screen when the file changes on the server. */
export function useLiveUpdates(id: number | null) {
  const client = useQueryClient();
  const open = useCurrentFile((s) => s.open);
  useEffect(() => {
    if (!id) return;
    let source: EventSource | null = null, stopped = false, opened = false, retry: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "sources" && q.queryKey[0] !== "health" });
    const connect = async () => {
      const pass = STREAM_ORIGIN ? (await api.streamPass(id).catch(() => null))?.pass : null;
      if (stopped) return;
      source = new EventSource(api.streamUrl(id, pass));
      source.onopen = () => { if (opened) refresh(); opened = true; }; // after a reconnect, catch up on what was missed
      source.addEventListener("change", refresh);
      source.addEventListener("gone", () => { source?.close(); open(null); });
      source.onerror = () => { // the browser retries by itself unless the server refused (e.g. the pass expired)
        if (source?.readyState === EventSource.CLOSED && !stopped) retry = setTimeout(connect, 5000);
      };
    };
    void connect();
    return () => { stopped = true; clearTimeout(retry); source?.close(); };
  }, [id, client, open]);
}

/** Runs an API action, refreshes the file afterwards, and shows any failure as a toast in plain words. */
export function useAction<Args extends unknown[], T>(action: (...args: Args) => Promise<T>) {
  const notify = useUi((s) => s.notify);
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (args: Args) => action(...args),
    onSuccess: () => client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "sources" }),
    onError: (error) => notify(error instanceof Error ? error.message : "That did not work. Try again."),
  });
  return { run: (...args: Args) => mutation.mutateAsync(args), busy: mutation.isPending };
}

/** What the founder should do next, worked out from the open company file. */
export function useFile() {
  const company = useCompany();
  const outputs = useOutputs();
  const navigate = useNavigate();
  const start = useAction(api.runStage);
  const active = company.stages.find((s) => s.status === "active");
  const unfinished = Boolean(active && active.played < active.total);
  return {
    company, outputs, active,
    pending: outputs.filter((o) => o.approval === "pending"),
    canStart: unfinished && !company.running,
    startLabel: active ? `${active.played > 0 ? "Continue" : "Start"} the ${active.label} stage` : "",
    startStage: async () => {
      if (!active) return;
      await start.run(company.id, active.key);
      navigate("/boardroom");
    },
  };
}
