import { EvalDashboardView } from "./_components/EvalDashboardView";

/* Route: /eval (Eval Dashboard). Thin route entry — the view, its table, recent runs,
   styles, helpers and i18n are colocated under _components. */
export default function EvalPage() {
  return <EvalDashboardView />;
}
