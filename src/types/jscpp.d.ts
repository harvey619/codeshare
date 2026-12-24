declare module "JSCPP" {
  export interface JSCPPConfig {
    stdio?: {
      write?: (s: string) => void;
    };
    unsigned_overflow?: "error" | "warn" | "ignore";
    maxTimeout?: number;
    maxExecutionSteps?: number;
  }

  const JSCPP: {
    run(code: string, input?: string, config?: JSCPPConfig): number;
  };

  export default JSCPP;
}

declare module "virtual:cpp-worker-source" {
  const src: string;
  export default src;
}
