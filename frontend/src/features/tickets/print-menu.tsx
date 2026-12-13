"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function printPaths(ticketId: string) {
  return {
    claim: `/print/tickets/${ticketId}/claim`,
    invoice: `/print/tickets/${ticketId}/invoice`,
  };
}

export function PrintMenu() {
  const params = useParams();
  const id = typeof params.id === "string" ? params.id : "";
  if (!id) return null;

  const paths = printPaths(id);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Print</CardTitle>
        <CardDescription>Claim slip and money receipt open in a print layout.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        <Link
          href={paths.claim}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "secondary" })}
        >
          Claim slip
        </Link>
        <Link
          href={paths.invoice}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonVariants({ variant: "secondary" })}
        >
          Money receipt
        </Link>
      </CardContent>
    </Card>
  );
}