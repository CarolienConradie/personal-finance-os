import { connection } from "next/server";
import {
  dataResponse,
  decodePathSegment,
  errorResponse,
} from "@/lib/finance/mutation-input";
import { restoreMerchant } from "@/lib/finance/merchant-rules";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ pattern: string }> },
) {
  await connection();

  try {
    const { pattern } = await params;
    const decoded = decodePathSegment(pattern);

    await restoreMerchant(decoded);

    return dataResponse({ pattern: decoded });
  } catch (error) {
    return errorResponse(error);
  }
}
