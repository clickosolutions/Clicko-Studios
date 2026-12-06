import React from "react";

export async function operationRequest<T>(
  workspaceId: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await fetch("/api/operations" + path, {
    ...init,
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      "x-workspace-id": workspaceId,
      ...init.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(data.error || "O serviço operacional não está disponível.");
  return data;
}
export function useOperationData<T>(workspaceId: string, path: string) {
  const [data, setData] = React.useState<T>();
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState("");
  const generation = React.useRef(0);
  const reads = React.useRef(0);
  const busyRef = React.useRef(false);
  const refresh = React.useCallback(
    async (signal?: AbortSignal) => {
      const epoch = generation.current;
      const read = ++reads.current;
      setLoading(true);
      try {
        const result = await operationRequest<T>(workspaceId, path, { signal });
        if (generation.current === epoch && reads.current === read) {
          setData(result);
          setError("");
        }
      } catch (failure) {
        if (
          generation.current === epoch &&
          reads.current === read &&
          !signal?.aborted
        )
          setError(
            failure instanceof Error
              ? failure.message
              : "Não foi possível carregar os dados.",
          );
      } finally {
        if (
          generation.current === epoch &&
          reads.current === read &&
          !signal?.aborted
        )
          setLoading(false);
      }
    },
    [workspaceId, path],
  );
  React.useEffect(() => {
    generation.current++;
    busyRef.current = false;
    setBusy(false);
    const controller = new AbortController();
    setData(undefined);
    void refresh(controller.signal);
    return () => {
      generation.current++;
      reads.current++;
      controller.abort();
    };
  }, [refresh]);
  const mutate = React.useCallback(
    async (path: string, input: unknown, method = "POST") => {
      if (busyRef.current) return false;
      const epoch = generation.current;
      busyRef.current = true;
      setBusy(true);
      setError("");
      try {
        await operationRequest(workspaceId, path, {
          method,
          body: JSON.stringify(input),
        });
        if (generation.current === epoch) await refresh();
        return generation.current === epoch;
      } catch (failure) {
        if (generation.current === epoch)
          setError(
            failure instanceof Error
              ? failure.message
              : "Não foi possível salvar.",
          );
        return false;
      } finally {
        if (generation.current === epoch) {
          busyRef.current = false;
          setBusy(false);
        }
      }
    },
    [workspaceId, refresh],
  );
  return { data, loading, busy, error, setError, refresh, mutate };
}
