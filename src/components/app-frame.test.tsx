import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { UIProvider, type Locale } from "../lib/i18n.tsx";
import { visibleCrumbs, type Crumb } from "../frame/crumbs.tsx";
import { shortcutClashes } from "../frame/keyboard.ts";
import { activeHref } from "../frame/nav.ts";
import { AppFrame, type AppFrameProps, type FrameLink, type NavGroup } from "./app-frame.tsx";
import { KeyboardShortcutsCard } from "./settings-cards.tsx";

const Link: FrameLink = ({ href, ...props }) => <a href={href} {...props} />;

const nav: NavGroup[] = [
  {
    items: [
      { label: "Overview", href: "/", shortcut: "o" },
      { label: "Requests", href: "/requests", shortcut: "r", badge: 12 },
      { label: "My requests", href: "/mine", shortcut: "m" },
    ],
  },
  {
    label: "Admin",
    items: [
      { label: "Admin", href: "/admin" },
      { label: "Forms", href: "/admin/forms" },
    ],
  },
];

function renderFrame(props: Partial<AppFrameProps> = {}, locale: Locale = "en") {
  const navigate = vi.fn();
  const onSignOut = vi.fn();
  const onThemeChange = vi.fn();
  render(
    <UIProvider locale={locale}>
      <AppFrame
        app={{ name: "Helpdesk", icon: <svg />, description: "Green Valley" }}
        nav={nav}
        pathname="/"
        link={Link}
        navigate={navigate}
        user={{ name: "Jane Doe", email: "jane@example.org", detail: "Admin" }}
        theme="system"
        onThemeChange={onThemeChange}
        settingsHref="/settings"
        onSignOut={onSignOut}
        {...props}
      >
        {props.children ?? <input aria-label="Title" />}
      </AppFrame>
    </UIProvider>,
  );
  return { navigate, onSignOut, onThemeChange };
}

const overview = () => screen.queryByRole("dialog", { name: "Keyboard shortcuts" });

beforeEach(() => {
  localStorage.clear();
  // The sidebar keeps its state in a cookie; every test starts open.
  document.cookie = "sidebar_state=; max-age=0; path=/";
});
afterEach(() => vi.restoreAllMocks());

describe("app switcher", () => {
  const other = { id: "records", name: "Records", origin: "https://records.example.org" };
  it("shows tiled artwork for the current app and peers without changing the fallback glyph", async () => {
    const user = userEvent.setup();
    const tile = <svg data-app-tile="" data-testid="artwork" />;
    renderFrame({
      app: { name: "Home", icon: tile },
      applications: [
        other,
        { id: "events", name: "Events", origin: "https://events.example.org", icon: tile },
      ],
    });
    const trigger = screen.getByRole("button", { name: /Switch apps/ });
    await user.click(trigger);
    const home = await screen.findByRole("menuitem", { name: "Home" });
    const peer = screen.getByRole("menuitem", { name: "Events" });
    for (const host of [trigger, home, peer]) {
      const slot = within(host).getByTestId("artwork").parentElement;
      expect(slot).toHaveClass("size-8", "[&_svg]:size-full!");
      expect(slot).not.toHaveClass("bg-primary");
    }
    const fallback = screen.getByRole("menuitem", { name: "Records" });
    expect(fallback.querySelector("svg")?.parentElement).toHaveClass("bg-primary", "[&_svg]:size-4");
  });

  it("keeps the home link and omits the switcher without an eligible destination", () => {
    renderFrame({
      applications: [
        { ...other, origin: "http://records.example.org" },
        { ...other, origin: "https://user:pass@records.example.org" },
        { ...other, origin: "https://records.example.org/?code=x" },
        { ...other, origin: "https://records.example.org/admin" },
        { ...other, origin: "//records.example.org" },
        { ...other, origin: "invalid" },
      ],
    });
    expect(screen.getByRole("link", { name: "Helpdesk" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("button", { name: /Switch apps/ })).not.toBeInTheDocument();
  });

  it.each([
    ["en", "Switch apps"],
    ["de", "App wechseln"],
  ] as const)("opens with the keyboard and returns focus in %s", async (locale, label) => {
    const user = userEvent.setup();
    renderFrame({ app: { name: "Helpdesk", icon: <svg />, href: "/start" }, applications: [other] }, locale);
    const trigger = screen.getByRole("button", { name: new RegExp(label) });
    expect(trigger).toHaveTextContent("Helpdesk");
    expect(screen.queryByRole("link", { name: /Helpdesk/ })).not.toBeInTheDocument();
    trigger.focus();
    await user.keyboard("{Enter}");
    const home = await screen.findByRole("menuitem", { name: "Helpdesk", current: true });
    expect(home).toHaveAttribute("href", "/start");
    expect(home).not.toHaveAttribute("target");
    await waitFor(() => expect(home).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    const item = await screen.findByRole("menuitem", { name: "Records" });
    expect(item).toHaveAttribute("href", other.origin);
    expect(item).toHaveAttribute("target", "_blank");
    expect(item).toHaveAttribute("rel", "noopener noreferrer");
    expect(item).toHaveAttribute("referrerpolicy", "no-referrer");
    await waitFor(() => expect(item).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe("activeHref", () => {
  const items = nav.flatMap((group) => group.items);
  it('marks "/" only on itself and sections also on their sub-pages', () => {
    expect(activeHref("/", items)).toBe("/");
    expect(activeHref("/requests/REQ-1/history", items)).toBe("/requests");
    expect(activeHref("/requests-old", items)).toBeUndefined();
  });
  it("prefers the longest match", () => {
    expect(activeHref("/admin/forms/1", items)).toBe("/admin/forms");
    expect(activeHref("/admin/teams", items)).toBe("/admin");
  });
  it("counts the item's extra paths, with their sub-pages", () => {
    const timeline = [
      { label: "Timeline", href: "/", match: ["/e"] },
      { label: "Stats", href: "/stats" },
    ];
    expect(activeHref("/e/LB-12/history", timeline)).toBe("/");
    expect(activeHref("/stats", timeline)).toBe("/stats");
    expect(activeHref("/elsewhere", timeline)).toBeUndefined();
  });
  it("keeps exact items to themselves", () => {
    expect(activeHref("/admin/x", [{ label: "Admin", href: "/admin", exact: true }])).toBeUndefined();
  });
});

describe("administration", () => {
  const main = nav[0]!;
  const admin = {
    admin: true,
    items: [
      { label: "Forms", href: "/forms" },
      { label: "Audit log", href: "/audit" },
    ],
  };

  it("offers only the first permitted admin page in the header and keeps all pages searchable", async () => {
    const user = userEvent.setup();
    const { navigate } = renderFrame({ nav: [main, { admin: true, items: [] }, admin] });
    expect(screen.getByRole("link", { name: "Open the administration" })).toHaveAttribute("href", "/forms");
    expect(screen.queryByRole("link", { name: "Audit log" })).toBeNull();
    await user.keyboard("/audit");
    await user.click(await screen.findByRole("option", { name: "Audit log" }));
    expect(navigate).toHaveBeenCalledWith("/audit");
  });

  it("shows a shield beside the first permitted administration link in the user menu", async () => {
    const user = userEvent.setup();
    renderFrame({ nav: [main, { admin: true, items: [] }, admin] });
    await user.click(screen.getByRole("button", { name: "Jane Doe" }));
    const item = await screen.findByRole("menuitem", { name: "Administration" });
    expect(item).toHaveAttribute("href", "/forms");
    expect(item.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("supports a localized menu link when the app manages its own administration area", async () => {
    const user = userEvent.setup();
    renderFrame({ nav: [main], adminMenuHref: "/manage", settingsHref: undefined }, "de");
    expect(screen.queryByRole("link", { name: "Verwaltung öffnen" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Jane Doe" }));
    expect(await screen.findByRole("menuitem", { name: "Verwaltung" })).toHaveAttribute("href", "/manage");
  });

  it.each([
    { reason: "without access", pathname: "/", group: { admin: true, items: [] } },
    { reason: "inside administration", pathname: "/audit/42", group: admin },
  ])("hides the user menu's Administration link $reason", async ({ pathname, group }) => {
    const user = userEvent.setup();
    renderFrame({ nav: [main, group], pathname });
    await user.click(screen.getByRole("button", { name: "Jane Doe" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).queryByRole("menuitem", { name: "Administration" })).toBeNull();
  });

  it("uses the current item for nested pages and returns home on direct entry", () => {
    renderFrame({
      nav: [main, admin],
      pathname: "/audit/42?tab=details",
      app: { name: "Records", icon: <svg />, href: "/home" },
      sidebarContent: <p>Workspaces</p>,
      headerEnd: <button>Updates</button>,
    });
    const sidebar = screen.getByRole("navigation", { name: "Administration" });
    expect(within(sidebar).getByRole("link", { name: "Audit log", current: "page" })).toBeVisible();
    expect(within(sidebar).queryByText("Overview")).toBeNull();
    expect(screen.queryByText("Workspaces")).toBeNull();
    expect(screen.getByRole("button", { name: "Updates" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Records" })).toHaveAttribute("href", "/home");
    expect(screen.getByRole("link", { name: "Back to Records" })).toHaveAttribute("href", "/home");
    expect(screen.getByRole("link", { name: "Close the administration" })).toHaveAttribute("href", "/home");
  });

  it("keeps the app's home in the switcher while showing the administration sidebar", async () => {
    const user = userEvent.setup();
    renderFrame({
      nav: [main, admin],
      pathname: "/forms",
      applications: [{ id: "records", name: "Records", origin: "https://records.example.org" }],
    });
    await user.click(screen.getByRole("button", { name: "Helpdesk Switch apps" }));
    expect(await screen.findByRole("menuitem", { name: "Helpdesk", current: true })).toHaveAttribute(
      "href",
      "/",
    );
  });

  it("shows neither control for an empty admin group and leaves unmarked groups alone", () => {
    renderFrame({ nav: [...nav, { admin: true, items: [] }], pathname: "/admin/forms" });
    expect(screen.queryByRole("link", { name: /the administration/ })).toBeNull();
    const sidebar = screen.getByRole("navigation", { name: "Main" });
    expect(within(sidebar).getByText("Overview")).toBeVisible();
    expect(within(sidebar).getByText("Forms")).toBeVisible();
  });
});

describe("visibleCrumbs", () => {
  const crumbs: Crumb[] = [{ label: "A", href: "/a" }, { label: "B", href: "/b" }, { label: "C" }];
  it("shows up to three steps as they are", () => {
    expect(visibleCrumbs(crumbs)).toEqual(crumbs);
  });
  it("keeps the first step and the last two of deeper paths", () => {
    const deep = [{ label: "Root", href: "/" }, ...crumbs];
    expect(visibleCrumbs(deep)).toEqual([deep[0], "more", deep[2], deep[3]]);
  });
});

describe("shortcutClashes", () => {
  it("finds letters that open more than one page, in any case", () => {
    const clashes = shortcutClashes([
      { label: "Teams", shortcut: "t" },
      { label: "Tags", shortcut: "T" },
      { label: "Timeline" },
    ]);
    expect([...clashes]).toEqual([["t", ["Teams", "Tags"]]]);
  });
});

describe("AppFrame", () => {
  it("shows the navigation as text, with the current page marked", () => {
    renderFrame({ pathname: "/requests/REQ-1" });
    const main = screen.getByRole("navigation", { name: "Main" });
    expect(within(main).getByRole("link", { name: "Requests" })).toHaveAttribute("aria-current", "page");
    expect(within(main).getByRole("link", { name: "Overview" })).not.toHaveAttribute("aria-current");
    expect(within(main).getByText("12")).toBeInTheDocument();
    expect(main.querySelector("svg")).toBeNull();
  });

  it("shows at most three breadcrumbs, the current page as text", () => {
    renderFrame({
      breadcrumbs: [
        { label: "Admin", href: "/admin" },
        { label: "Forms", href: "/admin/forms" },
        { label: "IT request", href: "/admin/forms/it" },
        { label: "History" },
      ],
    });
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumbs" });
    expect(within(crumbs).getByRole("link", { name: "Admin" })).toHaveAttribute("href", "/admin");
    expect(within(crumbs).queryByRole("link", { name: "Forms" })).toBeNull();
    expect(within(crumbs).getByRole("link", { name: "IT request" })).toBeInTheDocument();
    expect(within(crumbs).getByText("History")).toHaveAttribute("aria-current", "page");
  });

  it("opens a page with G then its letter", async () => {
    const user = userEvent.setup();
    const { navigate } = renderFrame();
    await user.keyboard("g");
    expect(screen.getByRole("status")).toHaveTextContent("Go to");
    await user.keyboard("r");
    expect(navigate).toHaveBeenCalledWith("/requests");
    await user.keyboard("gx");
    expect(navigate).toHaveBeenCalledTimes(1);
  });

  it("ignores letters typed in a field", async () => {
    const user = userEvent.setup();
    const { navigate } = renderFrame();
    await user.click(screen.getByRole("textbox", { name: "Title" }));
    await user.keyboard("gr/");
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens the overview with Ctrl+/, not with ? alone", async () => {
    const user = userEvent.setup();
    renderFrame();
    await user.keyboard("?");
    expect(overview()).toBeNull();
    await user.keyboard("{Control>}/{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(dialog).getByText("My requests")).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings");
  });

  it("turns single-letter shortcuts off, but keeps Ctrl+/ and Ctrl+K", async () => {
    const user = userEvent.setup();
    const { navigate } = renderFrame({ shortcuts: false });
    await user.keyboard("gr/");
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.keyboard("{Control>}/{/Control}");
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toHaveTextContent(
      "Shortcuts with single letters are off.",
    );
    await user.keyboard("{Escape}{Control>}k{/Control}");
    expect(await screen.findByRole("dialog", { name: "Search Helpdesk…" })).toBeInTheDocument();
  });

  it("follows the person's choice from the settings card", async () => {
    const user = userEvent.setup();
    const { navigate } = renderFrame({ children: <KeyboardShortcutsCard /> });
    await user.click(screen.getByRole("switch"));
    await user.keyboard("gr");
    expect(navigate).not.toHaveBeenCalled();
    expect(localStorage.getItem("meldgrove.shortcuts")).toBe("off");
  });

  it("searches the pages and the app's records", async () => {
    const user = userEvent.setup();
    const find = vi.fn(async (query: string) => [
      { href: "/requests/REQ-142", title: `Laptop (${query})`, reference: "REQ-142", kind: "Request" },
    ]);
    const { navigate } = renderFrame({ search: { find, allResultsHref: (q) => `/requests?q=${q}` } });
    await user.keyboard("/");
    const dialog = await screen.findByRole("dialog", { name: "Search Helpdesk…" });
    await user.keyboard("req");
    expect(within(dialog).getByRole("option", { name: /My requests/ })).toBeInTheDocument();
    expect(within(dialog).queryByRole("option", { name: /Overview/ })).toBeNull();
    await user.click(await within(dialog).findByRole("option", { name: /Laptop \(req\)/ }));
    expect(find).toHaveBeenCalledWith("req", expect.any(AbortSignal));
    expect(navigate).toHaveBeenCalledWith("/requests/REQ-142");
  });

  it("warns about letters that open more than one page", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    renderFrame({
      nav: [
        {
          items: [
            { label: "Teams", href: "/teams", shortcut: "t" },
            { label: "Tags", href: "/tags", shortcut: "t" },
          ],
        },
      ],
    });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('"G then T" is set for Teams, Tags'));
  });

  it("offers the shortcuts and sign-out in the user menu", async () => {
    const user = userEvent.setup();
    const { onSignOut } = renderFrame();
    await user.click(screen.getByRole("button", { name: /^Jane Doe/ }));
    await user.click(await screen.findByRole("menuitem", { name: /Keyboard shortcuts/ }));
    expect(await screen.findByRole("dialog", { name: "Keyboard shortcuts" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(overview()).toBeNull());
    await user.click(screen.getByRole("button", { name: /^Jane Doe/ }));
    await user.click(await screen.findByRole("menuitem", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalled();
  });

  it("follows a changed href with G, not the first one", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const frame = (href: string) => (
      <AppFrame
        app={{ name: "Handbook", icon: <svg /> }}
        nav={[{ items: [{ label: "Space", href, shortcut: "s" }] }]}
        pathname="/"
        link={Link}
        navigate={navigate}
        user={{ name: "Jane Doe" }}
        theme="system"
        onThemeChange={() => undefined}
        onSignOut={() => undefined}
      >
        <p>Page</p>
      </AppFrame>
    );
    const { rerender } = render(frame("/s/old"));
    rerender(frame("/s/new"));
    await user.keyboard("gs");
    expect(navigate).toHaveBeenCalledWith("/s/new");
  });

  it("tells items apart whose label and href only together look alike", async () => {
    const user = userEvent.setup();
    const navigate = vi.fn();
    const frame = (label: string, href: string) => (
      <AppFrame
        app={{ name: "Handbook", icon: <svg /> }}
        nav={[{ items: [{ label, href, shortcut: "s" }] }]}
        pathname="/"
        link={Link}
        navigate={navigate}
        user={{ name: "Jane Doe" }}
        theme="system"
        onThemeChange={() => undefined}
        onSignOut={() => undefined}
      >
        <p>Page</p>
      </AppFrame>
    );
    const { rerender } = render(frame("Space", "/docs:/archive"));
    rerender(frame("Space:/docs", "/archive"));
    await user.keyboard("gs");
    expect(navigate).toHaveBeenCalledWith("/archive");
  });

  it("never shows an answer to a search that was replaced", async () => {
    const user = userEvent.setup();
    const answers: ((results: { href: string; title: string }[]) => void)[] = [];
    // A find that ignores the signal and answers only when the test says so.
    const find = vi.fn(
      () => new Promise<{ href: string; title: string }[]>((resolve) => answers.push(resolve)),
    );
    renderFrame({ search: { find } });
    await user.keyboard("{Control>}k{/Control}");
    // "la", then "lap", then "la" again: the first answer to "la" is outdated by then.
    await user.keyboard("la");
    await waitFor(() => expect(find).toHaveBeenCalledTimes(1));
    await user.keyboard("p");
    await waitFor(() => expect(find).toHaveBeenCalledTimes(2));
    await user.keyboard("{Backspace}");
    await waitFor(() => expect(find).toHaveBeenCalledTimes(3));
    answers[0]!([{ href: "/old", title: "Outdated answer" }]);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole("option", { name: /Outdated answer/ })).toBeNull();
    answers[2]!([{ href: "/new", title: "Current answer" }]);
    expect(await screen.findByRole("option", { name: /Current answer/ })).toBeInTheDocument();
  });

  it("leaves Ctrl+B to an editor that handles it", async () => {
    const user = userEvent.setup();
    renderFrame({
      children: (
        <div
          contentEditable
          suppressContentEditableWarning
          aria-label="Editor"
          role="textbox"
          onKeyDown={(event) => {
            if (event.ctrlKey && event.key === "b") event.preventDefault();
          }}
        >
          Text
        </div>
      ),
    });
    const sidebar = () => document.querySelector("[data-slot=sidebar]");
    await user.click(screen.getByRole("textbox", { name: "Editor" }));
    await user.keyboard("{Control>}b{/Control}");
    expect(sidebar()).toHaveAttribute("data-state", "expanded");
    await user.click(screen.getByRole("button", { name: "Show or hide the sidebar" }));
    expect(sidebar()).toHaveAttribute("data-state", "collapsed");
  });

  it("lets the app decide whether the sidebar is open", async () => {
    const user = userEvent.setup();
    const onSidebarOpenChange = vi.fn();
    renderFrame({ sidebarOpen: false, onSidebarOpenChange });
    const sidebar = () => document.querySelector("[data-slot=sidebar]");
    expect(sidebar()).toHaveAttribute("data-state", "collapsed");
    await user.click(screen.getByRole("button", { name: "Show or hide the sidebar" }));
    expect(onSidebarOpenChange).toHaveBeenLastCalledWith(true);
    // The app has not opened it yet.
    expect(sidebar()).toHaveAttribute("data-state", "collapsed");
  });

  it("keeps a hidden sidebar out of the tab order", async () => {
    const user = userEvent.setup();
    renderFrame();
    const main = () => screen.getByRole("navigation", { name: "Main" }).closest("[inert]");
    expect(main()).toBeNull();
    await user.click(screen.getByRole("button", { name: "Show or hide the sidebar" }));
    expect(main()).not.toBeNull();
  });

  it("gives focus back after the search and the shortcuts close", async () => {
    const user = userEvent.setup();
    renderFrame();
    const searchButton = screen.getByRole("button", { name: /Search/ });
    await user.click(searchButton);
    await screen.findByRole("dialog", { name: "Search Helpdesk…" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(searchButton).toHaveFocus());

    const field = screen.getByRole("textbox", { name: "Title" });
    await user.click(field);
    await user.keyboard("{Control>}/{/Control}");
    await screen.findByRole("dialog", { name: "Keyboard shortcuts" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(field).toHaveFocus());

    // Nothing had focus: the page gets it.
    field.blur();
    await user.keyboard("{Control>}k{/Control}");
    await screen.findByRole("dialog", { name: "Search Helpdesk…" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
  });

  it("shows only the person's name on the account button and in the menu", async () => {
    const user = userEvent.setup();
    renderFrame();
    // The initials are decoration. Only the visible name labels the button.
    await user.click(screen.getByRole("button", { name: "Jane Doe" }));
    const menu = await screen.findByRole("menu");
    expect(within(menu).getByText("Jane Doe")).toBeVisible();
    expect(menu).not.toHaveTextContent(/jane@example\.org|Admin/);
  });

  it.each(["", "  ", "jane@example.org"])(
    "keeps a name fallback of %j out of the account menu",
    async (name) => {
      const user = userEvent.setup();
      renderFrame({ user: { name, email: "jane@example.org" } }, "de");
      await user.click(screen.getByRole("button", { name: "Konto" }));
      expect(within(await screen.findByRole("menu")).getByText("Konto")).toBeVisible();
    },
  );

  it("marks only the last breadcrumb as the current page", () => {
    renderFrame({ breadcrumbs: [{ label: "Administration" }, { label: "Status" }] });
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumbs" });
    expect(within(crumbs).getByText("Administration")).not.toHaveAttribute("aria-current");
    expect(within(crumbs).getByText("Status")).toHaveAttribute("aria-current", "page");
  });

  it("tells pages with the same label apart in the search", async () => {
    const user = userEvent.setup();
    renderFrame({
      nav: [
        { label: "Find", items: [{ label: "People", href: "/people" }] },
        { label: "Administration", items: [{ label: "People", href: "/admin/people" }] },
      ],
    });
    await user.keyboard("{Control>}k{/Control}");
    await user.keyboard("peo");
    const dialog = await screen.findByRole("dialog", { name: "Search Helpdesk…" });
    expect(within(dialog).getByRole("option", { name: /People\s*Find/ })).toBeInTheDocument();
    expect(within(dialog).getByRole("option", { name: /People\s*Administration/ })).toBeInTheDocument();
  });

  it("does not say nothing was found while it offers the shortcuts", async () => {
    const user = userEvent.setup();
    renderFrame();
    await user.keyboard("/");
    const dialog = await screen.findByRole("dialog", { name: "Search Helpdesk…" });
    await user.keyboard("keyb");
    expect(within(dialog).getByRole("option", { name: /Keyboard shortcuts/ })).toBeInTheDocument();
    expect(within(dialog).queryByText("Nothing found.")).toBeNull();
    await user.keyboard("x");
    expect(within(dialog).getByText("Nothing found.")).toBeInTheDocument();
  });

  it("takes whole characters as initials", () => {
    renderFrame({ user: { name: "😀 Jane Doe" } });
    expect(document.querySelector("[data-slot=avatar-fallback]")).toHaveTextContent(/^😀D$/u);
  });

  it("speaks German in its dialogs too", async () => {
    const user = userEvent.setup();
    renderFrame({}, "de");
    await user.keyboard("{Control>}/{/Control}");
    const dialog = await screen.findByRole("dialog", { name: "Tastenkürzel" });
    expect(within(dialog).getByRole("button", { name: "Schließen" })).toBeInTheDocument();
  });

  it("speaks German", () => {
    renderFrame({}, "de");
    expect(screen.getByText("Zum Inhalt springen")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Suchen/ })).toHaveTextContent("Strg K");
  });
});
