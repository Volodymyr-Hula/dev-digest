/* Onboarding Tour — /repos/:repoId/onboarding-tour. Thin Server Component; the
   page (hooks, states, sections) lives in _components/OnboardingTourView
   (spec: specs/onboarding-tour.md). */
import { OnboardingTourView } from "./_components/OnboardingTourView";

export default function OnboardingTourPage() {
  return <OnboardingTourView />;
}
