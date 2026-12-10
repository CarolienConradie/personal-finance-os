import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import {
  deletePrivateFile,
  readPrivateFile,
  StoredFileMissingError,
  writePrivateFile,
} from "@/lib/finance/mutations";

describe("stored uploads", () => {
  it("keeps the bytes in the database and reads them back", async () => {
    const bytes = new TextEncoder().encode("%PDF-1.4 payslip");
    const path = await writePrivateFile("payslips", "../../November payslip.pdf", bytes);

    expect(path).toMatch(/^payslips\/[0-9a-f-]{36}-November_payslip\.pdf$/);
    expect(Buffer.from(await readPrivateFile(path)).equals(Buffer.from(bytes))).toBe(true);
  });

  it("forgets a file once it is deleted", async () => {
    const path = await writePrivateFile("imports", "statement.csv", new Uint8Array([1, 2, 3]));
    await deletePrivateFile(path);

    await expect(readPrivateFile(path)).rejects.toBeInstanceOf(StoredFileMissingError);
    expect(await prisma.storedFile.count()).toBe(0);
  });

  it("refuses to re-read a payslip whose file is gone, and leaves its figures alone", async () => {
    const payslip = await prisma.payslip.create({
      data: {
        originalFilename: "old.pdf",
        storedPath: "payslips/saved-before-the-move.pdf",
        grossMinor: 5600000n,
        netMinor: 4200000n,
        parseStatus: "parsed",
      },
    });
    const { POST } = await import("@/app/api/v1/payslips/[id]/route");

    const response = await POST(
      new NextRequest(`http://localhost/api/v1/payslips/${payslip.id}`, { method: "POST" }),
      { params: Promise.resolve({ id: String(payslip.id) }) },
    );

    expect(response.status).toBe(409);
    expect(await response.text()).toMatch(/no longer stored/);
    expect(await prisma.payslip.findUniqueOrThrow({ where: { id: payslip.id } })).toMatchObject({
      netMinor: 4200000n,
      parseStatus: "parsed",
    });
  });
});
