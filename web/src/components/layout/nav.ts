import {
  ArrowLeftRight,
  BarChart3,
  CalendarDays,
  CreditCard,
  FileText,
  Landmark,
  ShieldCheck,
  LayoutDashboard,
  PiggyBank,
  PieChart,
  Settings,
  Target,
  TrendingUp,
  Wallet,
  type LucideIcon,
} from 'lucide-react'

export interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  description: string
}

export interface NavGroup {
  label: string
  items: NavItem[]
}

export const navGroups: NavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        label: 'Dashboard',
        to: '/',
        icon: LayoutDashboard,
        description: 'Your money at a glance',
      },
      {
        label: 'Cash Flow',
        to: '/cash-flow',
        icon: TrendingUp,
        description: 'What is coming in and going out',
      },
    ],
  },
  {
    label: 'Money',
    items: [
      {
        label: 'Transactions',
        to: '/transactions',
        icon: ArrowLeftRight,
        description: 'Every movement on your accounts',
      },
      {
        label: 'Bank statements',
        to: '/imports',
        icon: Landmark,
        description: 'Import PDF, Excel or CSV statements',
      },
      {
        label: 'Budget',
        to: '/budget',
        icon: PieChart,
        description: 'Plan the month, not just the past',
      },
      {
        label: 'Accounts',
        to: '/accounts',
        icon: Wallet,
        description: 'Balances across banks and wallets',
      },
      {
        label: 'Credit Cards',
        to: '/credit-cards',
        icon: CreditCard,
        description: 'Limits, statements and repayments',
      },
      {
        label: 'Income & payslips',
        to: '/income',
        icon: FileText,
        description: 'Upload a payslip and read your income',
      },
    ],
  },
  {
    label: 'Grow',
    items: [
      {
        label: 'Savings & Investments',
        to: '/savings',
        icon: PiggyBank,
        description: 'Emergency fund, TFSA and more',
      },
      {
        label: 'Goals',
        to: '/goals',
        icon: Target,
        description: 'What you are working towards',
      },
      {
        label: 'Credit Health',
        to: '/credit-health',
        icon: ShieldCheck,
        description: 'Track your score over time',
      },
    ],
  },
  {
    label: 'Organise',
    items: [
      {
        label: 'Calendar',
        to: '/calendar',
        icon: CalendarDays,
        description: 'Upcoming payments and income',
      },
      {
        label: 'Reports',
        to: '/reports',
        icon: BarChart3,
        description: 'Patterns over time',
      },
      {
        label: 'Settings',
        to: '/settings',
        icon: Settings,
        description: 'Preferences and tax year',
      },
    ],
  },
]
