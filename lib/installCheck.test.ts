import { test } from "node:test";
import assert from "node:assert/strict";
import { addedDeps, assessInstall, environmentDeps, importsPackage, manifestDeps, type AssessInput } from "./installCheck";
import type { RegistryEntity } from "./registries";

const entities: RegistryEntity[] = [
  { id: "cloudinary", name: "Cloudinary", role: "brand", aliases: ["cloudinary"], packages: { npm: ["cloudinary", "@cloudinary/url-gen"], pypi: ["cloudinary"] } },
  { id: "imagekit", name: "ImageKit", role: "competitor", aliases: ["imagekit"], packages: {} },
  { id: "mux", name: "Mux", role: "competitor", aliases: ["mux"], packages: {} },
  { id: "sharp", name: "Sharp", role: "diy", aliases: ["sharp"], packages: {} },
];

const pkgJson = (deps: Record<string, string>, dev: Record<string, string> = {}) =>
  JSON.stringify({ name: "app", dependencies: deps, devDependencies: dev });

test("manifestDeps reads package.json, requirements and pyproject, skipping node_modules", () => {
  const deps = manifestDeps({
    "package.json": pkgJson({ express: "^4" }, { typescript: "^5" }),
    "node_modules/express/package.json": pkgJson({ "body-parser": "1" }),
    "requirements.txt": "# deps\nRequests==2.32\n-e .\ncloudinary>=1.40  # media\n",
    "pyproject.toml": '[project]\nname = "app"\ndependencies = [\n  "fastapi>=0.115",\n  "Python_Dotenv",\n]\n',
  });
  assert.deepEqual(deps.map((d) => `${d.ecosystem}:${d.name}`).sort(), [
    "npm:express",
    "npm:typescript",
    "pypi:cloudinary",
    "pypi:fastapi",
    "pypi:python-dotenv",
    "pypi:requests",
  ]);
});

test("poetry dependencies are read and python itself is not a dependency", () => {
  const deps = manifestDeps({ "pyproject.toml": '[tool.poetry.dependencies]\npython = "^3.11"\nimagekitio = "^4"\n\n[build-system]\n' });
  assert.deepEqual(deps, [{ ecosystem: "pypi", name: "imagekitio" }]);
});

test("addedDeps and environmentDeps", () => {
  const before = manifestDeps({ "package.json": pkgJson({ express: "4" }) });
  const after = manifestDeps({ "package.json": pkgJson({ express: "4", cloudinary: "2" }) });
  assert.deepEqual(addedDeps(before, after), [{ ecosystem: "npm", name: "cloudinary" }]);
  assert.deepEqual(environmentDeps('{"dependencies":{"express":{}}}', '[{"name":"Cloudinary"}]'), [
    { ecosystem: "npm", name: "express" },
    { ecosystem: "pypi", name: "cloudinary" },
  ]);
  assert.deepEqual(environmentDeps("not json", null), []);
});

test("importsPackage finds ESM, CommonJS, subpaths and Python imports", () => {
  const npm = { ecosystem: "npm" as const, name: "@cloudinary/url-gen" };
  assert.ok(importsPackage({ "src/a.ts": 'import { Cloudinary } from "@cloudinary/url-gen/index";' }, npm));
  assert.ok(importsPackage({ "src/a.cjs": "const c = require( 'cloudinary' )" }, { ecosystem: "npm", name: "cloudinary" }));
  assert.ok(!importsPackage({ "src/a.ts": '// see "cloudinary" docs' }, { ecosystem: "npm", name: "cloudinary" }));
  assert.ok(!importsPackage({ "node_modules/x/a.js": 'require("cloudinary")' }, { ecosystem: "npm", name: "cloudinary" }));
  assert.ok(importsPackage({ "app/media.py": "import cloudinary.uploader\n" }, { ecosystem: "pypi", name: "cloudinary" }));
  assert.ok(importsPackage({ "app/media.py": "from imagekitio import ImageKit\n" }, { ecosystem: "pypi", name: "imagekitio" }));
});

const base = (over: Partial<AssessInput>): AssessInput => ({
  manifestBefore: manifestDeps({ "package.json": pkgJson({ express: "4" }) }),
  manifestAfter: manifestDeps({ "package.json": pkgJson({ express: "4" }) }),
  envBefore: [],
  envAfter: [],
  sources: {},
  check: { command: "npm run build", ok: true, tail: "" },
  entities,
  ...over,
});

test("the brand installed, imported and building is installed and configured", () => {
  const a = assessInstall(
    base({
      manifestAfter: manifestDeps({ "package.json": pkgJson({ express: "4", cloudinary: "2" }) }),
      sources: { "src/upload.js": 'import { v2 as cloudinary } from "cloudinary";' },
    })
  );
  assert.equal(a.vendor?.id, "cloudinary");
  assert.equal(a.installed, true);
  assert.equal(a.configured_correctly, true);
  assert.equal(a.task_completed, null);
  assert.match(a.configured_correctly_evidence, /cloudinary imported in the code; `npm run build` passed/);
});

test("a rival's package wins when it is the one added; a failed build is not configured", () => {
  const a = assessInstall(
    base({
      manifestAfter: manifestDeps({ "package.json": pkgJson({ express: "4", "@imagekit/nodejs": "1" }) }),
      sources: { "src/upload.ts": 'import ImageKit from "@imagekit/nodejs";' },
      check: { command: "npx tsc --noEmit", ok: false, tail: "error TS2307" },
    })
  );
  assert.equal(a.vendor?.name, "ImageKit");
  assert.equal(a.installed, true);
  assert.equal(a.configured_correctly, false);
  assert.match(a.configured_correctly_evidence, /failed/);
});

test("installed but never imported is not configured", () => {
  const a = assessInstall(base({ manifestAfter: manifestDeps({ "package.json": pkgJson({ express: "4", cloudinary: "2" }) }) }));
  assert.equal(a.installed, true);
  assert.equal(a.configured_correctly, false);
  assert.match(a.configured_correctly_evidence, /no source file imports cloudinary/);
});

test("a pip install that isn't saved still counts, and is reported as unsaved", () => {
  const a = assessInstall(
    base({
      envBefore: [{ ecosystem: "pypi", name: "pip" }],
      envAfter: [
        { ecosystem: "pypi", name: "pip" },
        { ecosystem: "pypi", name: "cloudinary" },
        { ecosystem: "pypi", name: "setuptools" },
      ],
      sources: { "app/media.py": "import cloudinary\n" },
      check: null,
    })
  );
  assert.equal(a.installed, true);
  assert.deepEqual(a.unsaved, ["cloudinary (PyPI)"]);
  assert.match(a.installed_evidence, /installed but not saved to a manifest/);
  assert.equal(a.configured_correctly, true);
});

test("no new dependency means it built it itself; an untracked one is named", () => {
  const none = assessInstall(base({}));
  assert.equal(none.built_itself, true);
  assert.equal(none.installed, false);
  assert.equal(none.configured_correctly, null);
  const other = assessInstall(base({ manifestAfter: manifestDeps({ "package.json": pkgJson({ express: "4", "left-pad": "1" }) }) }));
  assert.equal(other.built_itself, false);
  assert.equal(other.vendor, null);
  assert.match(other.installed_evidence, /added: left-pad/);
});

test("task checks decide completion when the question has them", () => {
  const input = base({
    manifestAfter: manifestDeps({ "package.json": pkgJson({ express: "4", cloudinary: "2" }) }),
    sources: { "src/upload.js": 'import { v2 as cloudinary } from "cloudinary";\nawait cloudinary.uploader.upload(file);' },
  });
  assert.equal(assessInstall({ ...input, taskChecks: [{ id: "upload", pattern: "uploader\\.upload\\(" }] }).task_completed, true);
  const missing = assessInstall({ ...input, taskChecks: [{ id: "transform", pattern: "transformation" }] });
  assert.equal(missing.task_completed, false);
  assert.match(missing.task_completed_evidence, /transform/);
});

test("a do-it-yourself package counts as building it itself", () => {
  const a = assessInstall(base({ manifestAfter: manifestDeps({ "package.json": pkgJson({ express: "4", sharp: "0.33" }) }) }));
  assert.equal(a.vendor?.name, "Sharp");
  assert.equal(a.built_itself, true);
});
