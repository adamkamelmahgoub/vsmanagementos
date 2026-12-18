import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth";
import { loadInvoice } from "@/lib/invoices";
import { invoicePdf } from "@/lib/pdf";
import { getBasics } from "@/lib/team";

/** The invoice as a PDF, for people with Billing. Row level security decides whether it is found at all. */
export async function GET(_request: Request, { params }: RouteContext<"/billing/[id]/pdf">) {
  const viewer = await getViewer();
  if (!viewer || viewer.status !== "active" || !viewer.can("billing")) return new NextResponse("Not found", { status: 404 });
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new NextResponse("Not found", { status: 404 });
  const { today } = await getBasics();
  const found = await loadInvoice(id, today);
  if (!found) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(Buffer.from(invoicePdf(found.doc)), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${found.invoice.number}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
