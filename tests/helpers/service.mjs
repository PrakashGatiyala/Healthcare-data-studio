import { readFile, mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
const root = fileURLToPath(new URL("../../", import.meta.url));
const out = await mkdtemp(join(tmpdir(), "healthdata-services-"));
const seen = new Set();
async function compile(relative) {
  if (seen.has(relative)) return;
  seen.add(relative);
  const source = await readFile(join(root, "src", relative + ".ts"), "utf8");
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
  });
  let code = result.outputText;
  const imports = [...code.matchAll(/from\s+["'](\.[^"']+)["']/g)];
  for (const match of imports) {
    const dependency = join(dirname(relative), match[1]).replaceAll("\\", "/");
    await compile(dependency);
    code = code
      .replaceAll(`"${match[1]}"`, `"${match[1]}.js"`)
      .replaceAll(`'${match[1]}'`, `'${match[1]}.js'`);
  }
  const destination = join(out, relative + ".js");
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, code);
}
await writeFile(join(out, "package.json"), '{"type":"module"}');
for (const name of [
  "services/agentPresentation",
  "services/mockService",
  "services/domainService",
  "services/agentService",
  "services/productImpact",
  "model/registry",
])
  await compile(name);
export const service = await import(
  pathToFileURL(join(out, "services/mockService.js"))
);
export const domain = await import(
  pathToFileURL(join(out, "services/domainService.js"))
);
export const agent = await import(
  pathToFileURL(join(out, "services/agentService.js"))
);
export const impacts = await import(
  pathToFileURL(join(out, "services/productImpact.js"))
);
export const registry = await import(
  pathToFileURL(join(out, "model/registry.js"))
);

export const presentation = await import(
  pathToFileURL(join(out, "services/agentPresentation.js"))
);

export const graph = await import(
  pathToFileURL(join(out, "services/localGraphRag.js"))
);
export const healthGraph = await import(
  pathToFileURL(join(out, "services/healthcareGraph.js"))
);
