"use client";

import { useId, useState } from "react";
import { CircleCheck } from "lucide-react";
import { CopyButton } from "../components/copy-button.tsx";
import { Alert, AlertDescription } from "../components/alert.tsx";
import { Badge } from "../components/badge.tsx";
import { Button } from "../components/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/card.tsx";
import { ConfirmInstall, ReleaseNotesLink } from "./update-button.tsx";
import { RadioGroup, RadioGroupItem } from "../components/radio-group.tsx";
import { Spinner } from "../components/spinner.tsx";
import { LoadingState } from "../components/states.tsx";
import { errorMessage, type Translate } from "../lib/i18n.tsx";
import type { messages } from "./messages.ts";
import type { UpdatesController } from "./controller.ts";
import { useGuideUrl, useUpdatesController, useUpdatesSnapshot } from "./react.tsx";
import { formatDateTime, formatRelative } from "../lib/format.ts";
import { availableUpdate, cooldownParts, selectableChannels, setupIssues, windowParts } from "./state.ts";
import type { ManualUpdate, SelectableChannel, UpdaterStatus } from "./types.ts";

type T = Translate<(typeof messages)["en"]>;

function cooldownText(t: T, cooldown: string | null) {
  const parts = cooldownParts(cooldown);
  return parts ? t(parts.unit, { count: parts.count }) : null;
}

/** When updates install by themselves on this server. */
export function automaticText(t: T, status: UpdaterStatus): string {
  if (status.mode === "off") return t("autoOff");
  if (status.channel === "manual") return t("manualSchedule");
  if (!status.automatic) return t("autoOff");
  if (status.automaticBlocked) return t("automaticPaused");
  if (status.channel === "preview") return t("legacyPreview");
  if (status.mode === "platform" && !status.channels) return t("autoPlatform");
  const window = windowParts(status.window);
  const range = window ? { ...window, timezone: status.timezone } : null;
  const cooldown = status.channel === "stable" ? cooldownText(t, status.cooldown) : null;
  if (cooldown) {
    return range ? t("autoReleasesWindow", { cooldown, ...range }) : t("autoReleases", { cooldown });
  }
  return range ? t("autoNextCheckWindow", range) : t("autoNextCheck");
}

/** A draft belongs to the current saved channel and host capabilities. */
function ChannelChoice({
  status,
  channels,
  busy,
  saving,
  submit,
  t,
}: {
  status: UpdaterStatus;
  channels: SelectableChannel[];
  busy: boolean;
  saving: boolean;
  submit: (channel: SelectableChannel) => void;
  t: T;
}) {
  const id = useId();
  const [choice, setChoice] = useState<SelectableChannel | null>(null);
  if (!channels.length) return null;
  if (status.channel === "preview") {
    return (
      <Button className="w-fit" type="button" disabled={busy} onClick={() => submit("stable")}>
        {saving ? <Spinner /> : null}
        {t("switchStable")}
      </Button>
    );
  }
  return (
    <section className="grid gap-3 border-t pt-5 text-sm">
      <h3 id={id} className="font-medium">
        {t("updateMode")}
      </h3>
      <RadioGroup
        aria-labelledby={id}
        disabled={busy}
        value={choice ?? status.channel}
        onValueChange={(value) => setChoice(channels.find((channel) => channel === value) ?? null)}
        className="gap-1"
      >
        {channels.map((channel) => (
          <label
            key={channel}
            className="hover:bg-muted/50 has-data-[state=checked]:bg-muted flex cursor-pointer items-start gap-3 rounded-md px-3 py-2 has-disabled:cursor-default"
          >
            <RadioGroupItem
              value={channel}
              className="mt-0.5"
              aria-label={t(channel)}
              aria-describedby={id + channel}
            />
            <span className="grid gap-0.5">
              <span className="font-medium">{t(channel)}</span>
              <span id={id + channel} className="text-muted-foreground">
                {t(`${channel}Mode`)}
              </span>
            </span>
          </label>
        ))}
      </RadioGroup>
      {status.mode === "platform" ? <p className="text-muted-foreground">{t("platformModes")}</p> : null}
      <Button
        className="w-fit"
        type="button"
        size="sm"
        disabled={busy || !choice || choice === status.channel}
        onClick={() => choice && submit(choice)}
      >
        {saving ? <Spinner /> : null}
        {t("saveMode")}
      </Button>
    </section>
  );
}

type SettingsProps = {
  /** A static command for the server operator. Never derived from the updater response. */
  repairCommand?: string;
};

/**
 * The "Updates" settings: the installed version, the update channel and when
 * updates install automatically, plus one-time builds. Content only; `UpdatesSettingsCard` puts it
 * in a card. Needs `UpdatesProvider` above it.
 */
export function UpdatesSettings({ repairCommand }: SettingsProps = {}) {
  const controller = useUpdatesController();
  const snapshot = useUpdatesSnapshot();
  const guideUrl = useGuideUrl();
  const t = controller.t;
  const [target, setTarget] = useState<ManualUpdate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { response, status, refreshFailed } = snapshot;
  const channels = status ? selectableChannels(status) : [];
  const available = status ? availableUpdate(status) : null;
  const busy = Boolean(snapshot.pending || status?.installing || snapshot.savingChannel || snapshot.stopped);
  const canChoose = status?.manualSources && status.mode === "host" && response?.reachable;

  if (snapshot.stopped) return <p className="text-muted-foreground text-sm">{t("signedOut")}</p>;
  if (!response) {
    return <LoadingState />;
  }

  const { missing, noUrl, mismatch, checksOnly, noToken, canRepair } = setupIssues(
    response,
    snapshot.pending,
  );

  const submit = async (channel: SelectableChannel) => {
    if (busy || !channels.includes(channel)) return;
    setError(null);
    try {
      const saved = await controller.setChannel(channel);
      const latest = controller.getSnapshot().response;
      if (!latest?.reachable || !latest.updater) return setError(latest?.error ?? t("unreachable"));
      if (!saved) return setError(t("channelNotSaved"));
      controller.notify({ kind: "success", title: t("channelSaved") });
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[max-content_1fr]">
        <dt className="text-muted-foreground">{t("installedVersion")}</dt>
        <dd className="flex flex-wrap items-center gap-2 font-medium">
          {response.app.version ?? status?.installed ?? t("development")}
          {status?.installedSource && status.installedSource !== "stable" ? (
            <Badge variant="outline">{t(status.installedSource)}</Badge>
          ) : null}
          {available ? (
            <Badge variant="secondary">
              {t("available")} · {available.version}
            </Badge>
          ) : status?.attention ? (
            <Badge variant="outline">{t("attention", { version: status.attention.version })}</Badge>
          ) : null}
        </dd>
        {status ? (
          <>
            <dt className="text-muted-foreground">{t("service")}</dt>
            <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {refreshFailed ? (
                <span role="alert">{t("refreshFailed")}</span>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <CircleCheck className="size-4" aria-hidden="true" />
                    {t("connected")}
                  </span>
                  <span className="text-muted-foreground">
                    · {t("updaterVersion", { version: status.updater })}
                  </span>
                </>
              )}
            </dd>
            <dt className="text-muted-foreground">{t("installation")}</dt>
            <dd>
              {status.mode === "host"
                ? t("hostSetup")
                : status.mode === "platform"
                  ? t("platformSetup")
                  : checksOnly
                    ? t("checksOnly")
                    : status.mode}
            </dd>
            <dt className="text-muted-foreground">{t("channel")}</dt>
            <dd className="font-medium">{t(status.channel)}</dd>
            <dt className="text-muted-foreground">{t("automatic")}</dt>
            <dd>{automaticText(t, status)}</dd>
            <dt className="text-muted-foreground">{t("lastCheck")}</dt>
            <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span aria-live="polite">
                {snapshot.checking
                  ? t("checking")
                  : status.checkedAt
                    ? formatRelative(status.checkedAt, controller.locale, snapshot.now)
                    : t("notChecked")}
              </span>
              {!snapshot.checking ? (
                <Button
                  variant="link"
                  size="xs"
                  className="h-auto p-0"
                  type="button"
                  disabled={busy}
                  onClick={() => void controller.check()}
                >
                  {t("checkNow")}
                </Button>
              ) : null}
            </dd>
            {status.error ? (
              <dd className="text-destructive wrap-anywhere sm:col-start-2">
                {t("checkFailed", { error: status.error })}
              </dd>
            ) : null}
          </>
        ) : null}
      </dl>

      {refreshFailed ? (
        !status && (
          <p role="alert" className="text-sm">
            {t("refreshFailed")}
          </p>
        )
      ) : missing || checksOnly || noToken || mismatch ? (
        <Alert>
          <AlertDescription className="min-w-0 gap-2 wrap-anywhere">
            {missing ? (
              <>
                <p className="text-foreground font-medium">
                  {response.connectionError
                    ? t(response.connectionError)
                    : (response.error ?? t(noUrl ? "noUrl" : "sectionUnreachable"))}
                </p>
                <p>
                  <GuideText controller={controller} guideUrl={guideUrl} text="sectionUnreachableHelp" />
                </p>
              </>
            ) : null}
            {checksOnly ? (
              <p>
                <GuideText controller={controller} guideUrl={guideUrl} text="setupOff" />
              </p>
            ) : null}
            {noToken ? (
              <p>
                <GuideText controller={controller} guideUrl={guideUrl} text="noToken" />
              </p>
            ) : null}
            {mismatch ? <p>{t("versionMismatch", { version: mismatch })}</p> : null}
            {canRepair && repairCommand ? (
              <>
                <p>{t("repair")}</p>
                <div className="bg-muted text-foreground flex w-full flex-wrap items-center justify-between gap-2 rounded-md p-2">
                  <code className="text-xs">{repairCommand}</code>
                  <CopyButton text={repairCommand} />
                </div>
              </>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      {status?.automaticBlocked ? (
        <Alert>
          <AlertDescription>{status.automaticBlocked}</AlertDescription>
        </Alert>
      ) : null}
      {status?.channelLocked ? <p className="text-sm">{status.channelLocked}</p> : null}
      {status && response.reachable ? (
        <ChannelChoice
          key={status.channel + channels.join(",")}
          status={status}
          channels={channels}
          t={t}
          busy={busy || snapshot.checking}
          saving={snapshot.savingChannel}
          submit={(channel) => void submit(channel)}
        />
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-sm break-words">
          {error}
        </p>
      ) : null}
      {status && response.reachable && !(status.mode === "platform" && channels.length > 0) ? (
        <section className="grid gap-3 border-t pt-5 text-sm">
          <div className="grid gap-1">
            <h3 className="font-medium">{t("oneTime")}</h3>
            <p className="text-muted-foreground">{t(canChoose ? "oneTimeHint" : "hostRequired")}</p>
          </div>
          {canChoose
            ? (["unstable", "main"] as const).map((source) => {
                const offer = status[source];
                return (
                  <div key={source} className="grid min-w-0 gap-2 rounded-lg border p-4">
                    <h4 className="font-medium">{t(source)}</h4>
                    <p className="text-muted-foreground">
                      {t(source === "main" ? "mainHelp" : "unstableHelp")}
                    </p>
                    {offer ? (
                      <>
                        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <code>{offer.revision.slice(0, 12)}</code>
                          <time dateTime={offer.publishedAt}>
                            {formatDateTime(offer.publishedAt, controller.dateLocale, controller.timeZone)}
                          </time>
                          <ReleaseNotesLink controller={controller} update={offer} />
                        </p>
                        {offer.failed ? <p className="text-destructive break-words">{offer.failed}</p> : null}
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="w-fit max-w-full"
                          disabled={busy || snapshot.checking || Boolean(status.error)}
                          onClick={() => setTarget(offer)}
                        >
                          {t("selectVersion", { version: offer.version })}
                        </Button>
                      </>
                    ) : (
                      <p className="text-muted-foreground">{t("notAvailable")}</p>
                    )}
                  </div>
                );
              })
            : null}
        </section>
      ) : null}
      <ConfirmInstall
        controller={controller}
        target={target ? { update: target, anyway: false } : null}
        onCancel={() => setTarget(null)}
        onConfirm={(update) => {
          setTarget(null);
          void controller.install(update);
        }}
      />
    </div>
  );
}

/** A text with "{guide}" in it, such as "… from compose.yaml (deployment guide)", with the link. */
function GuideText({
  controller,
  guideUrl,
  text,
}: {
  controller: UpdatesController;
  guideUrl: string | null;
  text: "sectionUnreachableHelp" | "noToken" | "setupOff";
}) {
  const [before, after] = controller.t(text).split("{guide}");
  return (
    <>
      {before}
      {guideUrl ? (
        <a
          href={guideUrl}
          target="_blank"
          rel="noreferrer"
          className="text-primary font-medium underline-offset-4 hover:underline"
        >
          {controller.t("deploymentGuide")}
        </a>
      ) : (
        controller.t("deploymentGuide")
      )}
      {after}
    </>
  );
}

/** `UpdatesSettings` in a card with the heading "Updates". */
export function UpdatesSettingsCard({ className, repairCommand }: SettingsProps & { className?: string }) {
  const controller = useUpdatesController();
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2}>
          {controller.t("updates")}
        </CardTitle>
        <CardDescription>{controller.t("sectionText", { app: controller.appName })}</CardDescription>
      </CardHeader>
      <CardContent>
        <UpdatesSettings repairCommand={repairCommand} />
      </CardContent>
    </Card>
  );
}
