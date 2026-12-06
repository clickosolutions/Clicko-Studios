import React from "react";
import { useGovernance } from "../context/GovernanceContext";
import { studioLibraryApi } from "../studios/library/studioLibrary";
import type { OperationLink } from "./contracts";

/** Compatibility-only reads. No native document, media or library mutation. */
export function useLibraryReferences(
  workspaceId: string,
  clientId: string | null | undefined,
  enabled: boolean,
) {
  const { canAccess } = useGovernance();
  const library = canAccess("library"),
    image = canAccess("create-image"),
    video = canAccess("create-video");
  const scopeKey = `${workspaceId}:${clientId || ""}`;
  const [result, setResult] = React.useState<{
    scope: string;
    links: OperationLink[];
    notice: string;
  }>();
  React.useEffect(() => {
    if (!enabled || !library) return;
    const controller = new AbortController(),
      scope = { workspaceId, ...(clientId ? { clientId } : {}) };
    setResult({
      scope: scopeKey,
      links: [],
      notice: "Consultando referências da Biblioteca nativa…",
    });
    const requests = [
      studioLibraryApi(scope, "library").uploads(controller.signal),
      ...(image
        ? [
            studioLibraryApi(scope, "create-image").list(
              "image",
              controller.signal,
            ),
          ]
        : []),
      ...(video
        ? [
            studioLibraryApi(scope, "create-video").list(
              "video",
              controller.signal,
            ),
          ]
        : []),
    ];
    void Promise.allSettled(requests).then((rows) => {
      if (controller.signal.aborted) return;
      const links = rows.flatMap((row, index) =>
        row.status === "fulfilled"
          ? row.value
              .slice(0, 1000)
              .map((item) => ({
                kind: "library" as const,
                id: `native:${index === 0 ? "upload" : item.kind}:${item.id}`,
                label: item.title,
              }))
          : [],
      );
      setResult({
        scope: scopeKey,
        links,
        notice: rows.some((row) => row.status === "rejected")
          ? "Parte da Biblioteca nativa está indisponível. Não foram criados arquivos ou anexos de demonstração. Os vínculos são referências, não cópias dos arquivos."
          : "Referências consultadas na API da Biblioteca. Vincular não copia nem altera o arquivo nativo.",
      });
    });
    return () => controller.abort();
  }, [scopeKey, workspaceId, clientId, enabled, library, image, video]);
  return result?.scope === scopeKey && enabled
    ? result
    : { links: [], notice: "" };
}
