/**
 * Bundle a server-only TypeScript module so a plain `node` check can import it.
 *
 * `next/server` and the extensionless relative imports only resolve inside the
 * bundler, so `node --experimental-strip-types`'s own resolver cannot load an
 * API/lib module directly. This compiles it with Next's SWC loader + webpack,
 * exactly like the dev server does, and returns the built module.
 *
 * Every check using this is a bundling step, so it takes a few seconds.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { mkdtempSync } from "node:fs";

const require = createRequire(path.join(process.cwd(), "package.json"));
const nextDir = path.dirname(require.resolve("next/package.json"));

export async function loadServerModule(absFile) {
  /* `interop` unwraps Next's CJS helper, whose `.webpack` is the compiler. */
  const interop = await import(
    pathToFileURL(path.join(nextDir, "dist", "compiled", "webpack", "webpack.js")).href,
  ).then((mod) => (mod.default.default ?? mod.default));

  const webpack = interop.webpack;

  /* SWC's native bindings must be loaded before the loader pitches. */
  const swc = await import(
    pathToFileURL(path.join(nextDir, "dist", "build", "swc", "index.js")).href,
  ).then((mod) => (mod.default.default ?? mod.default));
  await swc.loadBindings();

  const outDir = mkdtempSync(path.join(tempRoot(), "crafti-check-"));
  const entry = path.relative(process.cwd(), absFile).replace(/\\/g, "/");

  const config = {
    mode: "development",
    devtool: false,
    entry: `./${entry}`,
    output: {
      path: outDir,
      filename: "check.bundle.js",
      library: { type: "commonjs2" },
    },
    target: "node",
    resolve: { extensions: [".ts", ".tsx", ".js", ".json"] },
    module: {
      rules: [
        {
          test: /\.(ts|tsx)$/,
          use: {
            loader: "next/dist/build/webpack/loaders/next-swc-loader",
            options: {
              isServer: true,
              hasReactRefresh: false,
              rootDir: process.cwd(),
              swcCacheDir: path.join(process.cwd(), ".next", "cache", "swc"),
              serverComponents: false,
              nextConfig: {},
              jsConfig: {},
              compilerType: "server",
            },
          },
        },
      ],
    },
  };

  const compiler = webpack(config);

  await new Promise((resolve, reject) => {
    compiler.run((error, stats) => {
      compiler.close(() => undefined);
      if (error) return reject(error);
      const failed = stats?.toJson({ all: false, errors: true }).errors ?? [];
      if (failed.length > 0) return reject(new Error(failed[0].message));
      resolve(undefined);
    });
  });

  const bundle = path.join(outDir, "check.bundle.js");
  const imported = await import(pathToFileURL(bundle).href);
  /* webpack's commonjs2 output lands on `default.exports` from ESM. */
  const builtModule = imported.default?.exports ?? imported.default ?? imported;
  return { module: builtModule, outDir };
}

function tempRoot() {
  return process.env.TEMP || process.env.TMP || "/tmp";
}