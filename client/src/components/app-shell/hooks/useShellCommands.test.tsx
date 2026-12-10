import React from "react";
import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { IntlWrapper } from "@/test/intl";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1" }) }));
vi.mock("@/lib/theme", () => ({ useTheme: () => ({ theme: "dark", toggle: vi.fn() }) }));

import { useShellCommands } from "./useShellCommands";

describe("useShellCommands", () => {
  it("offers 'Go to Onboarding Tour' that opens the active repo's tour (AC-093)", () => {
    const { result } = renderHook(() => useShellCommands(), {
      wrapper: ({ children }: { children: React.ReactNode }) => <IntlWrapper>{children}</IntlWrapper>,
    });

    const cmd = result.current.find((c) => c.id === "onboarding-tour");
    expect(cmd?.label).toBe("Go to Onboarding Tour");
    cmd!.run();
    expect(push).toHaveBeenCalledWith("/repos/r1/onboarding-tour");
  });
});
