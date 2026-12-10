import type { MasterRecord } from "../types";
import type { DemoMatchingModel } from "../domain";
import { VERSIONS } from "../model/registry";
export function nameSimilarity(a: string, b: string) {
  a = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  b = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!a || !b) return 0;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const old = d[j];
      d[j] = Math.min(
        d[j] + 1,
        d[j - 1] + 1,
        prev + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      prev = old;
    }
  }
  return Math.round((1 - d[b.length] / Math.max(a.length, b.length)) * 100);
}
export function scoreCandidate(
  left: MasterRecord,
  right: MasterRecord,
): DemoMatchingModel {
  const features = (
    [
      ["Name", left.name, right.name, 40],
      ["DOB", left.dob, right.dob, 40],
      ["Phone", left.phone, right.phone, 10],
      ["Email", left.email, right.email, 10],
    ] as const
  ).map(([field, a, b, weight]) => {
    const available = !!a && !!b;
    const similarity =
      field === "Name"
        ? nameSimilarity(a, b) / 100
        : a.toLowerCase() === b.toLowerCase()
          ? 1
          : 0;
    return {
      field,
      left: a || "Missing",
      right: b || "Missing",
      weight,
      contribution: available ? Math.round(weight * similarity * 10) / 10 : 0,
      result: !available
        ? "Missing evidence; contributes 0"
        : similarity === 1
          ? "Agreement"
          : field === "Name"
            ? `${Math.round(similarity * 100)}/100 name similarity`
            : "Conflict; contributes 0",
    };
  });
  const conflict = !!left.dob && !!right.dob && left.dob !== right.dob;
  const score =
    Math.round(features.reduce((sum, f) => sum + f.contribution, 0) * 10) / 10;
  return {
    version: VERSIONS.matching,
    features,
    score,
    conflict,
    recommendation: conflict
      ? "Demographic conflict · manual verification required"
      : score >= 85
        ? "Strong candidate · verify before merging"
        : score >= 60
          ? "Possible match · stewardship required"
          : "Insufficient evidence · keep separate",
  };
}
