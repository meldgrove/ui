import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { fakeTransport, ok, release, response, status } from "../test/updates.ts";
import { UIProvider, type Locale } from "../lib/i18n.tsx";
import { TooltipProvider } from "../components/tooltip.tsx";
import { UpdatesController, type Notice } from "./controller.ts";
import { UpdatesContextProvider } from "./react.tsx";
import { installStorage } from "./state.ts";
import { UpdateButton } from "./update-button.tsx";
import { UpdatesSettings, UpdatesSettingsCard } from "./updates-settings.tsx";

const controllers: UpdatesController[] = [];

function renderWith(
  transport: ReturnType<typeof fakeTransport>,
  locale: Locale = "en",
  children = <UpdateButton />,
) {
  sessionStorage.clear();
  const notices: Notice[] = [];
  const controller = new UpdatesController({
    transport,
    appName: "Meldgrove Example",
    project: "example",
    locale,
    storage: installStorage("test.button"),
    notify: (notice) => notices.push(notice),
    reload: () => undefined,
  });
  controllers.push(controller);
  controller.start();
  render(
    <UIProvider locale={locale}>
      <UpdatesContextProvider controller={controller} guideUrl="https://example.org/guide">
        <TooltipProvider>{children}</TooltipProvider>
      </UpdatesContextProvider>
    </UIProvider>,
  );
  return { controller, notices };
}

afterEach(() => {
  for (const controller of controllers.splice(0)) controller.dispose();
});

describe("UpdateButton", () => {
  it("offers an available update with its notes and installs it after confirmation", async () => {
    const user = userEvent.setup();
    const current = response(status({ available: release("0.2.1") }));
    const transport = fakeTransport({ status: () => ok(current), install: () => ok(current, 202) });
    renderWith(transport);
    const button = await screen.findByRole("button", { name: "Update available · 0.2.1" });
    expect(button).toHaveAttribute("data-update-state", "available");
    await user.click(button);
    expect(await screen.findByText("Faster search")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Release notes/ })).toHaveAttribute(
      "href",
      "https://github.com/meldgrove/example/releases/tag/v0.2.1",
    );
    expect(screen.getByText("Installed: 0.2.0 · Stable")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Install now" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog).toHaveTextContent("Install 0.2.1 now?");
    expect(dialog).toHaveTextContent("Meldgrove Example restarts and is unavailable for a moment.");
    await user.click(screen.getByRole("button", { name: "Install" }));
    await waitFor(() => expect(transport.count("install")).toBe(1));
    expect(transport.requests.at(-1)).toMatchObject({ action: "install", body: { version: "0.2.1" } });
    expect(await screen.findByText("Installing 0.2.1…")).toBeInTheDocument();
  });

  it("shows the scheduled build, confirms its digest and drops the dialog when the offer changes", async () => {
    const user = userEvent.setup();
    const build = {
      ...release("0.2.2-main.1"),
      source: "main" as const,
      preview: true,
      publishedAt: "2026-11-18T08:00:00Z",
      installsAt: "2026-11-19T02:00:00Z",
      revision: "a".repeat(40),
      digest: "sha256:" + "b".repeat(64),
    };
    const host = status({ channel: "main", manualSources: true, main: build, available: release("0.2.1") });
    const transport = fakeTransport({ status: () => ok(response(host)) });
    const { controller } = renderWith(transport);
    await user.click(await screen.findByRole("button", { name: "Update available · 0.2.2-main.1" }));
    expect(await screen.findByText(/Installs automatically/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Install now" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(build.revision.slice(0, 12));
    transport.on("status", () =>
      ok(response({ ...host, main: { ...build, digest: "sha256:" + "c".repeat(64) } })),
    );
    await controller.fetchStatus();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(transport.count("install")).toBe(0);
  });

  it("asks before a release with upgrade steps and names the release notes", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({ status: () => ok(response(status({ attention: release("0.3.0") }))) });
    renderWith(transport);
    await user.click(await screen.findByRole("button", { name: "0.3.0 needs upgrade steps" }));
    await user.click(await screen.findByRole("button", { name: "Install anyway…" }));
    expect(await screen.findByRole("alertdialog")).toHaveTextContent(
      "Install 0.3.0 without its upgrade steps?",
    );
  });

  it("shows a failure with its message and Try again", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({
      status: () =>
        ok(
          response(
            status({
              available: release("0.2.1", { failed: "web did not become healthy" }),
              last: {
                version: "0.2.1",
                result: "rolled-back",
                message: "web did not become healthy",
                finishedAt: "2026-11-19T09:00:00Z",
              },
            }),
          ),
        ),
    });
    renderWith(transport);
    await user.click(await screen.findByRole("button", { name: "Update to 0.2.1 failed" }));
    expect(await screen.findByText("web did not become healthy")).toBeInTheDocument();
    expect(screen.getByText("0.2.0 is still running.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("says when nothing can install from here (mode off)", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({
      status: () => ok(response(status({ mode: "off", automatic: false, available: release("0.2.1") }))),
    });
    renderWith(transport);
    await user.click(await screen.findByRole("button", { name: "Update available · 0.2.1" }));
    expect(await screen.findByRole("link", { name: "deployment guide" })).toHaveAttribute(
      "href",
      "https://example.org/guide",
    );
    expect(screen.queryByRole("button", { name: "Install now" })).not.toBeInTheDocument();
  });

  it("checks on click when up to date", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({
      status: () => ok(response(status())),
      check: () => ok(response(status())),
    });
    const { notices } = renderWith(transport);
    await user.click(await screen.findByRole("button", { name: "Up to date · 0.2.0" }));
    await waitFor(() => expect(notices).toEqual([{ kind: "success", title: "Up to date · 0.2.0" }]));
  });

  it("names a preview's changes, not its release notes, and says links open a new tab", async () => {
    const user = userEvent.setup();
    const preview = release("0.2.1-preview.3", { preview: true });
    const transport = fakeTransport({
      status: () => ok(response(status({ channel: "preview", available: preview }))),
    });
    renderWith(transport);
    await user.click(await screen.findByRole("button", { name: "Update available · 0.2.1-preview.3" }));
    expect(await screen.findByRole("link", { name: "Changes (opens in a new tab)" })).toBeInTheDocument();
  });

  it("keeps the reason of an unmarked failure in the offer after a reload", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({
      status: () =>
        ok(
          response(
            status({
              available: release("0.2.1"),
              last: {
                version: "0.2.1",
                result: "failed",
                message: "The deploy link answered 502.",
                finishedAt: "2026-11-19T09:00:00Z",
              },
            }),
          ),
        ),
    });
    renderWith(transport);
    await user.click(await screen.findByRole("button", { name: "Update available · 0.2.1" }));
    expect(await screen.findByText("0.2.1 failed: The deploy link answered 502.")).toBeInTheDocument();
  });

  it("names the stage of an installation, also the database backup before it", async () => {
    const user = userEvent.setup();
    const installing = (stage: "backing-up" | "pulling") =>
      response(
        status({
          available: release("0.2.1"),
          installing: { version: "0.2.1", startedAt: "2026-11-19T09:00:00Z", manual: false, stage },
        }),
      );
    let current = installing("backing-up");
    const transport = fakeTransport({ status: () => ok(current) });
    const { controller } = renderWith(transport);
    await user.click(await screen.findByRole("button", { name: /Installing 0\.2\.1/ }));
    expect(await screen.findByText("Backing up the database")).toBeInTheDocument();
    current = installing("pulling");
    await controller.fetchStatus();
    expect(await screen.findByText("Downloading")).toBeInTheDocument();
  });

  it("speaks German", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({ status: () => ok(response(status({ available: release("0.2.1") }))) });
    renderWith(transport, "de");
    await user.click(await screen.findByRole("button", { name: "Update verfügbar · 0.2.1" }));
    expect(await screen.findByRole("button", { name: "Jetzt installieren" })).toBeInTheDocument();
    expect(screen.getByText("Installiert: 0.2.0 · Stabil")).toBeInTheDocument();
  });
});

describe("UpdatesSettingsCard", () => {
  it("saves only the chosen mode and keeps manual installs available", async () => {
    const user = userEvent.setup();
    const host = status({
      channels: ["stable", "unstable", "main", "manual"],
      manualSources: true,
      available: release("0.2.1"),
    });
    const transport = fakeTransport({
      status: () => ok(response(host)),
      channel: () => ok(response({ ...host, channel: "manual", automatic: false })),
    });
    const { notices } = renderWith(
      transport,
      "en",
      <>
        <UpdateButton />
        <UpdatesSettingsCard />
      </>,
    );
    expect(await screen.findByRole("radio", { name: "Stable" })).toBeChecked();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    const save = screen.getByRole("button", { name: "Save update mode" });
    expect(save).toBeDisabled();
    await user.click(screen.getByRole("radio", { name: "Manual only" }));
    expect(transport.count("channel")).toBe(0);
    await user.click(save);
    await waitFor(() => expect(notices).toEqual([{ kind: "success", title: "Update mode saved" }]));
    expect(transport.requests.at(-1)).toMatchObject({ action: "channel", body: { channel: "manual" } });
    expect(screen.getByRole("radio", { name: "Manual only" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Save update mode" })).toBeDisabled();
    expect(screen.getByText(/Checks continue/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Update available · 0.2.1" }));
    expect(await screen.findByRole("button", { name: "Install now" })).toBeEnabled();
    expect(transport.count("install")).toBe(0);
  });

  it.each(["unstable", "main"] as const)(
    "shows the window without a Stable cooldown for %s",
    async (channel) => {
      const host = status({
        channel,
        channels: ["stable", "unstable", "main", "manual"],
        manualSources: true,
        window: "02:00-05:00",
      });
      const transport = fakeTransport({ status: () => ok(response(host)) });
      renderWith(transport, "en", <UpdatesSettingsCard />);
      expect(
        await screen.findByText(
          "On: updates install automatically at the next check, between 02:00 and 05:00 (UTC).",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/3 days/)).not.toBeInTheDocument();
    },
  );

  it("offers only Stable and Manual on a platform and reports a refused save", async () => {
    const user = userEvent.setup();
    const platform = status({ mode: "platform", channels: ["stable", "manual"] });
    const transport = fakeTransport({
      status: () => ok(response(platform)),
      channel: () => ok({ ...response(platform), error: "Already installing." }, 409),
    });
    const { notices } = renderWith(transport, "en", <UpdatesSettingsCard />);
    expect(await screen.findByText(/A deploy link can only/)).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByRole("radio", { name: "Main" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Manual only" }));
    await user.click(screen.getByRole("button", { name: "Save update mode" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Already installing.");
    expect(notices).toEqual([]);
  });

  it("leaves a one-time host without advertised modes and an off host read-only", async () => {
    const host = status({ manualSources: true });
    const transport = fakeTransport({ status: () => ok(response(host)) });
    const { controller } = renderWith(transport, "en", <UpdatesSettingsCard />);
    expect(await screen.findByText("Stable")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await expect(controller.setChannel("main")).resolves.toBe(false);
    transport.on("status", () => ok(response({ ...host, mode: "off", channels: ["stable", "manual"] })));
    await controller.fetchStatus();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    await expect(controller.setChannel("manual")).resolves.toBe(false);
    expect(transport.count("channel")).toBe(0);
  });

  it("shows the Stable schedule and offers a one-way migration from legacy Preview", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({
      status: () => ok(response(status({ channel: "preview" }))),
      channel: () => ok(response(status({ window: "02:00-05:00" }))),
    });
    renderWith(transport, "en", <UpdatesSettingsCard />);
    await user.click(await screen.findByRole("button", { name: "Switch to Stable" }));
    expect(
      await screen.findByText(
        "On: releases install automatically after 3 days, between 02:00 and 05:00 (UTC).",
      ),
    ).toBeInTheDocument();
    expect(transport.requests.find((r) => r.action === "channel")?.body).toEqual({ channel: "stable" });
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch to Stable" })).not.toBeInTheDocument();
  });

  it.each([
    ["main", "0.2.1-main.2"],
    ["unstable", "0.2.1-rc.1"],
  ] as const)("confirms one %s build and sends its pinned digest", async (source, version) => {
    const user = userEvent.setup();
    const digest = "sha256:" + "a".repeat(64);
    const revision = "1".repeat(40);
    const offer = release(version, { source, digest, revision, preview: true, installsAt: null });
    const result = response(status({ manualSources: true, [source]: offer }));
    const transport = fakeTransport({ status: () => ok(result), install: () => ok(result, 202) });
    renderWith(transport, "en", <UpdatesSettingsCard />);
    const choose = await screen.findByRole("button", { name: "Install " + version + "…" });
    await user.click(choose);
    expect(screen.getByRole("alertdialog")).toHaveTextContent(version);
    expect(screen.getByRole("alertdialog")).toHaveTextContent(revision.slice(0, 12));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(transport.count("install")).toBe(0);
    await user.click(choose);
    await user.click(screen.getByRole("button", { name: "Install" }));
    await waitFor(() => expect(transport.count("install")).toBe(1));
    expect(transport.requests.find((r) => r.action === "install")?.body).toEqual({ source, version, digest });
    expect(transport.count("channel")).toBe(0);
  });

  it("disables the channel while the platform locks it, and says why", async () => {
    const transport = fakeTransport({
      status: () => ok(response(status({ mode: "platform", channelLocked: "The image tag `0.2` decides." }))),
    });
    renderWith(transport, "en", <UpdatesSettingsCard />);
    expect(await screen.findByText("The image tag `0.2` decides.")).toBeInTheDocument();
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(screen.getByText("The platform installs them (deploy link).")).toBeInTheDocument();
  });

  const repairCommand = "sudo ./meldgrove repair example";

  it("shows a failed status request instead of a stale connection until polling recovers", async () => {
    const healthy = () => ok(response(status()));
    const transport = fakeTransport({ status: healthy });
    const { controller } = renderWith(transport, "en", <UpdatesSettingsCard repairCommand={repairCommand} />);
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    transport.on("status", () => ok({ error: "Gateway failed" }, 502));
    await controller.fetchStatus();
    expect(await screen.findByText(/Could not refresh update status/)).toBeInTheDocument();
    expect(screen.queryByText("Connected")).toBeNull();
    expect(screen.queryByText(repairCommand)).toBeNull();
    expect(screen.getByText("0.2.0")).toBeInTheDocument();
    transport.on("status", healthy);
    await controller.fetchStatus();
    expect(await screen.findByText("Connected")).toBeInTheDocument();
    expect(screen.queryByText(/Could not refresh update status/)).toBeNull();
  });

  it("replaces a healthy status when the updater refuses the token", async () => {
    const transport = fakeTransport({ status: () => ok(response(status())) });
    const { controller } = renderWith(transport, "de", <UpdatesSettingsCard repairCommand={repairCommand} />);
    expect(await screen.findByText("Verbunden")).toBeInTheDocument();
    expect(screen.getByText("Auf dem Server eingerichtet")).toBeInTheDocument();
    expect(screen.queryByText(repairCommand)).toBeNull();
    transport.on("status", () =>
      ok(
        { ...response(null), reachable: true, connectionError: "rejectedToken", error: "Token refused" },
        409,
      ),
    );
    await controller.fetchStatus();
    expect(await screen.findByText(/UPDATER_TOKEN/)).toBeInTheDocument();
    expect(screen.queryByText("Verbunden")).toBeNull();
    expect(screen.getByText(repairCommand)).toBeInTheDocument();
  });

  it("distinguishes a missing URL from a failed connection in the plain settings", async () => {
    const transport = fakeTransport({ status: () => ok({ ...response(null), error: null }) });
    renderWith(transport, "en", <UpdatesSettings repairCommand={repairCommand} />);
    expect(await screen.findByText(/UPDATER_URL/)).toBeInTheDocument();
    expect(screen.getByText(repairCommand)).toBeInTheDocument();
  });

  it.each([
    [status({ mode: "off", automatic: false }), "Checks only", true],
    [status({ mode: "platform", apiToken: false }), "Platform deploy link", false],
    [status({ mode: "host", apiToken: false }), "Configured on the server", true],
    [status({ channel: "manual", automatic: false }), "Configured on the server", false],
  ] as const)("separates setup from the update mode for %o", async (current, text, repair) => {
    const transport = fakeTransport({ status: () => ok(response(current)) });
    renderWith(transport, "en", <UpdatesSettingsCard repairCommand={repairCommand} />);
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(Boolean(screen.queryByText(repairCommand))).toBe(repair);
  });

  it("reports drift and keeps failed release checks distinct from a lost connection", async () => {
    const transport = fakeTransport({
      status: () => ok(response(status({ installed: "0.2.1", error: "Registry failed" }))),
    });
    renderWith(transport, "en", <UpdatesSettingsCard repairCommand={repairCommand} />);
    expect(await screen.findByText(/updater reports 0.2.1/)).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(screen.getByText("Last successful check")).toBeInTheDocument();
    expect(screen.getByText(/Registry failed/)).toBeInTheDocument();
  });

  it("explains an unreachable update service once, with the guide", async () => {
    const transport = fakeTransport({ status: () => ok(response(null)) });
    renderWith(transport, "en", <UpdatesSettingsCard />);
    expect(await screen.findAllByText("The update service is not reachable.")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "deployment guide" })).toHaveAttribute(
      "href",
      "https://example.org/guide",
    );
    expect(screen.queryByRole("radio", { checked: true })).not.toBeInTheDocument();
  });

  it("shows the last check and the updater, and checks on request", async () => {
    const user = userEvent.setup();
    const transport = fakeTransport({
      status: () => ok(response(status())),
      check: () => ok(response(status())),
    });
    renderWith(transport, "en", <UpdatesSettingsCard />);
    expect(await screen.findByText("· Updater 0.2.0")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Updates" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Check now" }));
    await waitFor(() => expect(transport.count("check")).toBe(1));
  });

  it("warns while the update service takes requests without a token", async () => {
    const transport = fakeTransport({ status: () => ok(response(status({ apiToken: false }))) });
    renderWith(transport, "en", <UpdatesSettingsCard />);
    expect(
      await screen.findByText(/takes requests from anything on the app's network, without a token/),
    ).toHaveTextContent(
      "The update service takes requests from anything on the app's network, without a token. Set UPDATER_TOKEN as the deployment guide explains.",
    );
    expect(screen.getByRole("link", { name: "deployment guide" })).toHaveAttribute(
      "href",
      "https://example.org/guide",
    );
  });

  it("does not warn when the updater needs a token, or does not say (before 0.2.4)", async () => {
    for (const apiToken of [true, undefined]) {
      const transport = fakeTransport({ status: () => ok(response(status({ apiToken }))) });
      renderWith(transport, "en", <UpdatesSettingsCard />);
      expect(await screen.findByText("· Updater 0.2.0")).toBeInTheDocument();
      expect(screen.queryByText(/without a token/)).not.toBeInTheDocument();
      cleanup();
    }
  });

  it("asks to sign in again when the routes refuse before any status", async () => {
    const transport = fakeTransport({ status: () => ok({ error: "Not found." }, 404) });
    renderWith(transport, "en", <UpdatesSettingsCard />);
    expect(await screen.findByText("Sign in again with permission to manage updates.")).toBeInTheDocument();
  });
});
