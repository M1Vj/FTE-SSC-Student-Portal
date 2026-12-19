"use client";
import { useEffect, useState } from "react";
import { Button } from "@/components/admin/ui";

export function ProofPreview({ id, auto = false }: { id: string; auto?: boolean }) {
  const [load, setLoad] = useState(auto),
    [url, setUrl] = useState(""),
    [message, setMessage] = useState(auto ? "Loading proof…" : "");
  useEffect(() => {
    if (!load) return;
    const controller = new AbortController();
    let objectUrl = "";
    void fetch(`/api/admin/payments/proof?id=${id}`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok)
          throw new Error("Proof could not be loaded. Use the download link or retry.");
        const blob = await response.blob();
        if (controller.signal.aborted) return;
        if (!["image/png", "image/jpeg", "image/webp"].includes(blob.type)) {
          setMessage("PDF proofs use the private download link.");
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setMessage(error instanceof Error ? error.message : "Proof could not be loaded.");
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, load]);
  return (
    <div className="pay-admin-stack">
      <Button
        data-proof-toggle=""
        onClick={() => {
          setUrl("");
          setMessage(load ? "" : "Loading proof…");
          setLoad((v) => !v);
        }}
      >
        {load ? "Hide proof preview" : "Preview private proof"}
      </Button>
      <p className="pay-proof-status" aria-live="polite" aria-atomic="true">
        {load ? message : ""}
      </p>
      {load && url && (
        <>
          {/* Private object URLs must stay in this browser and bypass the image optimizer. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={url}
            alt="Submitted payment proof; compare with receiving-account activity"
            className="pay-proof-preview"
            onLoad={() => setMessage("Proof image loaded.")}
            onError={() => setMessage("Proof could not be loaded. Use the download link or retry.")}
          />
          <a
            className="admin-ui-button admin-ui-button--secondary"
            href={url}
            target="_blank"
            rel="noreferrer"
          >
            Open full-size proof
          </a>
        </>
      )}
    </div>
  );
}
