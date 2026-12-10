import { connection, NextResponse, type NextRequest } from "next/server";
import { dateKey, fromDateKey } from "@/lib/dates";
import { buildForecast, resolveForecastRange } from "@/lib/finance/cashflow";
import { prisma } from "@/lib/db";
import type { ForecastEvent, Reminder } from "@/lib/finance/api";
import { asRecord } from "@/lib/finance/serialize";
import { toIsoString } from "@/lib/finance/serializers";

type ReminderRow = Awaited<ReturnType<typeof loadReminders>>[number];

function money(minor: bigint | number | null | undefined): string {
  const value = Number(minor ?? 0) / 100;
  const sign = value < 0 ? "-" : "";
  const [whole, cents] = Math.abs(value).toFixed(2).split(".");

  return `${sign}R${Number(whole).toLocaleString("en-ZA")}.${cents}`;
}

function prettyDate(key: string): string {
  return new Intl.DateTimeFormat("en-ZA", {
    timeZone: "Africa/Johannesburg",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(fromDateKey(key));
}

function relativeDay(days: number): string {
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

async function loadReminders(status: string | null) {
  return prisma.reminder.findMany({
    where: status ? { status } : { status: { in: ["pending", "sent"] } },
    orderBy: { dueAt: "asc" },
    take: 100,
  });
}

function daysUntil(key: string): number {
  return Math.round(
    (fromDateKey(key).getTime() - fromDateKey(dateKey(new Date())).getTime()) / 86400000,
  );
}

function forecastReminder(event: ForecastEvent, index: number): Reminder {
  const relative = relativeDay(daysUntil(event.date));
  const inferred = event.status === "inferred" || event.kind === "detected";
  const label = event.kind === "income"
    ? "Income"
    : event.kind === "credit_card"
      ? "Credit card payment"
      : inferred
        ? "Inferred payment"
        : "Payment";
  const title = event.title
    .replace(/ \(inferred\)$/i, "")
    .replace(/ expected$/i, "");
  const destination = event.to_account_name ? ` to ${event.to_account_name}` : "";
  const category = event.category ? `· ${event.category}` : "";
  const account = event.account_name ? ` from ${event.account_name}` : "";

  return {
    id: `forecast-${event.reference_id}-${event.date}-${index}`,
    title: `${label} ${relative}: ${title}`,
    body: `${money(Math.abs(event.amount_minor))}${account}${destination} on ${prettyDate(event.date)}.${category ? ` ${category}.` : ""}`,
    due_at: new Date(`${event.date}T12:00:00.000Z`).toISOString(),
    channel: "in_app",
    status: "pending",
    read_at: null,
    remindable_type: `forecast:${event.kind}`,
    remindable_id: typeof event.reference_id === "number" ? event.reference_id : null,
  };
}

function coveredByPersistedReminder(reminder: Reminder, event: ForecastEvent): boolean {
  if (reminder.remindable_id === null || dateKey(new Date(reminder.due_at)) !== event.date) {
    return false;
  }

  return String(reminder.remindable_id) === String(event.reference_id);
}

async function hydrateReminder(reminder: ReminderRow): Promise<Reminder> {
  const base: Reminder = {
    id: reminder.id,
    title: reminder.title,
    body: reminder.body,
    due_at: toIsoString(reminder.dueAt) ?? "",
    channel: reminder.channel,
    status: reminder.status,
    read_at: toIsoString(reminder.readAt),
    remindable_type: reminder.remindableType,
    remindable_id: reminder.remindableId,
  };

  const metadata = asRecord(reminder.metadata);
  const type = typeof metadata.type === "string" ? metadata.type : null;
  const today = dateKey(new Date());
  const dueDate = typeof metadata.due_date === "string"
    ? metadata.due_date
    : typeof metadata.expected_date === "string"
      ? metadata.expected_date
      : dateKey(reminder.dueAt);
  const days = Math.round(
    (fromDateKey(dueDate).getTime() - fromDateKey(today).getTime()) / 86400000,
  );
  const relative = relativeDay(days);

  if (type === "credit_card_payment") {
    const accountId = Number(metadata.account_id ?? reminder.remindableId);
    const account = await prisma.account.findUnique({
      where: { id: accountId },
      include: { creditCardDetails: true },
    });

    if (account) {
      const aggregate = await prisma.transaction.aggregate({
        where: { accountId, deletedAt: null, status: "posted" },
        _sum: { amountMinor: true },
      });
      const balance = account.openingBalanceMinor + (aggregate._sum.amountMinor ?? 0n);
      const outstanding = balance < 0n ? -balance : 0n;
      const strategy = typeof metadata.payment_strategy === "string"
        ? metadata.payment_strategy
        : "full_balance";
      const payment = strategy === "minimum"
        ? account.creditCardDetails[0]?.minimumPaymentMinor ?? outstanding
        : outstanding;
      const label = strategy === "minimum" ? "minimum payment" : "full balance";

      return {
        ...base,
        title: `Credit card payment ${relative}: ${account.name}`,
        body: `${money(payment)} ${label} is due on ${prettyDate(dueDate)}.`,
      };
    }
  }

  if (type === "expected_income") {
    const occurrenceId = typeof reminder.remindableId === "number" ? reminder.remindableId : null;
    const occurrence = occurrenceId === null
      ? null
      : await prisma.incomeOccurrence.findUnique({
          where: { id: occurrenceId },
          include: { incomeSource: { include: { account: true } } },
        });
    const source = occurrence?.incomeSource ?? (
      typeof metadata.income_source_id === "number"
        ? await prisma.incomeSource.findUnique({ where: { id: metadata.income_source_id } })
        : null
    );
    const metadataAmount = typeof metadata.amount_minor === "number"
      || typeof metadata.amount_minor === "bigint"
      ? metadata.amount_minor
      : null;
    const amount = occurrence?.expectedAmountMinor ?? metadataAmount;
    const expectedDate = occurrence ? dateKey(occurrence.expectedDate) : dueDate;
    const accountName = occurrence?.incomeSource.account?.name ?? "your account";

    return {
      ...base,
      title: `Income ${relative}: ${source?.name ?? "Salary"}`,
      body: `${money(amount)} is expected into ${accountName} on ${prettyDate(expectedDate)}. Based on your applied payslip.`,
    };
  }

  if (type === "recurring_payment") {
    const paymentId = Number(metadata.recurring_payment_id ?? reminder.remindableId);
    const payment = await prisma.recurringPayment.findUnique({
      where: { id: paymentId },
      include: { account: true, transferToAccount: true },
    });

    if (payment) {
      const paymentMetadata = asRecord(payment.metadata);
      const isTransfer = payment.transferToAccountId !== null;
      const beneficiaryValue = paymentMetadata.beneficiary_name ?? paymentMetadata.beneficiary;
      const beneficiary = typeof beneficiaryValue === "string" && beneficiaryValue.trim() !== ""
        ? ` Pay ${beneficiaryValue}.`
        : "";

      return {
        ...base,
        title: `${isTransfer ? "Transfer" : "Payment"} ${relative}: ${payment.name}`,
        body: `${money(payment.amountMinor)} is due from ${payment.account?.name ?? "your account"} on ${prettyDate(dueDate)}.${beneficiary}`,
      };
    }
  }

  return base;
}

export async function GET(request: NextRequest) {
  await connection();

  const status = request.nextUrl.searchParams.get("status");

  const reminders = await loadReminders(status);
  const persisted = await Promise.all(reminders.map(hydrateReminder));
  let forecastEvents: ForecastEvent[] = [];

  if (status === null || status === "pending") {
    const { from, to } = await resolveForecastRange(request.nextUrl.searchParams);
    forecastEvents = (await buildForecast(from, to)).events;
  }

  const generated = forecastEvents
    .filter((event) => !persisted.some((reminder) => coveredByPersistedReminder(reminder, event)))
    .map(forecastReminder);
  const data = [...persisted, ...generated].sort(
    (left, right) => Date.parse(left.due_at) - Date.parse(right.due_at)
      || left.title.localeCompare(right.title),
  );

  return NextResponse.json({
    data,
    meta: { pending_count: data.filter((reminder) => reminder.status === "pending").length },
  });
}
