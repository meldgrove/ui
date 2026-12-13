/**
 * What an app's update routes answer: the status of the Meldgrove Updater
 * (the `updater` service of the app's compose.yaml), passed on to the app's
 * admins. The contract is the updater's README
 * (https://github.com/meldgrove/updater#the-apps-update-button).
 */

export const SELECTABLE_CHANNELS = ["stable", "unstable", "main", "manual"] as const;
export type SelectableChannel = (typeof SELECTABLE_CHANNELS)[number];

/** Preview is read-only, for status responses from older updaters. */
export const UPDATE_CHANNELS = [...SELECTABLE_CHANNELS, "preview"] as const;
export type UpdateChannel = (typeof UPDATE_CHANNELS)[number];

/** Keep reading legacy versions in status responses. Install requests are stricter. */
export const UPDATE_VERSION_PATTERN =
  /^(?:[0-9]+\.[0-9]+\.[0-9]+(?:-(?:preview|rc|main)\.[0-9]+)?|sha256:[0-9a-f]{12})$/;

export type ManualSource = "unstable" | "main";
export type ManualUpdate = Update & {
  source: ManualSource;
  digest: string;
  revision: string;
  publishedAt: string;
};

export type Update = {
  source?: ManualSource;
  digest?: string;
  revision?: string;
  version: string;
  preview: boolean;
  publishedAt: string | null;
  /** Release notes, or the compare view of a preview. */
  url: string | null;
  /** Change titles, newest release first, at most 15. */
  notes: string[];
  /** All changes, when more than `notes`. */
  changes: number;
  /** When it installs automatically; null: not automatically. */
  installsAt: string | null;
  /** Message of an earlier failed installation of this version. */
  failed: string | null;
};

export type InstallStage = "requested" | "backing-up" | "pulling" | "starting" | "rolling-back" | "deploying";
export type InstallResult = "installed" | "failed" | "rolled-back" | "accepted";

export type UpdaterStatus = {
  /** Version of the updater, e.g. "0.2.0". */
  updater: string;
  mode: "host" | "platform" | "off";
  channel: UpdateChannel;
  /** Choices the updater supports on this installation. Absent on older updaters. */
  channels?: SelectableChannel[];
  /** Why admins cannot switch the channel; null: they can. */
  channelLocked: string | null;
  /** The installed version; null: unknown. */
  installed: string | null;
  /** Absent on older updaters. One-time installs never change the automatic channel. */
  installedSource?: "stable" | ManualSource | null;
  automaticBlocked?: string | null;
  manualSources?: boolean;
  /** The updater can install a Stable release beyond the running series. */
  canInstallAttention?: boolean;
  unstable?: ManualUpdate | null;
  main?: ManualUpdate | null;
  available: Update | null;
  /** A release of a newer series that needs upgrade steps (Stable only). */
  attention: Update | null;
  installing: { version: string; startedAt: string; manual: boolean; stage: InstallStage } | null;
  last: { version: string; result: InstallResult; message: string | null; finishedAt: string } | null;
  checking: boolean;
  /** The last successful check. */
  checkedAt: string | null;
  /** The last check's error. */
  error: string | null;
  /** False for manual-only updates and when this server cannot install at all. */
  automatic: boolean;
  /** How long a release must be out before it installs, e.g. "3d"; null: no wait. */
  cooldown: string | null;
  /** Automatic installs only between these times of day, e.g. "02:00-05:00". */
  window: string | null;
  timezone: string;
  /**
   * Whether the updater's API needs a token (its API_TOKEN is set). Since
   * updater 0.2.4; missing from older ones.
   */
  apiToken?: boolean;
};

const connectionErrors = ["sectionUnreachable", "serviceTimeout", "missingToken", "rejectedToken"] as const;

export type UpdatesResponse = {
  /** Optional reason for a translated connection diagnostic. Older servers only send error. */
  connectionError?: (typeof connectionErrors)[number];
  /** The running app; `version` is null for images built from source and in development. */
  app: { version: string | null };
  /** False: no updater answers at UPDATER_URL, or UPDATER_URL is empty. */
  reachable: boolean;
  updater: UpdaterStatus | null;
  /** Why the updater refused or could not be reached. */
  error: string | null;
};

type Check = (value: unknown) => boolean;

const isString: Check = (value) => typeof value === "string";
const isBoolean: Check = (value) => typeof value === "boolean";
const isNumber: Check = (value) => typeof value === "number" && Number.isFinite(value);
const optional =
  (check: Check): Check =>
  (value) =>
    value === undefined || check(value);
const nullable =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const oneOf =
  (...values: string[]): Check =>
  (value) =>
    typeof value === "string" && values.includes(value);
const object =
  (shape: Record<string, Check>): Check =>
  (value) =>
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.entries(shape).every(([key, check]) => check((value as Record<string, unknown>)[key]));

const isUpdate = object({
  version: isString,
  preview: isBoolean,
  publishedAt: nullable(isString),
  url: nullable(isString),
  notes: (value) => Array.isArray(value) && value.every(isString),
  changes: isNumber,
  installsAt: nullable(isString),
  failed: nullable(isString),
});

const isManualUpdate =
  (source: ManualSource): Check =>
  (value) => {
    if (!isUpdate(value)) return false;
    const offer = value as Update;
    return (
      offer.source === source &&
      offer.preview &&
      (offer.installsAt === null || Number.isFinite(Date.parse(offer.installsAt))) &&
      UPDATE_VERSION_PATTERN.test(offer.version) &&
      offer.version.includes(source === "main" ? "-main." : "-rc.") &&
      typeof offer.digest === "string" &&
      /^sha256:[a-f0-9]{64}$/.test(offer.digest) &&
      typeof offer.revision === "string" &&
      /^[a-f0-9]{40}$/.test(offer.revision) &&
      typeof offer.publishedAt === "string" &&
      Number.isFinite(Date.parse(offer.publishedAt))
    );
  };

// Values a newer updater may add (a mode, a stage, a result) keep the answer valid: the
// views show what they know and ignore the rest.
const isStatus = object({
  updater: isString,
  mode: isString,
  channel: oneOf(...UPDATE_CHANNELS),
  channels: optional((value) => Array.isArray(value) && value.every(oneOf(...SELECTABLE_CHANNELS))),
  channelLocked: nullable(isString),
  installed: nullable(isString),
  installedSource: optional(nullable(oneOf("stable", "unstable", "main"))),
  automaticBlocked: optional(nullable(isString)),
  manualSources: optional(isBoolean),
  canInstallAttention: optional(isBoolean),
  unstable: optional(nullable(isManualUpdate("unstable"))),
  main: optional(nullable(isManualUpdate("main"))),
  available: nullable(isUpdate),
  attention: nullable(isUpdate),
  installing: nullable(
    object({
      version: isString,
      startedAt: isString,
      manual: isBoolean,
      stage: isString,
    }),
  ),
  last: nullable(
    object({
      version: isString,
      result: isString,
      message: nullable(isString),
      finishedAt: isString,
    }),
  ),
  checking: isBoolean,
  checkedAt: nullable(isString),
  error: nullable(isString),
  automatic: isBoolean,
  cooldown: nullable(isString),
  window: nullable(isString),
  timezone: isString,
  apiToken: optional(isBoolean),
});

const isResponse = object({
  connectionError: optional(oneOf(...connectionErrors)),
  app: object({ version: nullable(isString) }),
  reachable: isBoolean,
  updater: nullable(isStatus),
  error: nullable(isString),
});

/** The updater's status (`GET /v1/status`) when it has the expected shape; null otherwise. */
export function parseUpdaterStatus(data: unknown): UpdaterStatus | null {
  return isStatus(data) ? (data as UpdaterStatus) : null;
}

/** The answer of an update route when it has the expected shape; null otherwise. */
export function parseUpdatesResponse(data: unknown): UpdatesResponse | null {
  return isResponse(data) ? (data as UpdatesResponse) : null;
}
