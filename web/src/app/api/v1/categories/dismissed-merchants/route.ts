import { connection } from "next/server";
import {
  dataResponse,
  errorResponse,
  parseString,
  readObject,
} from "@/lib/finance/mutation-input";
import { dismissMerchant } from "@/lib/finance/merchant-rules";

export async function POST(request: Request) {
  await connection();

  try {
    const body = await readObject(request);
    const pattern = parseString(body.pattern, "pattern", {
      required: true,
      max: 200,
    }) as string;
    const dismissed = await dismissMerchant(pattern);

    return dataResponse({ pattern: dismissed.pattern }, 201);
  } catch (error) {
    return errorResponse(error);
  }
}
