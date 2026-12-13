"use client";

import { useParams, usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { invoiceSlipHtml } from "@/features/print/invoice-slip";
import { loadInvoiceSlipModel } from "@/features/print/load";

export default function InvoicePrintPage() {
  const params = useParams();
  const pathname = usePathname();
  const id = typeof params.id === "string" ? params.id : "";
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) {
      setError("Missing ticket id.");
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      setLoading(true);
      setError(null);
      const result = await loadInvoiceSlipModel(id, pathname);
      if (cancelled) return;
      if (!result.ok) {
        if (!result.unauthorized) {
          setError(result.message);
        }
        setHtml(null);
      } else {
        setHtml(invoiceSlipHtml(result.model));
      }
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, pathname]);

  return (
    <>
      <div className="print-toolbar">
        <Button type="button" onClick={() => window.print()} disabled={!html}>
          Print
        </Button>
      </div>
      {loading ? <p className="print-message">Loading…</p> : null}
      {error ? (
        <p className="print-message" role="alert">
          {error}
        </p>
      ) : null}
      {html ? (
        <div dangerouslySetInnerHTML={{ __html: html }} />
      ) : null}
    </>
  );
}