"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ComponentType,
  type MouseEvent,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Grid2X2,
  Keyboard,
  LogOut,
  PanelLeft,
  Settings,
  ShieldCheck,
  SunMoon,
  X,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "./avatar.tsx";
import { Button } from "./button.tsx";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "./dropdown-menu.tsx";
import { Separator } from "./separator.tsx";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  useSidebar,
} from "./sidebar.tsx";
import { useT } from "../lib/i18n.tsx";
import { THEME_PREFERENCES, type ThemePreference } from "../lib/theme.ts";
import { FrameCrumbs, type Crumb } from "../frame/crumbs.tsx";
import { shortcutClashes } from "../frame/keyboard.ts";
import { activeHref } from "../frame/nav.ts";
import { frameMessages } from "../frame/messages.ts";
import { SearchButton, SearchDialog, useSearchKeys, type AppSearchOptions } from "../frame/search.tsx";
import {
  GoHint,
  ShortcutsDialog,
  useGoShortcuts,
  useShortcutsPreference,
  type GoTarget,
} from "../frame/shortcuts.tsx";

export type { Crumb } from "../frame/crumbs.tsx";
export type { AppSearchOptions, SearchResult } from "../frame/search.tsx";
export { useShortcutsPreference } from "../frame/shortcuts.tsx";

/**
 * The app's link: Next.js's `Link` as it is, or a small adapter for another
 * router. It must pass every other prop (class, `aria-current`, `ref`, …)
 * on to its `<a>`.
 */
export type FrameLinkProps = Omit<ComponentProps<"a">, "href"> & { href: string };
export type FrameLink = ComponentType<FrameLinkProps>;

export type NavItem = {
  label: string;
  href: string;
  /** A count or marker at the right, e.g. open tasks. */
  badge?: ReactNode;
  /**
   * "G then this letter" opens the page. Only for main pages people open
   * often, with a letter they can guess, each letter once; none for admin
   * pages. "o" is the start page in every app.
   */
  shortcut?: string;
  /** Active only on the page itself, not on its sub-pages. "/" is always exact. */
  exact?: boolean;
  /** More paths whose pages belong to this item, with their sub-pages: ["/e"] for entries of a timeline at "/". */
  match?: string[];
};

export type NavGroup = {
  label?: string;
  items: NavItem[];
  /** Show this group in the separate administration sidebar. Pass only pages the person can open. */
  admin?: boolean;
};

export type ApplicationLink = { id: string; name: string; origin: string; icon?: ReactNode };

/** The server checks admission. The frame accepts only plain HTTPS origins. */
function isApplicationLink(link: ApplicationLink) {
  if (
    typeof link?.id !== "string" ||
    !link.id.trim() ||
    typeof link.name !== "string" ||
    !link.name.trim() ||
    typeof link.origin !== "string" ||
    !URL.canParse(link.origin)
  )
    return false;
  const url = new URL(link.origin);
  return url.protocol === "https:" && (link.origin === url.origin || link.origin === url.origin + "/");
}

function AppIcon({ icon }: { icon: ReactNode }) {
  return (
    <span
      aria-hidden
      className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg [&_svg]:size-4 [&_svg]:text-current!"
    >
      {icon}
    </span>
  );
}

function AppSwitcher({
  app,
  applications,
  inAdmin,
  link: Link,
  onNavigate,
}: Pick<AppFrameProps, "app" | "applications" | "link"> & { inAdmin: boolean; onNavigate: () => void }) {
  const t = useT(frameMessages);
  const links = applications?.filter(isApplicationLink);
  const home = app.href ?? "/";
  // The sidebar names the current area. The switcher always lists the app itself.
  const description = inAdmin ? app.name : app.description;
  const identity = (
    <>
      <AppIcon icon={inAdmin ? <ShieldCheck /> : app.icon} />
      <span className="grid min-w-0 text-left leading-tight">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate font-semibold">{inAdmin ? t("administration") : app.name}</span>
          {links?.length ? (
            <ChevronDown aria-hidden className="text-muted-foreground size-3.5 shrink-0" />
          ) : null}
        </span>
        {description ? <span className="text-muted-foreground truncate text-xs">{description}</span> : null}
      </span>
    </>
  );
  if (!links?.length) {
    return (
      <SidebarMenuButton size="lg" asChild>
        <Link href={home} onClick={onNavigate}>
          {identity}
        </Link>
      </SidebarMenuButton>
    );
  }
  const row = "cursor-pointer gap-2.5 rounded-lg px-2 py-1.5 font-medium";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          type="button"
          size="lg"
          className="data-[state=open]:bg-sidebar-accent"
          title={t("switchApps")}
        >
          {identity}
          <span className="sr-only">{t("switchApps")}</span>
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="w-(--radix-dropdown-menu-trigger-width) max-w-[calc(100vw-2rem)] rounded-xl p-1.5"
      >
        <DropdownMenuItem asChild className={row}>
          <Link href={home} aria-current="true" onClick={onNavigate}>
            <AppIcon icon={app.icon} />
            <span className="min-w-0 flex-1 wrap-anywhere">{app.name}</span>
            <Check aria-hidden className="text-foreground size-4" />
          </Link>
        </DropdownMenuItem>
        {links.map(({ id, name, origin, icon }) => (
          <DropdownMenuItem asChild className={row} key={id}>
            <a
              href={origin}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              aria-description={t("opensInNewTab")}
            >
              <AppIcon icon={icon ?? <Grid2X2 />} />
              <span className="min-w-0 flex-1 wrap-anywhere">{name}</span>
            </a>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export type AppFrameProps = {
  /** The sidebar's home link, or the first item in the app switcher. */
  app: { name: string; icon: ReactNode; description?: string; href?: string };
  /** Other apps currently accessible to the signed-in person. Omit for a standalone installation. */
  applications?: readonly ApplicationLink[];
  nav: NavGroup[];
  /** More sidebar content after the groups, e.g. a list of spaces. */
  sidebarContent?: ReactNode;
  /** The current path. Include the query and hash to keep them on return from administration. */
  pathname: string;
  link: FrameLink;
  /** For shortcuts and search results: go to a path of the app. */
  navigate: (href: string) => void;
  user: { name: string; email?: string | null; detail?: string; image?: string | null };
  /** "Appearance" in the user menu; `useThemePreference` from `@meldgrove/ui/theme` keeps one in the browser. */
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  /**
   * The person's settings page: "Settings" in the user menu and in the
   * shortcuts overview. Things about the person's account, such as a link to
   * the sign-in provider's account page, go on that page, not in the header.
   */
  settingsHref?: string;
  onSignOut: () => void;
  /** Where the page sits in the app, from the sidebar section to the page; at most three show. */
  breadcrumbs?: Crumb[];
  /** At the right of the header, e.g. the update button. */
  headerEnd?: ReactNode;
  search?: AppSearchOptions;
  /** Single-letter shortcuts ("G then a letter", "/"). Default: the person's choice in this browser. */
  shortcuts?: boolean;
  /** Next.js: the cookie `sidebar_state`, read on the server. Default: that cookie, read in the browser. */
  defaultSidebarOpen?: boolean;
  /**
   * For an app that decides itself whether the sidebar is open on wide screens
   * (e.g. folded on article pages). ⌘B or Ctrl+B and the toggle then call
   * `onSidebarOpenChange`. Default: the frame decides, from the cookie.
   */
  sidebarOpen?: boolean;
  onSidebarOpenChange?: (open: boolean) => void;
  children: ReactNode;
};

const SIDEBAR_COOKIE = "sidebar_state";

function sidebarCookie(): boolean {
  if (typeof document === "undefined") return true;
  return !document.cookie.split("; ").includes(`${SIDEBAR_COOKIE}=false`);
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0]!, words.at(-1)!] : words;
  // By character, not by UTF-16 unit: a name may start with an emoji or a rare letter.
  return letters.map((word) => Array.from(word)[0]!.toUpperCase()).join("") || "?";
}

function UserMenu(props: {
  user: AppFrameProps["user"];
  link: FrameLink;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  settingsHref?: string;
  onSignOut: () => void;
  onShortcuts: () => void;
  /** Closes the sheet on phones once a page is chosen. */
  onNavigate: () => void;
}) {
  const t = useT(frameMessages);
  const { isMobile } = useSidebar();
  const { user } = props;
  const Link = props.link;
  const person = (
    <>
      {/* Decoration: the name and email next to it are the button's name (WCAG 2.5.3). */}
      <Avatar className="size-8 rounded-lg" aria-hidden="true">
        {user.image ? <AvatarImage src={user.image} alt="" /> : null}
        <AvatarFallback className="rounded-lg">{initials(user.name)}</AvatarFallback>
      </Avatar>
      <span className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{user.name}</span>
        {user.email ? <span className="text-muted-foreground truncate text-xs">{user.email}</span> : null}
      </span>
    </>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SidebarMenuButton
          size="lg"
          className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
        >
          {person}
          <ChevronsUpDown className="ml-auto size-4" aria-hidden="true" />
        </SidebarMenuButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        className="w-(--radix-dropdown-menu-trigger-width) min-w-60 rounded-lg"
        side={isMobile ? "top" : "right"}
        align="end"
        sideOffset={4}
      >
        <DropdownMenuLabel className="font-normal">
          <div className="truncate text-sm font-medium">{user.name}</div>
          {user.email || user.detail ? (
            <div className="text-muted-foreground truncate text-xs">
              {[user.email, user.detail].filter(Boolean).join(" · ")}
            </div>
          ) : null}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <SunMoon />
            {t("appearance")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={props.theme}
              onValueChange={(value) => props.onThemeChange(value as ThemePreference)}
            >
              {THEME_PREFERENCES.map((option) => (
                <DropdownMenuRadioItem key={option} value={option}>
                  {t(option)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        {props.settingsHref ? (
          <DropdownMenuItem asChild>
            <Link href={props.settingsHref} onClick={props.onNavigate}>
              <Settings />
              {t("settings")}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={props.onShortcuts}>
          <Keyboard />
          {t("shortcuts")}
          <DropdownMenuShortcut>{t("ctrl")} /</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={props.onSignOut}>
          <LogOut />
          {t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FrameSidebar(
  props: AppFrameProps & { active?: string; inAdmin: boolean; onSearch: () => void; onShortcuts: () => void },
) {
  const t = useT(frameMessages);
  const { isMobile, setOpenMobile, state } = useSidebar();
  const Link = props.link;
  // Collapsed on a wide screen, the sidebar is off screen: keep its contents out of the tab
  // order. Not on the whole sidebar, so that its edge (the rail) still opens it.
  const hidden = !isMobile && state === "collapsed";
  // On phones the sidebar is a sheet: it closes once a page is chosen.
  const close = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar variant="floating" collapsible="offcanvas">
      <SidebarHeader inert={hidden}>
        <SidebarMenu>
          <SidebarMenuItem>
            <AppSwitcher
              app={props.app}
              applications={props.applications}
              inAdmin={props.inAdmin}
              link={Link}
              onNavigate={close}
            />
          </SidebarMenuItem>
          <SidebarMenuItem className="mt-1">
            <SearchButton
              onClick={() => {
                close();
                props.onSearch();
              }}
            />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent inert={hidden}>
        <nav aria-label={t(props.inAdmin ? "administration" : "navigation")} className="contents">
          {props.nav.map((group, index) => (
            <SidebarGroup key={group.label ?? index}>
              {group.label ? <SidebarGroupLabel>{group.label}</SidebarGroupLabel> : null}
              <SidebarGroupContent>
                <SidebarMenu>
                  {group.items.map((item) => {
                    const current = item.href === props.active;
                    return (
                      <SidebarMenuItem key={item.href}>
                        <SidebarMenuButton asChild isActive={current}>
                          <Link href={item.href} onClick={close} aria-current={current ? "page" : undefined}>
                            <span className="truncate">{item.label}</span>
                          </Link>
                        </SidebarMenuButton>
                        {item.badge !== undefined && item.badge !== null ? (
                          <SidebarMenuBadge>{item.badge}</SidebarMenuBadge>
                        ) : null}
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </nav>
        {props.inAdmin ? null : props.sidebarContent}
      </SidebarContent>

      <SidebarFooter inert={hidden}>
        <SidebarMenu>
          <SidebarMenuItem>
            <UserMenu
              user={props.user}
              link={props.link}
              theme={props.theme}
              onThemeChange={props.onThemeChange}
              settingsHref={props.settingsHref}
              onSignOut={props.onSignOut}
              onShortcuts={props.onShortcuts}
              onNavigate={close}
            />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  );
}

function FrameHeader(props: {
  crumbs: Crumb[];
  link: FrameLink;
  end?: ReactNode;
  adminHref?: string;
  inAdmin: boolean;
  app: AppFrameProps["app"];
  pathname: string;
}) {
  const t = useT(frameMessages);
  const { isMobile, toggleSidebar } = useSidebar();
  const Link = props.link;
  // Keep the last app page in this frame only. A direct admin link goes back to the app home.
  const [backHref, setBackHref] = useState(props.app.href ?? "/");
  if (props.adminHref && !props.inAdmin && props.pathname !== backHref) setBackHref(props.pathname);
  const backLabel = t("back", { page: props.app.name });
  const adminLabel = t(props.inAdmin ? "closeAdmin" : "openAdmin");
  const showBack = props.inAdmin && !(isMobile && props.crumbs.at(-2)?.href);
  return (
    <header className="bg-background/95 sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b px-4 backdrop-blur md:rounded-t-[inherit]">
      <Button
        variant="ghost"
        size="icon"
        className="-ml-1 size-7"
        aria-label={t("toggleSidebar")}
        title={t("toggleSidebar")}
        onClick={toggleSidebar}
      >
        <PanelLeft />
      </Button>
      <Separator orientation="vertical" className="mr-2 data-[orientation=vertical]:h-4" />
      {showBack ? (
        <Button variant="outline" size="sm" className="min-w-0 max-w-60 shrink" asChild>
          <Link href={backHref} title={backLabel}>
            <ArrowLeft aria-hidden />
            <span className="truncate">{backLabel}</span>
          </Link>
        </Button>
      ) : null}
      {showBack && !isMobile && props.crumbs.length > 0 ? (
        <ChevronRight className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
      ) : null}
      {isMobile && showBack ? null : <FrameCrumbs crumbs={props.crumbs} link={Link} compact={isMobile} />}
      {props.end || props.adminHref ? (
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {props.end}
          {props.adminHref ? (
            <Button variant="ghost" size="icon-sm" asChild>
              <Link
                href={props.inAdmin ? backHref : props.adminHref}
                title={adminLabel}
                aria-label={adminLabel}
              >
                {props.inAdmin ? <X aria-hidden /> : <ShieldCheck aria-hidden />}
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
    </header>
  );
}

/**
 * The frame of a Meldgrove app: the sidebar with the search at the top, the
 * navigation as text and the user menu at the bottom; the header with the
 * breadcrumbs and, at the right, `headerEnd` (the update button); the page.
 * Keys: ⌘K or Ctrl+K and "/" search, "G then a letter" opens a page, Ctrl+/
 * lists the shortcuts, ⌘B or Ctrl+B shows or hides the sidebar.
 */
export function AppFrame(props: AppFrameProps) {
  const t = useT(frameMessages);
  const [savedShortcuts] = useShortcutsPreference();
  const singleKeys = props.shortcuts ?? savedShortcuts;
  const [defaultOpen] = useState(() => props.defaultSidebarOpen ?? sidebarCookie());
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const openSearch = useCallback(() => setSearchOpen(true), []);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), []);

  const items = props.nav.flatMap((group) => group.items);
  const active = activeHref(props.pathname, items);
  const adminItems = props.nav.filter((group) => group.admin).flatMap((group) => group.items);
  const adminHref = adminItems[0]?.href;
  const inAdmin = adminItems.some((item) => item.href === active);
  const sidebar = props.nav.filter((group) => Boolean(group.admin) === inAdmin);
  const signature = JSON.stringify(items.map((item) => [item.shortcut ?? "", item.label, item.href]));
  const targets = useMemo<GoTarget[]>(
    () =>
      props.nav
        .flatMap((group) => group.items)
        .filter((item) => item.shortcut)
        .map((item) => ({ key: item.shortcut!.toLowerCase(), label: item.label, href: item.href })),
    // The items' content, not the array: apps often build `nav` on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature],
  );
  useEffect(() => {
    for (const [key, labels] of shortcutClashes(items)) {
      // A mistake in the app's navigation; its developers see it in the console.
      // eslint-disable-next-line no-console
      console.error(
        `@meldgrove/ui AppFrame: "G then ${key.toUpperCase()}" is set for ${labels.join(", ")}; each letter may open one page.`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return (
    <SidebarProvider
      defaultOpen={defaultOpen}
      open={props.sidebarOpen}
      onOpenChange={props.onSidebarOpenChange}
    >
      <a
        href="#main"
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          // Focus only: the address stays as it is.
          event.preventDefault();
          document.getElementById("main")?.focus();
        }}
        className="bg-background sr-only z-50 rounded-md px-3 py-2 focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
      >
        {t("skip")}
      </a>
      <FrameSidebar
        {...props}
        nav={sidebar}
        active={active}
        inAdmin={inAdmin}
        onSearch={openSearch}
        onShortcuts={openShortcuts}
      />
      <SidebarInset className="min-w-0">
        <FrameHeader
          crumbs={props.breadcrumbs ?? []}
          link={props.link}
          end={props.headerEnd}
          app={props.app}
          pathname={props.pathname}
          adminHref={adminHref}
          inAdmin={inAdmin}
        />
        <main id="main" tabIndex={-1} className="flex-1 outline-none">
          {props.children}
        </main>
      </SidebarInset>
      <FrameLayers
        {...props}
        pages={props.nav.flatMap((group) =>
          group.items.map((item) => ({
            label: item.label,
            href: item.href,
            shortcut: item.shortcut,
            group: group.label ?? (group.admin ? t("administration") : undefined),
          })),
        )}
        targets={targets}
        singleKeys={singleKeys}
        searchOpen={searchOpen}
        setSearchOpen={setSearchOpen}
        shortcutsOpen={shortcutsOpen}
        setShortcutsOpen={setShortcutsOpen}
      />
    </SidebarProvider>
  );
}

/** The search, the shortcuts overview and the keys; inside the sidebar's provider, to close its sheet on phones. */
function FrameLayers(
  props: AppFrameProps & {
    pages: { label: string; href: string; shortcut?: string }[];
    targets: GoTarget[];
    singleKeys: boolean;
    searchOpen: boolean;
    setSearchOpen: (open: boolean) => void;
    shortcutsOpen: boolean;
    setShortcutsOpen: (open: boolean) => void;
  },
) {
  const t = useT(frameMessages);
  const { setOpenMobile } = useSidebar();
  const { setSearchOpen, setShortcutsOpen } = props;
  const Link = props.link;
  const appNavigate = props.navigate;
  const navigate = useCallback(
    (href: string) => {
      setOpenMobile(false);
      appNavigate(href);
    },
    [setOpenMobile, appNavigate],
  );
  const openSearch = useCallback(() => setSearchOpen(true), [setSearchOpen]);
  const openShortcuts = useCallback(() => setShortcutsOpen(true), [setShortcutsOpen]);

  useSearchKeys({ open: props.searchOpen, slash: props.singleKeys, onOpen: openSearch });
  const waiting = useGoShortcuts({
    targets: props.targets,
    enabled: props.singleKeys,
    navigate,
    onOverview: openShortcuts,
  });

  const settingsLink = props.settingsHref ? (
    <Link
      href={props.settingsHref}
      onClick={() => {
        setShortcutsOpen(false);
        setOpenMobile(false);
      }}
      className="text-foreground underline underline-offset-4"
    >
      {t("openSettings")}
    </Link>
  ) : null;

  return (
    <>
      <SearchDialog
        appName={props.app.name}
        open={props.searchOpen}
        onOpenChange={setSearchOpen}
        pages={props.pages}
        options={props.search}
        singleKeys={props.singleKeys}
        navigate={navigate}
        onShortcuts={openShortcuts}
      />
      <ShortcutsDialog
        targets={props.targets}
        enabled={props.singleKeys}
        open={props.shortcutsOpen}
        onOpenChange={setShortcutsOpen}
        settings={settingsLink}
      />
      {waiting ? <GoHint targets={waiting} /> : null}
    </>
  );
}
