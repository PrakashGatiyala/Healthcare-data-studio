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
import type { Layer, ProductId, ProductScenario } from "../domain";
import {
  buildDomainSilver,
  buildProducts,
  publishProduct,
  canPublishProduct,
} from "../services/domainService";
import {
  answerQuestion,
  productSnapshotForAgent,
} from "../services/agentService";
import { previewProductImpact } from "../services/productImpact";
import * as service from "../services/mockService";

const initialState = (): AppState => ({
  domain: null,
  products: null,
  productImpact: null,
  inspector: null,
  guided: false,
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
  agent: { mode: "closed", draft: "" },
});
const invalidate = (state: AppState): AppState => ({
  ...initialState(),
  files: state.files,
  connectors: state.connectors,
  guided: state.guided,
  agent: { ...state.agent, draft: "" },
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
      setState((previous) => ({
        ...previous,
        ...update,
        agent:
          update.chat?.length === 0
            ? { ...previous.agent, draft: "" }
            : previous.agent,
      }));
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
          const processing = await service.processSilver(state.files);
          return {
            processing,
            domain: buildDomainSilver(state.files, processing),
            silver: false,
            privacy: null,
            gold: false,
            chat: [],
            products: null,
            productImpact: null,
          };
        },
        "Demo processing complete. Review the consolidated records and any identity conflicts.",
      ),
    review: (id: string, decision: ReviewCase["decision"]) => {
      if (running.current || state.silver) return;
      setState((previous) => {
        if (!previous.processing) return previous;
        const processing = service.applyReviews({
          ...previous.processing,
          reviews: previous.processing.reviews.map((item) =>
            item.id === id ? { ...item, decision } : item,
          ),
        });
        return {
          ...previous,
          processing,
          domain: buildDomainSilver(
            previous.files,
            processing,
            previous.domain,
          ),
          silver: false,
          privacy: null,
          gold: false,
          products: null,
          productImpact: null,
          chat: [],
          agent: { ...previous.agent, draft: "" },
        };
      });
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
          await service.publishSilverResult(state.processing);
          return {
            silver: true,
            privacy: null,
            gold: false,
            chat: [],
            products: null,
            productImpact: null,
          };
        },
        "Silver published. Build and validate the domain products in Gold.",
      ),
    setPrivacyOptions: (options: PrivacyOptions) => {
      if (running.current) return;
      setState((previous) => ({
        ...previous,
        privacyOptions: options,
        privacy: null,
        gold: false,
        chat: [],
        products: null,
        productImpact: null,
        agent: { ...previous.agent, draft: "" },
      }));
      setNotice("Privacy options changed. Run privacy processing again.");
      setError("");
    },
    buildGoldProducts: () =>
      execute(
        "Building Gold products",
        async () => {
          if (!state.silver || !state.processing || !state.domain)
            throw new Error("Publish Silver first.");
          const privacy = await service.processPrivacy(
            state.processing.records,
            state.privacyOptions,
            new Date(`${state.domain.asOf}T00:00:00Z`),
          );
          return {
            privacy,
            products: buildProducts(
              state.files,
              state.processing,
              state.domain,
              privacy,
            ),
            gold: false,
            productImpact: null,
            chat: [],
          };
        },
        "Product candidates built. Inspect each contract before publication.",
      ),
    publishDataProduct: (id: ProductId) =>
      execute(
        "Publishing data product",
        async () => {
          if (!state.silver || !state.products)
            throw new Error("Build candidates from published Silver first.");
          const products = publishProduct(state.products, id);
          return {
            products,
            gold: products.member360.published || products.claims360.published,
            productImpact: null,
            chat: [],
          };
        },
        "Data product published. Its governed aggregate tools are now available to the agent.",
      ),
    publishGold: () =>
      execute(
        "Publishing ready products",
        async () => {
          if (!state.silver || !state.products)
            throw new Error("Build product candidates first.");
          let products = state.products;
          for (const id of ["member360", "claims360"] as const)
            if (canPublishProduct(products, id))
              products = publishProduct(products, id);
          if (!products.member360.published && !products.claims360.published)
            throw new Error("No product passes publication checks.");
          return { products, gold: true, productImpact: null, chat: [] };
        },
        "Ready Gold products published.",
      ),
    openInspector: (
      layer: Layer,
      tab: NonNullable<AppState["inspector"]>["tab"] = "rules",
      focus?: string,
    ) =>
      setState((previous) => ({
        ...previous,
        inspector: { layer, tab, focus },
        agent: { ...previous.agent, mode: "closed" },
      })),
    closeInspector: () =>
      setState((previous) => ({ ...previous, inspector: null })),
    setGuided: (guided: boolean) =>
      setState((previous) => ({ ...previous, guided })),
    previewProducts: (scenario: ProductScenario) =>
      execute(
        "Calculating product impact",
        async () => {
          if (
            !state.products ||
            !state.processing ||
            !state.privacy ||
            !state.silver
          )
            throw new Error("Publish a Gold product first.");
          return {
            productImpact: await previewProductImpact(
              state.files,
              state.processing,
              state.privacy,
              state.products,
              scenario,
            ),
          };
        },
        "What-if preview ready. Published products remain unchanged.",
      ),
    openAgent: () =>
      setState((previous) => ({
        ...previous,
        inspector: null,
        agent: {
          ...previous.agent,
          mode: previous.agent.mode === "expanded" ? "expanded" : "docked",
        },
      })),
    setAgentMode: (mode: AppState["agent"]["mode"]) =>
      setState((previous) => ({
        ...previous,
        agent: { ...previous.agent, mode },
      })),
    setAgentDraft: (draft: string) =>
      setState((previous) => ({
        ...previous,
        agent: { ...previous.agent, draft },
      })),
    clearImpact: () => {
      if (running.current) return;
      setState((previous) => ({
        ...previous,
        productImpact: null,
      }));
    },
    skipAgentAnimation: (id: string) =>
      setState((previous) => ({
        ...previous,
        chat: previous.chat.map((message) =>
          message.id === id
            ? { ...message, presentationStartedAt: undefined }
            : message,
        ),
      })),
    ask: (question: string) =>
      execute(
        "Running analytics agent",
        async () => {
          if (!question.trim())
            throw new Error("Enter a healthcare analytics question.");
          const previousAnswer = state.chat
            .filter((message) => message.answer.kind === "calculated")
            .at(-1)?.answer;
          const products = productSnapshotForAgent(state.products);
          const impact = state.productImpact
            ? {
                id: state.productImpact.id,
                title: state.productImpact.title,
                scenario: state.productImpact.scenario,
                comparisons: state.productImpact.comparisons,
                categories: state.productImpact.categories,
                projected: state.productImpact.projected,
                blocked: state.productImpact.blocked,
              }
            : null;
          const answer = await answerQuestion(question.trim(), {
            products,
            impact,
            previous: previousAnswer,
          });
          return {
            chat: [
              ...state.chat,
              {
                id: crypto.randomUUID(),
                question: question.trim(),
                answer,
                presentationStartedAt: window.matchMedia(
                  "(prefers-reduced-motion: reduce)",
                ).matches
                  ? undefined
                  : Date.now(),
              },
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
