const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function isDemoDeployment(): boolean {
  const mode = process.env.FINANCE_DEPLOY_MODE;
  return mode === "demo" || (process.env.NODE_ENV === "production" && mode !== "owner");
}

export function isMutatingMethod(method: string): boolean {
  return MUTATING_METHODS.has(method.toUpperCase());
}

export const DEMO_READ_ONLY_MESSAGE = "This hosted demo is read-only.";
