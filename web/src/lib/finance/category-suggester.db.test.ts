import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { searchWordFor, suggestCategories } from "@/lib/finance/category-suggester";

describe("category suggestions", () => {
  it("picks the longest word of a merchant key to search past transactions by", () => {
    expect(searchWordFor("tiny town roastery")).toBe("roastery");
    expect(searchWordFor("bp")).toBe("bp");
    expect(searchWordFor("x")).toBeNull();
    expect(searchWordFor("")).toBeNull();
  });

  it("reuses the category last given to the same merchant, however old", async () => {
    const account = await prisma.account.create({ data: { name: "Everyday account", type: "bank" } });
    const [coffee, other] = await Promise.all([
      prisma.category.create({ data: { name: "Coffee", slug: "lifestyle.coffee_out", type: "expense" } }),
      prisma.category.create({ data: { name: "Other", slug: "financial.other", type: "expense" } }),
    ]);
    await prisma.transaction.create({
      data: {
        accountId: account.id,
        categoryId: coffee.id,
        occurredOn: new Date("2019-04-02T00:00:00Z"),
        description: "TINY TOWN ROASTERY 0042",
        amountMinor: -4500n,
        direction: "debit",
        type: "expense",
      },
    });

    const suggested = await suggestCategories([
      { description: "TINY TOWN ROASTERY 0097", type: "expense", accountId: account.id },
      { description: "UNHEARD OF PLACE", type: "expense", accountId: account.id },
    ]);

    expect(suggested).toEqual([coffee.id, other.id]);
  });
});
