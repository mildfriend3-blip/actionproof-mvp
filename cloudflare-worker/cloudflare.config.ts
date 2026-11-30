import { bindings, defineConfig } from "@cloudflare/config";

export default defineConfig({
  accountId: "da8f3923ef28793350e8cae0c2df661f",
  worker: {
    name: "actionproof",
    compatibilityDate: "2026-11-30",
    compatibilityFlags: ["nodejs_compat"],
    entrypoint: "./src/index.ts",
    workersDev: true,
    observability: {
      enabled: true,
      headSamplingRate: 1,
      logs: {
        enabled: true,
        invocationLogs: true,
        persist: true,
      },
      traces: {
        enabled: true,
        headSamplingRate: 1,
        persist: true,
      },
    },
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    env: {
      DB: bindings.d1({
        name: "actionproof-db",
        id: "7c4a49bc-804b-424e-9454-3f1c9a53cc1b",
      }),
      ASSETS: bindings.assets(),
      ED25519_PRIVATE_KEY_JWK: bindings.secret(),
    },
  },
});
