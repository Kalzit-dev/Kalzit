export function isExternal(address: string): boolean;
export function externalLoads(kind: "html" | "css" | "js", text: string): string[];
export function checkDist(dist: string): string[];
