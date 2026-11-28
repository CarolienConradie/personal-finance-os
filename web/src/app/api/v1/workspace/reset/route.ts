import { NextResponse } from "next/server";

export async function POST() {
  return NextResponse.json(
    { error: "Workspace reset must be run as a deployment job, not over HTTP." },
    { status: 403 },
  );
}
