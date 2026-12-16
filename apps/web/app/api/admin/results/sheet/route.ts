import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";

// Published result-maker tests (rank lists every admin role may open).
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const tests = await prisma.resultTest.findMany({
    where: { status: "published" },
    orderBy: [{ testDate: "desc" }, { publishedAt: "desc" }],
    select: { id: true, name: true, testDate: true, publishedAt: true },
    take: 200,
  }).catch(() => []);
  return NextResponse.json(tests);
}
