import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SignInPage } from "./sign-in-page.tsx";

describe("SignInPage", () => {
  it("lets a tile fill both sign-in marks", () => {
    render(
      <SignInPage
        app={{ name: "Records", icon: <svg data-app-tile="" data-testid="tile" /> }}
        tagline="Keep records."
        repositoryUrl="https://example.org/records"
      >
        <button type="button">Sign in</button>
      </SignInPage>,
    );
    const tiles = screen.getAllByTestId("tile");
    expect(tiles).toHaveLength(2);
    for (const tile of tiles) {
      expect(tile.parentElement).toHaveClass("size-9", "[&_svg]:size-full!");
      expect(tile.parentElement).not.toHaveClass("bg-primary");
    }
  });

  it("says what the app is for on narrow screens too", () => {
    render(
      <SignInPage
        app={{ name: "Helpdesk", icon: <svg /> }}
        tagline="Send requests and follow them up."
        repositoryUrl="https://github.com/meldgrove/helpdesk"
      >
        <button type="button">Sign in</button>
      </SignInPage>,
    );
    // Once on the left side (wide screens), once above the sign-in (narrow screens).
    const taglines = screen.getAllByText("Send requests and follow them up.");
    expect(taglines).toHaveLength(2);
    expect(taglines.some((element) => element.closest(".lg\\:hidden"))).toBe(true);
  });
});
