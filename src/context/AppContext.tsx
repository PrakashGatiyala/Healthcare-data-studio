import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  AppState,
  ConnectorId,
  PrivacyOptions,
  ReviewCase,
} from "../types";
import * as service from "../services/mockService";

const initialState = (): AppState => ({
  connectors: service.CONNECTORS.map(({ id }) => ({
    id,
    status: "disconnected",
    inspections: [],
    checkedAt: null,
    error: null,
  })),
  files: [],
  bronze: false,
  processing: null,
  silver: false,
  privacyOptions: { identify: true, deidentify: true, tokenize: true },
  privacy: null,
  gold: false,
  chat: [],
});
const invalidate = (state: AppState): AppState => ({
  ...initialState(),
  files: state.files,
  connectors: state.connectors,
});
function useAppState() {
  const [state, setState] = useState<AppState>(initialState);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const generation = useRef(0);
  const running = useRef(false);

  async function execute(
    label: string,
    task: () => Promise<Partial<AppState>>,
    success: string,
  ) {
    if (running.current) return false;
    const version = generation.current;
    running.current = true;
    setBusy(label);
    setError("");
    setNotice("");
    try {
      const update = await task();
      if (version !== generation.current) return false;
      setState((previous) => ({ ...previous, ...update }));
      setNotice(success);
      return true;
    } catch (reason) {
      if (version === generation.current)
        setError(
          reason instanceof Error
            ? reason.message
            : "Operation failed. Please try again.",
        );
      return false;
    } finally {
      if (version === generation.current) {
        running.current = false;
        setBusy("");
      }
    }
  }

  function checkConnector(id: ConnectorId, establishConnection: boolean) {
    if (running.current) return Promise.resolve(false);
    const connector = service.CONNECTORS.find((item) => item.id === id);
    if (!connector) return Promise.resolve(false);
    const version = generation.current;
    return execute(
      establishConnection
        ? `Connecting to ${connector.name}`
        : `Checking ${connector.name} extracts`,
      async () => {
        // Drop stale checked data immediately; a failed recheck cannot expose old results.
        setState((previous) => ({
          ...invalidate(previous),
          files: previous.files.filter((file) => file.connectorId !== id),
          connectors: previous.connectors.map((item) =>
            item.id === id
              ? {
                  ...item,
                  status: establishConnection ? "connecting" : "scanning",
                  inspections: [],
                  checkedAt: null,
                  error: null,
                }
              : item,
          ),
        }));
        try {
          if (establishConnection) {
            await service.connectSource(id);
            if (version !== generation.current) return {};
            setBusy(`Checking ${connector.name} extracts`);
            setState((previous) => ({
              ...previous,
              connectors: previous.connectors.map((item) =>
                item.id === id ? { ...item, status: "scanning" } : item,
              ),
            }));
          }
          const scan = await service.scanSource(id);
          if (version !== generation.current) return {};
          return {
            files: [
              ...state.files.filter((file) => file.connectorId !== id),
              ...scan.files,
            ],
            connectors: state.connectors.map((item) =>
              item.id === id
                ? {
                    ...item,
                    status: "ready" as const,
                    inspections: scan.inspections,
                    checkedAt: new Date().toISOString(),
                    error: null,
                  }
                : item,
            ),
          };
        } catch (error) {
          if (version === generation.current) {
            setState((previous) => ({
              ...previous,
              connectors: previous.connectors.map((item) =>
                item.id === id
                  ? {
                      ...item,
                      status: "error",
                      error:
                        error instanceof Error
                          ? error.message
                          : "Checks failed. Recheck to retry.",
                    }
                  : item,
              ),
            }));
          }
          throw error;
        }
      },
      `${connector.name} checks complete. Valid extracts are ready; failed extracts are excluded.`,
    );
  }

  return {
    state,
    busy,
    error,
    notice,
    dismiss: () => {
      setError("");
      setNotice("");
    },
    reset: () => {
      generation.current++;
      running.current = false;
      setState(initialState());
      setBusy("");
      setError("");
      setNotice(
        "Demo reset. All connections, source data and results have been cleared.",
      );
    },
    connectConnector: (id: ConnectorId) => checkConnector(id, true),
    recheckConnector: (id: ConnectorId) => checkConnector(id, false),
    disconnectConnector: (id: ConnectorId) => {
      if (running.current) return;
      setState((previous) => ({
        ...invalidate(previous),
        files: previous.files.filter((file) => file.connectorId !== id),
        connectors: previous.connectors.map((item) =>
          item.id === id
            ? {
                ...item,
                status: "disconnected",
                inspections: [],
                checkedAt: null,
                error: null,
              }
            : item,
        ),
      }));
      setNotice(
        "Connector disconnected. Its checked data and all downstream results have been cleared.",
      );
      setError("");
    },
    ingest: () =>
      execute(
        "Ingesting into Bronze",
        async () => {
          if (
            state.connectors.some(
              (item) =>
                item.status === "connecting" || item.status === "scanning",
            )
          ) {
            throw new Error(
              "Wait for connector checks to finish before ingestion.",
            );
          }
          await service.ingestBronze(state.files);
          return { bronze: true };
        },
        "Bronze ingestion complete. Source records are held in browser memory.",
      ),
    process: () =>
      execute(
        "Running Silver processing",
        async () => {
          if (!state.bronze)
            throw new Error("Ingest source files into Bronze first.");
          return {
            processing: await service.processSilver(state.files),
            silver: false,
            privacy: null,
            gold: false,
            chat: [],
          };
        },
        "Demo processing complete. Review the consolidated records and any identity conflicts.",
      ),
    review: (id: string, decision: ReviewCase["decision"]) => {
      if (running.current || state.silver) return;
      setState((previous) =>
        previous.processing
          ? {
              ...previous,
              processing: service.applyReviews({
                ...previous.processing,
                reviews: previous.processing.reviews.map((item) =>
                  item.id === id ? { ...item, decision } : item,
                ),
              }),
              silver: false,
              privacy: null,
              gold: false,
              chat: [],
            }
          : previous,
      );
      setNotice(
        decision === "approved"
          ? "Merge approved. Master records updated."
          : decision === "rejected"
            ? "Merge rejected. Records kept separate."
            : "Decision cleared. The identity conflict is pending review.",
      );
      setError("");
    },
    publishSilver: () =>
      execute(
        "Publishing Silver",
        async () => {
          if (
            !state.processing ||
            state.processing.reviews.some((item) => !item.decision)
          )
            throw new Error(
              "Complete processing and resolve all review cases first.",
            );
          await service.publishLayer();
          return { silver: true, privacy: null, gold: false, chat: [] };
        },
        "Silver published. Continue to Gold privacy processing.",
      ),
    privacy: (options: PrivacyOptions) =>
      execute(
        "Running privacy processing",
        async () => {
          if (!state.silver || !state.processing)
            throw new Error("Publish Silver first.");
          return {
            privacy: await service.processPrivacy(
              state.processing.records,
              options,
            ),
            gold: false,
            chat: [],
          };
        },
        "Demo privacy processing complete. Review the transformation and validation results.",
      ),
    setPrivacyOptions: (options: PrivacyOptions) => {
      if (running.current) return;
      setState((previous) => ({
        ...previous,
        privacyOptions: options,
        privacy: null,
        gold: false,
        chat: [],
      }));
      setNotice("Privacy options changed. Run privacy processing again.");
      setError("");
    },
    publishGold: () =>
      execute(
        "Publishing Gold",
        async () => {
          if (
            !state.privacy ||
            state.privacy.validations.some((check) => !check.passed)
          )
            throw new Error(
              "Run all three privacy steps and pass the demo validation checks first.",
            );
          await service.publishLayer();
          return { gold: true };
        },
        "Gold published. Agent Studio is now connected.",
      ),
    ask: (question: string) =>
      execute(
        "Running analytics agent",
        async () => {
          if (!state.gold || !state.privacy)
            throw new Error("Publish Gold before running analytics.");
          if (!question.trim())
            throw new Error("Enter a healthcare analytics question.");
          const answer = await service.runAnalytics(
            question.trim(),
            state.privacy.records,
          );
          return {
            chat: [
              ...state.chat,
              { id: crypto.randomUUID(), question: question.trim(), answer },
            ],
          };
        },
        "",
      ),
  };
}

const AppContext = createContext<ReturnType<typeof useAppState> | null>(null);
export function AppProvider({ children }: { children: ReactNode }) {
  const app = useAppState();
  return <AppContext.Provider value={app}>{children}</AppContext.Provider>;
}
export function useApp() {
  const context = useContext(AppContext);
  if (!context) throw new Error("AppProvider is required.");
  return context;
}
