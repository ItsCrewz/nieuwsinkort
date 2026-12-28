/** Werkelijke uitgaande verzoeken van één Fetcher-aanroep, inclusief redirects. */
export type VerzoekBudget = { gebruikt: number; max: number };
export const BUDGET_OP = "subrequestbudget op";

export function neemVerzoek(b?: VerzoekBudget): void {
  if (!b) return;
  if (b.gebruikt >= b.max) throw new Error(BUDGET_OP);
  b.gebruikt++;
}
