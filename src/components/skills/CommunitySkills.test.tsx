import "@/i18n";
import { act, render, screen, fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommunitySkills, diversifySkills } from "./CommunitySkills";
import type { CatalogSkill } from "@/types/skills";
const mocks = vi.hoisted(() => ({ result: {} as Record<string, unknown>, hook: vi.fn() }));
vi.mock("@/hooks/useSkillCatalog", () => ({
  useSkillCatalog: (kind: string) => {
    mocks.hook(kind);
    return mocks.result;
  },
}));
const skill = (source: string, skillId: string): CatalogSkill => ({
  source,
  skillId,
  name: skillId,
  installs: 1200,
  weeklyInstalls: [100, 300, 200, 500, 400, 800, 700, 900],
});
describe("community discovery", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("spreads repository exposure without losing skills", () => {
    const skills = [skill("a/repo", "one"), skill("a/repo", "two"), skill("b/repo", "three")];
    expect(diversifySkills(skills).map((s) => s.skillId)).toEqual(["one", "three", "two"]);
  });
  it("defaults to Hot again after leaving Latest and remounting", () => {
    mocks.result = { isPending: true };
    const first = render(<CommunitySkills onOpen={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(screen.getByRole("button", { name: "Latest" })).toHaveAttribute("aria-pressed", "true");
    first.unmount();
    render(<CommunitySkills onOpen={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Hot" })).toHaveAttribute("aria-pressed", "true");
    expect(mocks.hook).toHaveBeenLastCalledWith("popular");
  });
  it("only reserves a trend chart for Hot loading cards", () => {
    mocks.result = { isPending: true };
    const { container } = render(<CommunitySkills onOpen={vi.fn()} />);
    const charts = container.querySelectorAll('.skeleton-card svg[viewBox="0 0 104 30"]');
    expect(charts).toHaveLength(9);
    expect(charts[0]?.querySelectorAll("path")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(container.querySelectorAll(".skeleton-card")).toHaveLength(9);
    expect(container.querySelectorAll(".skeleton-card svg")).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Hot" }));
    expect(container.querySelectorAll(".skeleton-card svg")).toHaveLength(9);
  });
  it("fills three rows at the current column count and updates on resize", () => {
    let resize: () => void = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          resize = callback;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    let width = 1160;
    const widthSpy = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(() => width);
    mocks.result = { isPending: true };
    try {
      const { container, unmount } = render(<CommunitySkills onOpen={vi.fn()} />);
      expect(container.querySelectorAll(".skeleton-card")).toHaveLength(12);
      act(() => {
        width = 560;
        resize();
      });
      expect(container.querySelectorAll(".skeleton-card")).toHaveLength(3);
      unmount();
      expect(disconnect).toHaveBeenCalledOnce();
    } finally {
      widthSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });
  it("matches the previous row count when switching tabs", () => {
    const skills = Array.from({ length: 12 }, (_, i) => skill("owner/repo", `skill-${i}`));
    mocks.result = { isPending: true };
    const { container } = render(<CommunitySkills onOpen={vi.fn()} />);
    expect(container.querySelectorAll(".skeleton-card")).toHaveLength(9);
    mocks.result = { data: { skills, fetchedAt: 123, stale: true }, isPending: false };
    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(screen.getByText("skill-11")).toBeTruthy();
    mocks.result = { isPending: true };
    fireEvent.click(screen.getByRole("button", { name: "Hot" }));
    expect(container.querySelectorAll(".skeleton-card")).toHaveLength(12);
    expect(container.querySelectorAll(".skeleton-card svg")).toHaveLength(12);
  });
  it("keeps the visible cards static when switching tabs", () => {
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    const skills = Array.from({ length: 24 }, (_, i) => skill("owner/repo", `skill-${i}`));
    mocks.result = { data: { skills, fetchedAt: 123, stale: false }, isPending: false };
    const { container } = render(<CommunitySkills onOpen={vi.fn()} />);
    const cards = () => [...container.querySelectorAll('ul[role="list"] li')];
    expect(cards()).toHaveLength(12);
    expect(cards().every((li) => li.classList.contains("animate-catalog-card-in"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(cards()).toHaveLength(12);
    expect(cards().every((li) => !li.classList.contains("animate-catalog-card-in"))).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Hot" }));
    expect(cards()).toHaveLength(12);
    expect(cards().every((li) => !li.classList.contains("animate-catalog-card-in"))).toBe(true);
  });
  it("opens the exact source slug, auto-extends on scroll, and switches metrics", () => {
    const observer = { callback: null as IntersectionObserverCallback | null };
    class MockIntersectionObserver {
      constructor(callback: IntersectionObserverCallback) {
        observer.callback = callback;
      }
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    }
    const loadNextBatch = () =>
      act(() =>
        observer.callback?.(
          [{ isIntersecting: true } as IntersectionObserverEntry],
          {} as IntersectionObserver,
        ),
      );
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);
    const skills = Array.from({ length: 22 }, (_, i) => skill("owner/repo", `skill-${i}`));
    mocks.result = { data: { skills, fetchedAt: 123, stale: true }, isPending: false };
    const onOpen = vi.fn();
    const { container } = render(<CommunitySkills onOpen={onOpen} />);
    const sparklines = container.querySelectorAll('svg[viewBox="0 0 104 30"]');
    expect(sparklines).toHaveLength(12);
    expect(sparklines[0]?.querySelectorAll("path")).toHaveLength(2);
    expect(sparklines[0]?.querySelector("circle")).toBeTruthy();
    expect(screen.queryByText("skill-12")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^skill-0 ·/ }));
    expect(onOpen).toHaveBeenCalledWith(skills[0]);
    loadNextBatch();
    const firstCard = screen.getByRole("button", { name: /^skill-1 ·/ }).closest("li");
    const firstBatch = screen.getByRole("button", { name: /^skill-13 ·/ }).closest("li");
    expect(firstCard).toHaveClass("animate-catalog-card-in");
    expect(firstBatch).toHaveClass("animate-catalog-card-in");
    expect(firstBatch?.style.animationDelay).toBe("25ms");
    loadNextBatch();
    const secondBatch = screen.getByRole("button", { name: /^skill-21 ·/ }).closest("li");
    expect(secondBatch).toHaveClass("animate-catalog-card-in");
    expect(secondBatch?.style.animationDelay).toBe("0ms");
    expect(firstBatch).toHaveClass("animate-catalog-card-in");
    expect(firstBatch?.style.animationDelay).toBe("25ms");
    fireEvent.click(screen.getByRole("button", { name: "Latest" }));
    expect(mocks.hook).toHaveBeenLastCalledWith("trending");
    expect(screen.getAllByText(/installs · 24h/)).toHaveLength(12);
    loadNextBatch();
    expect(screen.getByRole("button", { name: /^skill-1 ·/ }).closest("li")).not.toHaveClass(
      "animate-catalog-card-in",
    );
    expect(screen.getByRole("button", { name: /^skill-13 ·/ }).closest("li")).toHaveClass(
      "animate-catalog-card-in",
    );
  });
});
