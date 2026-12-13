import {
  Alert,
  AlertDescription,
  AppPage,
  Badge,
  Button,
  DataList,
  DataListItem,
  EmptyState,
  FieldError,
  ListRow,
  ListRowActions,
  ListRowContent,
  ListRowMeta,
  ListRowTitle,
  LoadingState,
  PageHeader,
  SettingsSection,
} from "@shcallaway/gui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { errorMessage } from "../lib/api";
import {
  disablePush,
  enablePush,
  isIOS,
  readPushSettings,
  sendTestPush,
} from "../lib/push";

type Busy = "enable" | "disable" | "test";
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function Notifications() {
  const settings = useQuery({
    queryKey: ["push-settings"],
    queryFn: readPushSettings,
  });
  const [busy, setBusy] = useState<Busy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function run(kind: Busy, action: () => Promise<void>) {
    setBusy(kind);
    setError(null);
    setNote(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      await settings.refetch();
      setBusy(null);
    }
  }

  const { browser, devices } = settings.data ?? {};
  const current = browser?.state === "on" ? browser.fingerprint : null;

  return (
    <AppPage>
      <PageHeader title="Notifications" />
      {settings.isPending ? (
        <LoadingState />
      ) : settings.isError ? (
        <SettingsSection title="This browser">
          <FieldError>Couldn’t load notification settings.</FieldError>
          <Button size="sm" onClick={() => void settings.refetch()}>
            Try again
          </Button>
        </SettingsSection>
      ) : (
        browser &&
        devices && (
          <>
            <SettingsSection title="This browser">
              {browser.state === "on" || browser.state === "off" ? (
                <DataList>
                  <DataListItem>
                    <ListRow>
                      <ListRowContent>
                        <ListRowTitle>
                          <Badge
                            size="sm"
                            tone={
                              browser.state === "on" ? "success" : "neutral"
                            }
                          >
                            {browser.state === "on" ? "On" : "Off"}
                          </Badge>
                        </ListRowTitle>
                      </ListRowContent>
                      <ListRowActions>
                        {browser.state === "on" ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              loading={busy === "test"}
                              disabled={busy !== null}
                              onClick={() =>
                                void run("test", async () => {
                                  const result = await sendTestPush(
                                    browser.sub,
                                  );
                                  if (result.removed)
                                    throw new Error(
                                      "This subscription expired. Turn notifications on again.",
                                    );
                                  if (!result.sent)
                                    throw new Error(
                                      "The test couldn’t be delivered.",
                                    );
                                  setNote("Test sent.");
                                })
                              }
                            >
                              Send test
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              loading={busy === "disable"}
                              disabled={busy !== null}
                              onClick={() =>
                                void run("disable", () =>
                                  disablePush(browser.sub),
                                )
                              }
                            >
                              Turn off
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            loading={busy === "enable"}
                            disabled={busy !== null}
                            onClick={() =>
                              void run("enable", () => enablePush(browser))
                            }
                          >
                            Turn on notifications
                          </Button>
                        )}
                      </ListRowActions>
                    </ListRow>
                  </DataListItem>
                </DataList>
              ) : (
                <Guidance state={browser.state} />
              )}
              {note && (
                <p role="status" className="text-sm text-text-muted">
                  {note}
                </p>
              )}
              <FieldError>{error}</FieldError>
            </SettingsSection>
            <SettingsSection title="Devices">
              {devices.length === 0 ? (
                <EmptyState>No devices are registered.</EmptyState>
              ) : (
                <DataList>
                  {devices.map((device) => (
                    <DataListItem key={device.fingerprint}>
                      <ListRow>
                        <ListRowContent>
                          <ListRowTitle>
                            <span className="min-w-0 truncate font-medium">
                              {device.label}
                            </span>
                            {current === device.fingerprint && (
                              <span className="text-text-muted">
                                This browser
                              </span>
                            )}
                          </ListRowTitle>
                          <ListRowMeta>
                            Added{" "}
                            {dateFormat.format(new Date(device.created_at))}
                          </ListRowMeta>
                        </ListRowContent>
                      </ListRow>
                    </DataListItem>
                  ))}
                </DataList>
              )}
            </SettingsSection>
          </>
        )
      )}
    </AppPage>
  );
}

function Guidance({
  state,
}: {
  state: "needs-install" | "blocked" | "unsupported" | "unavailable";
}) {
  if (state === "needs-install")
    return (
      <Alert variant="info" announce={false}>
        <AlertDescription>
          In Safari, tap Share, then Add to Home Screen. Open Approvals from the
          new icon to turn on notifications.
        </AlertDescription>
      </Alert>
    );
  if (state === "blocked")
    return (
      <Alert variant="warning" announce={false}>
        <AlertDescription>
          {isIOS()
            ? "To allow notifications, open Settings, then Notifications, then Approvals."
            : "Notifications are blocked. Allow them in this browser’s site settings for Approvals."}
        </AlertDescription>
      </Alert>
    );
  return (
    <EmptyState>
      {state === "unsupported"
        ? "This browser can’t receive push notifications."
        : "Push notifications aren’t set up yet."}
    </EmptyState>
  );
}
