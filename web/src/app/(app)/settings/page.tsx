import { connection } from 'next/server'
import { CalendarCog, Database, Globe2, ShieldCheck, SlidersHorizontal, UserRound } from 'lucide-react'
import { Badge } from '@/components/legacy/ui/badge'
import { Card, CardContent, CardHeader } from '@/components/legacy/ui/card'
import { EmptyState } from '@/components/legacy/ui/empty-state'
import { SavingsGoalField } from '@/components/legacy/savings-goal-field'
import { getLegacySettings } from '@/lib/legacy-dashboard'
import { getCurrentUser } from '@/lib/auth'
import { getLegacyBudgetSuggestion } from '@/lib/legacy/budgets'
import { formatDate, formatMoney } from '@/lib/legacy/format'

export default async function SettingsPage() {
  await connection()
  await getCurrentUser()
  const [settings, suggestion] = await Promise.all([getLegacySettings(), getLegacyBudgetSuggestion()])

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div className="flex items-center gap-4">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-forest text-lg font-medium text-white">
              P
            </span>
            <div>
              <p className="font-display text-xl text-ink">Personal workspace</p>
              <p className="mt-0.5 text-sm text-ink-muted">Single-user, local-first ledger</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone={settings.demo_mode ? 'ochre' : 'emerald'}>
              {settings.demo_mode ? 'Demo data active' : 'Live data'}
            </Badge>
            <Badge tone="neutral">{settings.currency}</Badge>
          </div>
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Preferences" subtitle="How your money is framed" />
          <CardContent className="pt-1">
            <Row icon={Globe2} label="Locale" value={settings.locale} />
            <Row icon={SlidersHorizontal} label="Timezone" value={settings.timezone} />
            <Row icon={CalendarCog} label="Week starts on" value={weekdayLabel(settings.week_starts_on)} />
            <Row icon={CalendarCog} label="Payday" value={`Day ${settings.payday_day} of the month`} />
            <SavingsGoalField
              initialMinor={settings.savings_goal_minor}
              defaultMinor={suggestion.savings_goal_minor}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Tax year" subtitle={settings.tax_year?.label ?? 'Not configured'} />
          <CardContent className="pt-1">
            {settings.tax_year ? (
              <>
                <Row
                  icon={CalendarCog}
                  label="Tax year runs"
                  value={`${formatDate(settings.tax_year.starts_on, 'd MMM')} – ${formatDate(settings.tax_year.ends_on, 'd MMM yyyy')}`}
                />
                <Row
                  icon={ShieldCheck}
                  label="TFSA annual limit"
                  value={formatMoney(settings.tax_year.tfsa_annual_limit_minor)}
                />
                <Row
                  icon={ShieldCheck}
                  label="TFSA lifetime limit"
                  value={formatMoney(settings.tax_year.tfsa_lifetime_limit_minor)}
                />
                <Row icon={CalendarCog} label="Tax year starts in" value={monthLabel(settings.tax_year_start_month)} />
              </>
            ) : (
              <EmptyState title="No tax year rule" />
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Data" subtitle="Where your ledger lives" />
          <CardContent className="pt-1">
            <Row icon={Database} label="Storage" value="PostgreSQL · uploads kept in the database" />
            <Row icon={Database} label="Runtime" value="Next.js · server components" />
            <Row icon={UserRound} label="Access" value="Email and password" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader title="Notifications" subtitle="Reminder channels available to the scheduler" />
          <CardContent className="pt-2">
            <div className="flex flex-wrap gap-2">
              {Object.entries(settings.notification_preferences ?? {}).map(([key, value]) => (
                <Badge key={key} tone={value ? 'emerald' : 'neutral'}>
                  {key.replaceAll('_', ' ')} {value ? 'on' : 'off'}
                </Badge>
              ))}
              {Object.keys(settings.notification_preferences ?? {}).length === 0 ? (
                <p className="text-sm text-ink-muted">No notification preferences stored.</p>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

function Row({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Globe2
  label: string
  value: string
}) {
  return (
    <div className="flex items-center gap-3 border-b border-line/60 py-3.5 last:border-0">
      <Icon className="size-4 shrink-0 text-ink-muted/60" strokeWidth={1.7} />
      <span className="flex-1 text-sm text-ink-muted">{label}</span>
      <span className="text-right text-sm font-medium text-ink">{value}</span>
    </div>
  )
}

function weekdayLabel(day: number) {
  return ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][day - 1] ?? String(day)
}

function monthLabel(month: number) {
  return [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ][month - 1] ?? String(month)
}
