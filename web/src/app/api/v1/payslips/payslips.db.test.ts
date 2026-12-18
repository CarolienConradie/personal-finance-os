import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";

async function addIncomeCategories() {
  const income = await prisma.category.create({ data: { name: "Income", slug: "income", type: "income" } });
  for (const [name, slug] of [["Salary", "income.salary"], ["Freelance", "income.freelance"]]) {
    await prisma.category.create({ data: { name, slug, type: "income", parentId: income.id } });
  }
}

async function applyPayslip(body: Record<string, unknown>) {
  const payslip = await prisma.payslip.create({
    data: { originalFilename: "payslip.pdf", storedPath: "payslips/payslip.pdf", createdAt: new Date() },
  });
  const { POST } = await import("@/app/api/v1/payslips/[id]/apply/route");
  const response = await POST(
    new Request(`http://localhost/api/v1/payslips/${payslip.id}/apply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ net_minor: 2_500_000, pay_date: "2026-11-25", ...body }),
    }),
    { params: Promise.resolve({ id: String(payslip.id) }) },
  );
  if (response.status !== 200) {
    throw new Error(`Apply failed with ${response.status}: ${await response.text()}`);
  }
  const updated = await prisma.payslip.findUniqueOrThrow({
    where: { id: payslip.id },
    include: { incomeSource: { include: { category: true } } },
  });
  return updated.incomeSource;
}

describe("saving a payslip as income", () => {
  it("files a salary under Salary", async () => {
    await addIncomeCategories();
    const source = await applyPayslip({ name: "Day job" });
    expect(source?.category?.slug).toBe("income.salary");
  });

  it("files other kinds of pay under their own category", async () => {
    await addIncomeCategories();
    const source = await applyPayslip({ name: "Side work", kind: "freelance" });
    expect(source?.category?.slug).toBe("income.freelance");
  });
});
