export interface BudgetGroupMeta {
  id: string
  label: string
  description: string
}

export const BUDGET_GROUPS: BudgetGroupMeta[] = [
  {
    id: 'essentials',
    label: 'Essentials',
    description: 'Housing and living roots: home costs, groceries, transport, fuel, medical, insurance and personal care.',
  },
  {
    id: 'lifestyle',
    label: 'Lifestyle',
    description: 'Discretionary roots: gym, classes, restaurants, entertainment, shopping, beauty and travel.',
  },
  {
    id: 'financial',
    label: 'Fees & financial',
    description: 'Fees and internal transfers. Savings, investments, retirement and card payments are excluded from spend.',
  },
  {
    id: 'other',
    label: 'Other',
    description: 'Categories that do not belong to a main envelope.',
  },
]

const ENVELOPE_EXPLANATIONS: Record<string, string> = {
  housing: 'Home costs: bond or rent, levies, rates, electricity, water, internet and phone.',
  living: 'Day-to-day essentials: groceries, transport, fuel, medical, insurance and personal care.',
  lifestyle: 'Lifestyle choices: gym, classes, restaurants, entertainment, shopping, beauty and travel.',
  financial: 'Fees and internal money moves. Transfers to savings, investments or cards are not counted as spend.',
}

export function budgetEnvelopeExplanation(slug: string): string {
  if (ENVELOPE_EXPLANATIONS[slug]) {
    return ENVELOPE_EXPLANATIONS[slug]
  }

  const root = slug.split('.')[0]

  return ENVELOPE_EXPLANATIONS[root] ?? BUDGET_GROUPS.find((group) => group.id === budgetGroupForSlug(slug))?.description ?? ''
}

export function budgetGroupForSlug(slug: string): string {
  if (slug === 'housing' || slug.startsWith('housing.') || slug === 'living' || slug.startsWith('living.')) {
    return 'essentials'
  }
  if (slug === 'lifestyle' || slug.startsWith('lifestyle.')) {
    return 'lifestyle'
  }
  if (slug === 'financial' || slug.startsWith('financial.')) {
    return 'financial'
  }

  return 'other'
}

export function budgetGroupLabel(groupId: string): string {
  return BUDGET_GROUPS.find((group) => group.id === groupId)?.label ?? 'Other'
}
